import type { Context } from 'hono';
import path from 'path';
import { logger } from '../utils/logger';
import { NotFoundError, ValidationError } from '../types/errors-documents';
import { DocumentGetDeleteService } from '../services/documents-get-delete.service';

export class DocumentGetDeleteController {
  constructor(private readonly service = new DocumentGetDeleteService()) {}

    getAll = async (c: Context) => {
        try {
        const result = await this.service.getAllDocuments();
        
        return c.json(result, 200);
        } catch (error) {
        logger.error({ err: error }, 'Get All Documents Error');
        return c.json({ error: 'Internal Server Error' }, 500);
        }
    };

    getById = async (c: Context) => {
    try {
      const id = c.req.param('id');
      
      const result = await this.service.getDocumentById(id);

      if (!result) {
        throw new NotFoundError('Document', id);
      }

      const url = new URL(c.req.url);
      const baseUrl = `${url.protocol}//${url.host}`;
      const documentUrl = `${baseUrl}/documents/view/${result.filePath || result.filename}`;

      const response = {
        id: result.id,
        title: result.title,
        status: result.status,
        mimeType: result.mimeType,
        size: result.sizeBytes,
        createdAt: result.createdAt,
        updatedAt: result.updatedAt,
        documentUrl: documentUrl,
        
        signatories: result.signatories.map(sig => ({
            id: sig.id,
            status: sig.status,
            name: sig.signerName, 
            role: sig.signerRole,
            position: sig.position 
        }))
      };

      return c.json(response, 200);

    } catch (error) {
      console.error('Error getDetail:', error);
      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };

    viewFile = async (c: Context) => {
        try {
        const filename = c.req.param('filename');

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

    delete = async (c: Context) => {
        try {
        const id = c.req.param('id');
        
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