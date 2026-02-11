import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { DocumentListResponseSchema, DeleteResponseSchema, DocumentDetailResponseSchema } from '../utils/documents-validation';
import { AuthVariables } from '../types/hono';
import { DocumentGetDeleteController } from '../controllers/documents-get-delete.controller';
import { authMiddleware } from '../auth/middleware';

export const documentsGetDeleteRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new DocumentGetDeleteController();

  app.use('/documents/*', authMiddleware as any);
    app.openapi(
      createRoute({
        method: 'get',
        path: '/documents',
        tags: ['Documents'],
        summary: 'Get all documents',
        responses: {
            200: {
            content: {
                'application/json': {
                schema: DocumentListResponseSchema,
                },
            },
            description: 'List of documents retrieved successfully',
            },
            500: { description: 'Server Error' },
        },
      }),
        (c) => controller.getAll(c)
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: '/documents/{id}',
        tags: ['Documents'],
        summary: 'Get document detail with signatories',
        request: {
            params: z.object({
            id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' }, example: '550e8400-e29b-...' }),
            }),
        },
        responses: {
            200: {
            content: {
                'application/json': {
                schema: DocumentDetailResponseSchema, 
                },
            },
            description: 'Document details retrieved',
            },
            404: { description: 'Document not found' },
            500: { description: 'Server Error' },
        },
        }),
        (c) => controller.getById(c)
    );

    app.openapi(
      createRoute({
        method: 'get',
        path: '/documents/view/{filename}',
        tags: ['Documents'],
        summary: 'View or Download physical document file',
        request: {
            params: z.object({
            filename: z.string().openapi({ param: { name: 'filename', in: 'path' }, example: '170000-uuid.pdf' }),
            }),
        },
        responses: {
            200: {
            description: 'File stream (PDF/Image)',
            content: {
                'application/pdf': { 
                    schema: z.string().openapi({ format: 'binary' }) 
                },
                'image/png': { 
                    schema: z.string().openapi({ format: 'binary' }) 
                }
            },
            },
            400: { description: 'Invalid filename' },
            404: { description: 'File not found on storage' },
            500: { description: 'Server Error' },
        },
        }),
        (c) => controller.viewFile(c)
    );

    app.openapi(
      createRoute({
        method: 'delete',
        path: '/documents/:id',
        tags: ['Documents'],
        summary: 'Delete a document',
        request: {
            params: z.object({
            id: z.string().uuid(),
            }),
        },
        responses: {
            200: {
            content: {
                'application/json': {
                schema: DeleteResponseSchema,
                },
            },
            description: 'Document deleted successfully',
            },
            404: { description: 'Document not found' },
            500: { description: 'Server Error' },
        },
        }),
        (c) => controller.delete(c)
    );
};