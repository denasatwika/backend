import { OpenAPIHono, z } from '@hono/zod-openapi';
import { SignerController } from '../controllers/signer-session.controller';
import type { AuthVariables } from '../types/hono';
import { SignerSessionResponseSchema } from '../utils/documents-validation';

export function registerSignerSessionRoutes(app: OpenAPIHono<{ Variables: AuthVariables }>) {
  const controller = new SignerController();

  app.openapi(
    {
      method: 'get',
      path: '/documents/{id}/sign',
      tags: ['Signer'],
      summary: 'Get Signing Session',
      description: 'Retrieves signature session details, including PDF URL and signature position.',
      request: {
        params: z.object({
          id: z.string().openapi({ 
            param: { name: 'id', in: 'path' },
            example: '550e8400-e29b-41d4-a716-446655440000' 
          })
        }),
        query: z.object({
          userId: z.string().openapi({ 
            param: { name: 'userId', in: 'query' },
            example: 'user-uuid-1234'
          })
        })
      },
      responses: {
        200: {
          description: 'Signature session details found successfully',
          content: { 
            'application/json': { 
              schema: SignerSessionResponseSchema 
            } 
          },
        },
        400: {
          description: 'Invalid input (ID or UserId missing)',
        },
        404: {
          description: 'Signing task or Document not found',
        },
        500: {
          description: 'Internal Server Error',
        }
      },
    },
    (c) => controller.getSigningSession(c)
  );
}