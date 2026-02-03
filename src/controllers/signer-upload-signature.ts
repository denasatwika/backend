import type { AuthContext } from '../types/hono';
import { logger } from '../utils/logger';
import { SignerUploadSignatureService } from '../services/signer-upload-signature';

export class SignerUploadSignatureController {
  constructor(private readonly service = new SignerUploadSignatureService()) {}

  uploadImageSignature = async (c: AuthContext) => {
    try {
      const employeeId = c.get('employeeId');
      if (!employeeId) return c.json({ error: 'Unauthorized' }, 401);

      const body = await c.req.parseBody();
      const signatureFile = body['signatureFile'];

      if (!signatureFile || !(signatureFile instanceof File)) {
        return c.json({ error: 'A signature file is required and must be a file.' }, 400);
      }

      const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
      if (!validTypes.includes(signatureFile.type)) {
        return c.json({ error: 'Invalid file type. Only PNG or JPG files are allowed.' }, 415);
      }

      const maxSize = 2 * 1024 * 1024; 
      if (signatureFile.size > maxSize) {
        return c.json({ error: 'File size is too large (Max 2MB).' }, 400);
      }

      const result = await this.service.uploadImageSignature(employeeId, signatureFile);
      const baseUrl = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;
      
      const responsePayload = {
        id: result.id,
        userId: result.userId,
        signatureUrl: `${baseUrl}/signatures/view/${result.signatureImagePath}`,
        createdAt: result.createdAt,
        updatedAt: result.updatedAt
      };

      return c.json(responsePayload, 201);

    } catch (error) {
      logger.error({ err: error }, 'Upload Signature Error');
      return c.json({ error: 'Failed to upload signature image.' }, 500);
    }
  };

  uploadCanvasSignature = async (c: AuthContext) => {
    try {
      const employeeId = c.get('employeeId');
      if (!employeeId) return c.json({ error: 'Unauthorized' }, 401);

      const body = await c.req.json();
      const { signatureBase64 } = body;

      if (!signatureBase64 || typeof signatureBase64 !== 'string') {
        return c.json({ error: 'Invalid signatureBase64 data.' }, 400);
      }

      const result = await this.service.uploadCanvasSignature(employeeId, signatureBase64);
      const baseUrl = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;
      
      const responsePayload = {
        id: result.id,
        userId: result.userId,
        signatureUrl: `${baseUrl}/signatures/view/${result.signatureImagePath}`,
        createdAt: result.createdAt,
        updatedAt: result.updatedAt
      };

      return c.json(responsePayload, 201); 

    } catch (error) {
      logger.error({ err: error }, 'Save Canvas Signature Error');
      return c.json({ error: 'Failed to save canvas signature.' }, 500);
    }
  };
}