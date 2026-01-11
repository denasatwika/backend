import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { UploadResponseSchema, BatchResponseSchema } from '../utils/documents-validation';
import { DocumentController } from '../controllers/documents-upload.controller';
import type { AuthVariables } from '../types/hono';

export const documentsUploadRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new DocumentController();

  app.openapi(
    createRoute({
      method: 'post',
      path: '/documents/upload',
      tags: ['Documents'],
      summary: 'Upload multiple documents',
      request: {
        body: {
          content: {
            'multipart/form-data': {
              schema: z.object({
                documentFiles: z.union([
                    z.instanceof(File),
                    z.array(z.instanceof(File))
                     .max(5, 'You can upload up to 5 files at once')
                ]).openapi({ type: 'string', format: 'binary' })
              }),
            },
          },
        },
      },
      responses: {
        201: {
          content: {
            'application/json': {
              schema: UploadResponseSchema,
            },
          },
          description: 'Documents uploaded successfully',
        },
        400: { description: 'Bad Request' },
        500: { description: 'Internal Server Error' },
      },
    }),
      async (c) => {

      const FAKE_ADMIN_ID = "b9ca2af4-d9fe-47e5-b4f2-dd2338f7e3f2"; 
      
      console.log('BYPASS AUTH: Running as Mock Admin');

      c.set('employeeId', FAKE_ADMIN_ID);
      c.set('role', 'ADMIN');
      c.set('walletAddress', '0xDevBypassAddress');

    return controller.upload(c as any);
    }
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/documents/batch/{batchId}',
      tags: ['Documents'],
      summary: 'Get documents by batch ID',
      request: {
        params: z.object({
          batchId: z.string(),
        }),
      },
      responses: {
        200: {
          content: {
            'application/json': {
              schema: BatchResponseSchema,
            },
          },
          description: 'Batch details retrieved',
        },
        404: { description: 'Batch not found' },
        500: { description: 'Internal Server Error' },
      },
    }),
    controller.getByBatchId
  );
};