import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { DocumentListResponseSchema, DeleteResponseSchema } from '../utils/documents-validation';
import { AuthVariables } from '../types/hono';
import { DocumentGetDeleteController } from '../controllers/documents-get-delete.controller';

export const documentsGetDeleteRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new DocumentGetDeleteController();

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
        controller.getAll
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
        controller.delete
    );
};