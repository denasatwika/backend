import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { SignerGetDeleteController } from '../controllers/signer-get-delete.controller';
import { authMiddleware } from '../auth/middleware';
import { AuthVariables } from '../types/hono';
import { DocumentListResponseSchema, DeleteResponseSchema, DocumentDetailResponseSchema } from '../utils/documents-validation';

export const signerGetDeleteRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new SignerGetDeleteController();

  app.use('/signers/*', authMiddleware as any);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/signers/documents',
      tags: ['Signers'],
      summary: 'Get documents assigned to the current logged-in signer',
      description: 'Retrieves all documents that require the signature of the currently authenticated signer.',
      security: [
        {
          Bearer: [],
        },
      ],
      responses: {
        200: {
          content: {
            'application/json': {
              schema: DocumentListResponseSchema,
            },
          },
          description: 'List of documents retrieved successfully',
        },
        401: {
          description: 'Unauthorized (Token missing or invalid)',
        },
        500: {
          description: 'Internal Server Error',
        },
      },
    }),
    (c) => controller.getAllDocuments(c)
  );
};