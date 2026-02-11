import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { SignerSessionController } from '../controllers/signer-session.controller';
import type { AuthVariables } from '../types/hono';
import { SignerSessionResponseSchema } from '../utils/signer-validation';
import { authMiddleware } from '../auth/middleware';

export function registerSignerSessionRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  const controller = new SignerSessionController();

  app.use('/signers/*', authMiddleware as any);
  
  app.openapi(
    createRoute({
      method: 'get',
      path: '/signers/documents/{id}/session',
      tags: ['Signers'],
      summary: 'Get signing session details (PDF URL, Coordinates, etc.)',
      security: [{ Bearer: [] }],
      request: {
        params: z.object({
          id: z.string().uuid(),
        }),
      },
      responses: {
        200: {
          description: 'Session details',
          content: {
            'application/json': {
              schema: SignerSessionResponseSchema,
            },
          },
        },
        404: { description: 'Task not found' },
        500: { description: 'Server Error' },
      },
    }),
      (c) => controller.getSigningSession(c)
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: 'signers/documents/{id}/sign',
      tags: ['Signers'],
      summary: 'Apply signature to document',
      security: [{ Bearer: [] }],
      request: {
        params: z.object({
          id: z.string().uuid(),
        }),
        body: {
          content: {
            'application/json': {
              schema: z.object({
                signatureId: z.string().uuid(),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: 'Signature applied successfully',
          content: {
            'application/json': {
              schema: z.object({
                message: z.string(),
                pdfUrl: z.string(),
                signedAt: z.string(),
              }),
            },
          },
        },
        400: { description: 'Bad Request' },
        404: { description: 'Task or File Not Found' },
        500: { description: 'Server Error' },
      },
    }),
    (c) => controller.signDocument(c)
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: 'signers/documents/{id}/reject',
      tags: ['Signers'],
      summary: 'Reject a document signature request',
      request: {
        params: z.object({
          id: z.string().uuid().openapi({ example: 'uuid-dokumen' }),
        }),
        body: {
          content: {
            'application/json': {
              schema: z.object({
                reason: z.string(),
              }),
            },
          },
        },
      },
      responses: {
        200: { description: 'Document was successfully rejected.' },
        404: { description: 'Data not found.' },
      },
    }),
    (c) => controller.rejectDocument(c)
  );
};