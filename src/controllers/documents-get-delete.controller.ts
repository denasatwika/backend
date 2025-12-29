import type { Context } from 'hono';
import { logger } from '../utils/logger';
import { AppError, NotFoundError } from '../types/errors-documents';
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