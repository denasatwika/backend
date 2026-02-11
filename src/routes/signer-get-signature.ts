import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { AuthVariables } from '../types/hono';
import { SignerGetSignatureController } from '../controllers/signer-get-signature';
import { authMiddleware } from '../auth/middleware';
import { SignatureResponseSchema } from '../utils/signature-validation'; 

export const signerGetSignatureRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new SignerGetSignatureController();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/signatures/view/{filename}',
      tags: ['Signers'],
      summary: 'View signature image file',
      security: [{ Bearer: [] }], 
      request: {
        params: z.object({
          filename: z.string(),
        }),
      },
      responses: {
        200: {
          description: 'Image file',
          content: {
            'image/png': { schema: z.string().openapi({ format: 'binary' }) },
            'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) },
          },
        },
        404: { description: 'File not found' },
      },
    }),
    (c) => controller.viewSignatureFile(c)
  );

  app.use('/signers/*', authMiddleware as any);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/signers/signature/me',
      tags: ['Signers'],
      summary: 'Get current user signature',
      security: [{ Bearer: [] }],
      responses: {
        200: {
          description: 'Signature retrieved successfully',
          content: {
            'application/json': {
              schema: z.object({
                data: SignatureResponseSchema,
              }),
            },
          },
        },
        404: {
          description: 'Signature not found (User has not uploaded yet)',
          content: {
            'application/json': {
              schema: z.object({
                message: z.string(),
                data: z.null(),
              }),
            },
          },
        },
        500: { description: 'Server Error' },
      },
    }),
    (c) => controller.getSignatureByUserId(c)
  );
};