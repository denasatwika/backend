import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { UploadResponseSchema, BatchResponseSchema } from '../utils/documents-validation';
import { DocumentController } from '../controllers/documents-upload.controller';
import type { AuthVariables } from '../types/hono';
import { authMiddleware } from '../auth/middleware';

export const documentsUploadRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new DocumentController();

  app.use('/documents/*', authMiddleware as any);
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
        401: { description: 'Unauthorized' },
        403: { description: 'Forbidden' },
        500: { description: 'Internal Server Error' },
      },
    }),
    (c) => controller.upload(c)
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
    (c) => controller.getByBatchId(c)
  );
};