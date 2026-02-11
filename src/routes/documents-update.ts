import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { UpdateDocumentRequestSchema, NotificationSchema } from '../utils/documents-validation';
import { DocumentUpdateController } from '../controllers/documents-update.controller';
import { AuthVariables } from '../types/hono';
import { authMiddleware } from '../auth/middleware';

export const documentsUpdateRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new DocumentUpdateController();

  app.use('/signers/*', authMiddleware as any);
  app.use('/documents/*', authMiddleware as any);

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/documents/:id',
      tags: ['Documents'],
      summary: 'Update document title or signers',
      request: {
        params: z.object({
            id: z.string().uuid()
        }),
        body: {
          content: {
            'application/json': {
              schema: UpdateDocumentRequestSchema,
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Document updated successfully',
        },
        400: { description: 'Validation Error' },
        404: { description: 'Document not found' },
        500: { description: 'Server Error' },
      },
    }),
    (c) => controller.updateDocument(c)
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/signers/notifications',
      tags: ['Documents'],
      summary: 'Get document signers notifications',
      responses: {
        200: {
          description: 'List of notifications',
          content: {
            'application/json': {
              schema: z.object({
                data: z.array(NotificationSchema),
              }),
            },
          },
        },
        401: { 
          description: 'Unauthorized' 
        },
      },
    }),
    (c) => controller.getNotifications(c)
  );
};