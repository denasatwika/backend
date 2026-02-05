import { Context } from 'hono';
import { SignerSessionService } from '../services/signer-session.service';
import { logger } from '../utils/logger';

const signerSessionService = new SignerSessionService();

export class SignerSessionController {

  async getSigningSession(c: Context) {
    try {
      const { id: documentId } = c.req.param();
      const employeeId = c.get('employeeId');

      if (!employeeId) return c.json({ error: 'Unauthorized' }, 401);

      const task = await signerSessionService.getSigningSession(employeeId, documentId);

      if (!task) {
        return c.json({ error: 'The signing task was not found or you do not have access.' }, 404);
      }

      const origin = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;
      const pdfUrl = `${origin}/documents/view/${task.pdfPath}`;
      
      let signatureImageUrl = null;
      if (task.signatureImagePath) {
        signatureImageUrl = `${origin}/signatures/view/${task.signatureImagePath}`;
      }

      return c.json({
        documentId: documentId,
        documentTitle: task.documentTitle,
        pdfUrl: pdfUrl,
        fields: [{
          ...(task.position as object), 
          id: task.signatureTaskId,
          signed: task.status === 'signed',
          signatureImageUrl: signatureImageUrl,
        }]
      }, 200);

    } catch (error) {
      logger.error({ err: error }, 'Get Signing Session Error');
      return c.json({ error: 'Failed to retrieve signing session data.' }, 500);
    }
  };

  signDocument = async (c: Context) => {
    try {
      const { id: documentId } = c.req.param();
      const employeeId = c.get('employeeId');
      
      const body = await c.req.json();
      const { signatureId } = body;

      if (!signatureId) {
        return c.json({ error: 'Signature ID is required.' }, 400);
      }

      const result = await signerSessionService.signDocument(employeeId, documentId, signatureId);

      const origin = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;
      const fullPdfUrl = `${origin}/signers/documents/view/${result.pdfUrl}`;

      return c.json({
        message: result.message,
        pdfUrl: fullPdfUrl,
        signedAt: new Date()
      }, 200);

    } catch (error: any) {
      console.error('Sign Document Error:', error);
      if (error.message.includes('not found')) {
          return c.json({ error: error.message }, 404);
      }
      return c.json({ error: 'Failed to process signature: ' + error.message }, 500);
    }
  };
}