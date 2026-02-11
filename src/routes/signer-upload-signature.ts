import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { AuthVariables } from '../types/hono';
import { SignerUploadSignatureController } from '../controllers/signer-upload-signature';
import { authMiddleware } from '../auth/middleware';
import { UploadImageSignatureSchema, UploadCanvasRequestSchema, SignatureResponseSchema } from '../utils/signature-validation'; 

export const signerUploadSignatureRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new SignerUploadSignatureController();

  app.use('/signers/*', authMiddleware as any);

  app.openapi(
    createRoute({
      method: 'post',
      path: '/signers/signature/upload', 
      tags: ['Signers'],
      summary: 'Upload or Update user signature image',
      security: [{ Bearer: [] }],
      request: {
        body: {
          content: {
            'multipart/form-data': {
              schema: z.object({
                signatureFile: z.any().openapi({
                  type: 'string',
                  format: 'binary',
                  description: 'The signature image file (PNG or JPG, max 2MB).',
                }),
              }),
            },
          },
        },
      },
      responses: {
        201: {
          description: 'Signature uploaded successfully',
          content: {
            'application/json': {
              schema: UploadImageSignatureSchema, 
            },
          },
        },
        400: { description: 'Bad Request (File missing or invalid)' },
        415: { description: 'Unsupported Media Type' },
        500: { description: 'Server Error' },
      },
    }),
    (c) => controller.uploadImageSignature(c)
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/signers/signature/canvas',
      tags: ['Signers'],
      summary: 'Save signature from HTML Canvas (Base64)',
      security: [{ Bearer: [] }],
      request: {
        body: {
          content: {
            'application/json': { 
              schema: UploadCanvasRequestSchema,
            },
          },
        },
      },
      responses: {
        201: {
          description: 'Canvas signature saved successfully',
          content: {
            'application/json': {
              schema: SignatureResponseSchema,
            },
          },
        },
        400: { description: 'Bad Request (Invalid Base64 or missing data)' },
        500: { description: 'Server Error' },
      },
    }),
    (c) => controller.uploadCanvasSignature(c)
  );
};