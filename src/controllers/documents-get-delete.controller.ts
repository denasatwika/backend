import type { AuthContext } from '../types/hono';
import path from 'path';
import { logger } from '../utils/logger';
import { NotFoundError, ValidationError } from '../types/errors-documents';
import { DocumentGetDeleteService } from '../services/documents-get-delete.service';
import { toDocumentDTO } from '../utils/documents-mapper';
import { documents, userSignatures } from '../db/schema';
import { db } from '../db/db';
import { eq, and } from 'drizzle-orm';


export class DocumentGetDeleteController {
  constructor(private readonly service = new DocumentGetDeleteService()) {}

  getAll = async (c: AuthContext) => {
    try {
      const role = c.get('role');
      const employeeId = c.get('employeeId');

      if (!role || role.toLowerCase() !== 'admin') {
        console.warn(`[SECURITY] Unauthorized access attempt by user ${employeeId} with role ${role}`);
        return c.json({ error: 'Forbidden: Restricted to Administrators only' }, 403);
      }

      const result = await this.service.getAllDocuments();
      return c.json(result, 200);
      
    } catch (error) {
      logger.error({ err: error }, 'Get All Documents Error');
      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };

  getById = async (c: AuthContext) => {
    try {
      const id = c.req.param('id');

      const role = c.get('role');
      const employeeId = c.get('employeeId');

      if (!role || role.toLowerCase() !== 'admin') {
        console.warn(`[SECURITY] Unauthorized access attempt by user ${employeeId} with role ${role}`);
        return c.json({ error: 'Forbidden: Restricted to Administrators only' }, 403);
      }
      
      const result = await this.service.getDocumentById(id);

      if (!result) {
        throw new NotFoundError('Document', id);
      }

      const baseUrl = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;
      return c.json(toDocumentDTO(result, baseUrl), 200);

    } catch (error) {
      console.error('Error getDetail:', error);

      if (error instanceof NotFoundError) {
        return c.json({ error: error.message }, 404);
      }

      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };

  viewFile = async (c: AuthContext) => {
    try {
      const filename = c.req.param('filename');
      const employeeId = c.get('employeeId');
      const role = c.get('role');

      console.log("=== DEBUG VIEW FILE ===");
      console.log(`1. Request Filename: ${filename}`);
      console.log(`2. User Login: ${employeeId} | Role: ${role}`);

      if (!employeeId) return c.json({ error: 'Unauthorized' }, 401);
      if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        return c.json({ error: 'Invalid filename' }, 400);
      }

      const filePath = path.resolve(process.cwd(), 'storage', 'documents', filename);
      const file = Bun.file(filePath);

      if (!(await file.exists())) {
        return c.json({ error: 'File not found on server.' }, 404);
      }

      if (role === 'admin') {
        return new Response(file);
      }

      const [docMetadata] = await db
      .select({
        id: documents.id,
        uploadedBy: documents.uploadedByUserId
      })
      .from(documents)
      .where(eq(documents.filePath, filename))
      .limit(1);

      if (!docMetadata) {
        console.log("❌ 3. Metadata dokumen tidak ditemukan di DB berdasarkan filename tersebut.");
        return c.json({ error: 'Document is not registered.' }, 404);
      }

      console.log(`3. Metadata Ditemukan. ID: ${docMetadata.id}, Uploader: ${docMetadata.uploadedBy}`);
    console.log(`   Cek Uploader: ${docMetadata.uploadedBy} === ${employeeId}? -> ${docMetadata.uploadedBy === employeeId}`);

      if (docMetadata.uploadedBy === employeeId) {
        console.log("✅ Akses Diterima (Sebagai Uploader)");
        return new Response(file);
      }

      const [isSigner] = await db
        .select()
        .from(userSignatures)
        .where(
          and(
            eq(userSignatures.documentId, docMetadata.id),
            eq(userSignatures.userId, employeeId)
          )
        )
        .limit(1);

      console.log(`4. Cek Signer: Apakah ada di tabel signer? -> ${!!isSigner}`);

      if (isSigner) {
        console.log("✅ Akses Diterima (Sebagai Signer)");
        return new Response(file);
      }

      console.log("⛔ 5. Akses Ditolak (Bukan Admin, Bukan Uploader, Bukan Signer)");
      console.warn(`Illegal access to file ${filename} by user ${employeeId}`);
      return c.json({ error: 'You do not have permission to view this document.' }, 403);

    } catch (error) {
        console.error('Error viewFile:', error);
        return c.json({ error: 'An internal error occurred.' }, 500);
    }
  };

  delete = async (c: AuthContext) => {
    try {
      const id = c.req.param('id');

      const role = c.get('role');
      const employeeId = c.get('employeeId');

      if (!role || role.toLowerCase() !== 'admin') {
        console.warn(`[SECURITY] Unauthorized access attempt by user ${employeeId} with role ${role}`);
        return c.json({ error: 'Forbidden: Restricted to Administrators only' }, 403);
      }

      const result = await this.service.deleteDocument(id);

      return c.json(result, 200);

    } catch (error) {
      logger.error({ err: error }, 'Delete Document Error');

      if (error instanceof NotFoundError) {
          return c.json({ error: error.message, code: error.errorCode }, error.statusCode);
      }
          
      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };
}