import type { AuthContext } from '../types/hono';
import { UploadResponseSchema, BatchResponseSchema } from '../utils/documents-validation';
import { DocumentService } from '../services/documents-upload.service';
import { z } from 'zod';
import { logger } from '../utils/logger';

export class DocumentController {
  constructor(private readonly service = new DocumentService()) {}

  upload = async (c: AuthContext) => {
    try {
      const role = c.get('role');
      const employeeId = c.get('employeeId');

      console.log("========================================");
      console.log("[DEBUG CONTROLLER] Start Upload Request");
      console.log("Value 'role' dari Context:", role);
      console.log("Tipe data 'role':", typeof role);
      console.log("Perbandingan 'role' === 'ADMIN':", role === 'ADMIN');
      console.log("Perbandingan 'role' === 'admin':", role === 'admin');
      console.log("Value 'employeeId':", employeeId);
      console.log("========================================");

      if (role !== 'admin') {
        console.log("[DEBUG CONTROLLER] Access Denied. Role mismatch.");
          return c.json({ error: 'Forbidden: Only admins can upload documents' }, 403);
      }

      const formData = await c.req.parseBody({ all: true })
      const rawFiles = formData['documentFiles']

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

      const response = {
          batchId: result.uploadBatchId,
          uploaded: result.uploaded.map(doc => ({
              id: doc.id,
              title: doc.title,
              status: doc.status,
              size: doc.sizeBytes,
              createdAt: doc.createdAt.toISOString(),
          })),
          failed: result.failed
      };

      const validatedResponse = UploadResponseSchema.parse(response);
      return c.json(validatedResponse, 201);

    } catch (error) {
        logger.error({ err: error }, 'Unhandled error in DocumentController.upload');
        
        if (error instanceof z.ZodError) {
            return c.json({ error: error.flatten() }, 400);
        }
        return c.json({ error: 'Internal Server Error' }, 500);
    }
  };

  getByBatchId = async (c: AuthContext) => {
    const { batchId } = c.req.param();
    
    try {
      const role = c.get('role');
      const employeeId = c.get('employeeId');
      
      if (!role || role.toLowerCase() !== 'admin') {
        console.warn(`[SECURITY] Unauthorized access attempt by user ${employeeId} with role ${role}`);
        return c.json({ error: 'Forbidden: Restricted to Administrators only' }, 403);
      }
      
      const docs = await this.service.getByBatchId(batchId);
      
      if (!docs || docs.length === 0) {
        return c.json({ error: 'Batch not found' }, 404);
      }

      const result = docs.map((doc) => ({
        id: doc.id,
        title: doc.title,
        status: doc.status,
        size: doc.sizeBytes,
        createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
      }));

      const payload = {
            batchId: batchId,            
            documents: result,    
            totalCount: result.length 
      };

      const validatedResponse = BatchResponseSchema.parse(payload);
      return c.json(validatedResponse, 200);

    } catch (error) {
      logger.error({ err: error }, 'Get Batch Error');
      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };
}