import { desc, eq } from 'drizzle-orm';
import { documents, employees, userSignatures } from '../db/schema';
import { unlink } from 'fs/promises'; 
import { join } from 'path';
import { NotFoundError } from '../types/errors-documents';
import { logger } from '../utils/logger';
import { db } from '../db/db';
import { mkdir } from 'fs/promises';

export class DocumentGetDeleteService {
  private storagePath = join(process.cwd(), 'storage', 'documents');

  constructor() {
    this.ensureStorageDirectory();
  }

  private async ensureStorageDirectory() {
    await mkdir(this.storagePath, { recursive: true });
  }
  async getAllDocuments() {
    logger.info('Fetching all documents');
    
    const result = await db.select({
      id: documents.id,
      batchId: documents.batchId,
      title: documents.title,
      status: documents.status,
      createdAt: documents.createdAt,
      updatedAt: documents.updatedAt,
      uploaderName: employees.fullName,
    })
    .from(documents)
    .leftJoin(employees, eq(documents.uploadedByUserId, employees.id))
    .orderBy(desc(documents.createdAt));

    return result;
  }

  async getDocumentById(docId: string) {
    const [document] = await db.select()
        .from(documents)
        .where(eq(documents.id, docId));
    if (!document) return null;

    const signatories = await db.select({
        id: userSignatures.id,
        status: userSignatures.status,
        position: userSignatures.position, 
        signedAt: userSignatures.signedAt, 
        rejectedReason: userSignatures.rejectedReason,
        signerName: employees.fullName,
        signerRole: employees.role,
        userId: userSignatures.userId
    })
    .from(userSignatures)
    .leftJoin(employees, eq(userSignatures.userId, employees.id))
    .where(eq(userSignatures.documentId, docId));

    return { ...document, signatories };
  }

  async deleteDocument(docId: string) {
    logger.info({ docId }, 'Attempting to delete document');

    const existingDoc = await db.query.documents.findFirst({
        where: eq(documents.id, docId),
        columns: { filePath: true, id: true }
    });

    if (!existingDoc) {
        throw new NotFoundError('Document', docId);
    }

    await db.transaction(async (tx) => {
        await tx.delete(userSignatures).where(eq(userSignatures.documentId, docId));
        
        await tx.delete(documents).where(eq(documents.id, docId));
    });

    const physicalPath = join(this.storagePath, existingDoc.filePath);
    
    try {
        await unlink(physicalPath);
        logger.info({ docId, path: physicalPath }, 'Physical file deleted');
    } catch (err) {
        logger.warn({ err, docId, path: physicalPath }, 'Failed to delete physical file (might already be gone)');
    }

    return { message: `Document id ${docId} succeses remove.` };
  }
}