import type { Context } from 'hono';
import { UploadResponseSchema, BatchResponseSchema } from '../utils/documents-validation';
import { DocumentService } from '../services/documents-upload.service';
import { AuthVariables } from '../types/hono';
import { z } from 'zod';
import { logger } from '../utils/logger';

export class DocumentController {
  constructor(private readonly service = new DocumentService()) {}

  upload = async (c: Context<{ Variables: AuthVariables }>) => {
    try {

      const role = c.get('role');
      const employeeId = c.get('employeeId');

      if (role !== 'ADMIN') {
          return c.json({ error: 'Forbidden: Only admins can upload documents' }, 403);
      }

      const formData = await c.req.parseBody({ all: true })

      // const uploadedByUserId = formData['uploadedByUserId']
      const rawFiles = formData['documentFiles']

    // if (typeof uploadedByUserId !== 'string') {
    //     return c.json({ error: 'uploadedByUserId (UUID) is required' }, 400)
    //   }

      let files: File[] = []
      if (Array.isArray(rawFiles)) {
        files = rawFiles.filter((f): f is File => f instanceof File)
      } else if (rawFiles instanceof File) {
        files = [rawFiles]
      }

      if (files.length === 0) {
        return c.json({ error: 'No files uploaded (documentFiles required)' }, 400)
      }

      const result = await this.service.uploadFiles(files, employeeId);

      const validatedResponse = UploadResponseSchema.parse(result);
      return c.json(validatedResponse, 201);

    } catch (error) {
        logger.error({ err: error }, 'Unhandled error in DocumentController.upload');
        
        if (error instanceof z.ZodError) {
            return c.json({ error: error.flatten() }, 400);
        }
        return c.json({ error: 'Internal Server Error' }, 500);
    }
  };

  getByBatchId = async (c: Context) => {
    const { batchId } = c.req.param();
    
    try {
      const docs = await this.service.getByBatchId(batchId);
      
      if (!docs || docs.length === 0) {
        return c.json({ error: 'Batch not found' }, 404);
      }

      const payload = {
            batchId: batchId,            
            documents: docs,    
            totalCount: docs.length 
      };

      const validatedResponse = BatchResponseSchema.parse(payload);

      return c.json(validatedResponse, 200);
    } catch (error) {
      logger.error({ err: error }, 'Get Batch Error');
      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };
}