import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { SignatureController } from '../controllers/upload-image-signature.controller';
import type { AuthVariables } from '../types/hono';
import { SignatureResponseSchema } from '../utils/signer-validation';

export const uploadSignatureRoutes = (app: OpenAPIHono<{ Variables: AuthVariables }>) => {
  const controller = new SignatureController();

  const FAKE_USER_ID = "4d34dadb-3358-4146-962b-dcd5c3fa26fd"; 

  app.openapi(
    createRoute({
      method: 'get',
      path: '/signatures/me',
      tags: ['Signatures'],
      summary: 'Get my signature',
      responses: {
        200: {
          content: { 'application/json': { schema: SignatureResponseSchema } },
          description: 'Signature retrieved',
        },
        404: { description: 'Signature not found' },
        500: { description: 'Internal Server Error' },
      },
    }),
    async (c) => {
        console.log('BYPASS AUTH: Mocking User for GET Signature');
        c.set('employeeId', FAKE_USER_ID);
        return controller.getMySignature(c as any);
    }
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/signatures/upload',
      tags: ['Signatures'],
      summary: 'Upload signature image (PNG)',
      request: {
        body: {
          content: {
            'multipart/form-data': {
              schema: z.object({
                signatureFile: z.instanceof(File)
                  .openapi({ type: 'string', format: 'binary' }) 
              }),
            },
          },
        },
      },
      responses: {
        201: {
          content: { 'application/json': { schema: SignatureResponseSchema } },
          description: 'Signature created/updated',
        },
        400: { description: 'Bad Request (Invalid file/type)' },
        500: { description: 'Internal Server Error' },
      },
    }),
    async (c) => {
        console.log('BYPASS AUTH: Mocking User for Upload Signature');
        c.set('employeeId', FAKE_USER_ID);
        
        return controller.uploadFile(c as any);
    }
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/signatures/save-canvas',
      tags: ['Signatures'],
      summary: 'Save signature from canvas (Base64)',
      request: {
        body: {
          content: {
            'application/json': {
              schema: z.object({
                signatureBase64: z.string().openapi({ example: 'data:image/png;base64,iVBORw0KGgo...' })
              }),
            },
          },
        },
      },
      responses: {
        201: {
          content: { 'application/json': { schema: SignatureResponseSchema } },
          description: 'Signature created/updated',
        },
        400: { description: 'Bad Request' },
        500: { description: 'Internal Server Error' },
      },
    }),
    async (c) => {
        console.log('BYPASS AUTH: Mocking User for Canvas Save');
        c.set('employeeId', FAKE_USER_ID);
        
        return controller.saveCanvas(c as any);
    }
  );
};