import type { AuthContext } from '../types/hono';
import { logger } from '../utils/logger';
import path from 'path';
import { SignerGetSignatureService } from '../services/signer-get-signature';

export class SignerGetSignatureController {
  constructor(private readonly service = new SignerGetSignatureService()) {}

  getSignatureByUserId = async (c: AuthContext) => {
    try {
      const employeeId = c.get('employeeId');
      if (!employeeId) return c.json({ error: 'Unauthorized' }, 401);

      const signature = await this.service.getSignatureByUserId(employeeId);

      if (!signature) {
        return c.json({ 
          message: 'Signature not found for the user.', 
          data: null 
        }, 404);
      }

      const baseUrl = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;
      
      const responseData = {
        id: signature.id,
        userId: signature.userId,
        signatureUrl: `${baseUrl}/signatures/view/${signature.signatureImagePath}`,
        createdAt: signature.createdAt,
        updatedAt: signature.updatedAt
      };

      return c.json({ data: responseData }, 200);

    } catch (error) {
      logger.error({ err: error }, 'Get My Signature Error');
      return c.json({ error: 'Failed to retrieve signature data.' }, 500);
    }
  };

  viewSignatureFile = async (c: AuthContext) => {
    try {
      const filename = c.req.param('filename');

      if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        return c.json({ error: 'Invalid filename' }, 400);
      }

      const filePath = path.resolve(process.cwd(), 'storage', 'signatures', filename);
      const file = Bun.file(filePath);

      if (!(await file.exists())) {
        return c.json({ error: 'Signature file not found' }, 404);
      }

      return new Response(file);

    } catch (error) {
      logger.error({ err: error }, 'View Signature File Error');
      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };
}