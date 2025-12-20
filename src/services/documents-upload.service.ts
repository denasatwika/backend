import { db } from '../db/db';
import { documents } from '../db/schema';
import { eq } from 'drizzle-orm';
import { join, extname } from 'path';
import { mkdir } from 'fs/promises';
import { ForeignKeyError, ConflictError, DatabaseError, getPostgresErrorCode } from '../types/errors';
import { logger } from '../utils/logger';

export class DocumentService {
  private storagePath = join(process.cwd(), 'storage', 'documents');

  constructor() {
    this.ensureStorageDirectory();
  }

  private async ensureStorageDirectory() {
    await mkdir(this.storagePath, { recursive: true });
  }

  async uploadFiles(files: File[], uploadedByUserId: string) {
    const uploadBatchId = `batch_${crypto.randomUUID()}`;
    const uploadedResults = [];
    const failedResults = [];

    logger.info({ batchId: uploadBatchId, fileCount: files.length }, 'Starting batch upload');

    for (const file of files) {
      try {
        const uniqueFilename = `${Date.now()}-${crypto.randomUUID()}${extname(file.name)}`;
        const filePath = join(this.storagePath, uniqueFilename);

        await Bun.write(filePath, file);

        const [newDoc] = await db.insert(documents).values({
          batchId: uploadBatchId,
          title: file.name, 
          filename: file.name,
          filePath: uniqueFilename,
          mimeType: file.type,
          sizeBytes: file.size,
          status: 'draft',
          uploadedByUserId: uploadedByUserId,
        }).returning();

        uploadedResults.push(newDoc);
      } catch (error: any) {
        logger.error({ 
            err: error,
            filename: file.name,
            batchId: uploadBatchId,
            pgCode: getPostgresErrorCode(error) 
        }, 'Failed to process file');
        
        const pgCode = getPostgresErrorCode(error);

        if (pgCode === '23503') {
          failedResults.push({ filename: file.name, reason: new ForeignKeyError('Invalid uploadedByUserId').message });
        } else if (pgCode === '23505') {
          failedResults.push({ filename: file.name, reason: new ConflictError('Document already exists').message });
        } else {
          failedResults.push({ filename: file.name, reason: new DatabaseError('Upload failed due to server error').message });
        }
      }
    }

    return {
      uploadBatchId,
      uploaded: uploadedResults,
      failed: failedResults
    };
  }

  async getByBatchId(batchId: string) {
    const docs = await db.query.documents.findMany({
      where: eq(documents.batchId, batchId),
    });
    return docs;
  }
}