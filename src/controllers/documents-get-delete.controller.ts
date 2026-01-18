import type { AuthContext } from '../types/hono';
import path from 'path';
import { logger } from '../utils/logger';
import { NotFoundError, ValidationError } from '../types/errors-documents';
import { DocumentGetDeleteService } from '../services/documents-get-delete.service';
import { toDocumentDTO } from '../utils/documents-mapper';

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

      const role = c.get('role');
      const employeeId = c.get('employeeId');

      if (!role || role.toLowerCase() !== 'admin') {
        console.warn(`[SECURITY] Unauthorized access attempt by user ${employeeId} with role ${role}`);
        return c.json({ error: 'Forbidden: Restricted to Administrators only' }, 403);
      }

      if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        throw new ValidationError('Invalid filename parameter.');
      }

      const filePath = path.resolve(process.cwd(), 'storage', 'documents', filename);
      const file = Bun.file(filePath);

      if (!(await file.exists())) {
        throw new NotFoundError('File fisik dokumen', filename);
      }

      return new Response(file);

    } catch (error) {
      console.error('Error viewFile:', error);
      if (error instanceof NotFoundError) return c.json({ error: error.message }, 404);
      if (error instanceof ValidationError) return c.json({ error: error.message }, 400);
      return c.json({ error: 'Terjadi kesalahan internal saat mengambil file.' }, 500);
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