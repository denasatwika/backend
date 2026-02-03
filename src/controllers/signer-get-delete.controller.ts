import type { AuthContext } from '../types/hono';
import { logger } from '../utils/logger';
import { SignerGetDeleteService } from '../services/signer-get-delete.service';

export class SignerGetDeleteController {
  constructor(private readonly service = new SignerGetDeleteService()) {}

  getAllDocuments = async (c: AuthContext) => {
    try {
      const employeeId = c.get('employeeId');

      if (!employeeId) {
        return c.json({ error: 'Unauthorized' }, 401);
      }

      const results = await this.service.getAllDocuments(employeeId);
      const baseUrl = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;

      const data = results.map((doc) => ({
        signatureTaskId: doc.signatureId,
        documentId: doc.id,
        title: doc.title,
        filename: doc.filename,
        status: doc.mySignatureStatus,
        createdAt: doc.createdAt,
        uploaderName: doc.uploaderName || "Unknown",
        documentUrl: `${baseUrl}/documents/view/${doc.filePath}`,
      }));

      return c.json({ data }, 200);

    } catch (error) {
      logger.error({ err: error }, 'Get Signer Documents Error');
      return c.json({ error: 'Internal Server Error' }, 500);
    }
  };
}