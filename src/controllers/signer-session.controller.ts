import { Context } from 'hono';
import { SignerService } from '../services/signer-session.service';

const signerService = new SignerService();

export class SignerController {

  async getSigningSession(c: Context) {
    try {
        const id = c.req.param('id');
        const userId = c.req.query('userId');

        if (!id) {
            return c.json({ error: 'Invalid Document ID.' }, 400);
        }
        if (!userId) {
            return c.json({ error: 'userId is required as a query parameter.' }, 400);
        }

        const task = await signerService.getSigningSession(id, userId);

        if (!task) {
            return c.json({ error: 'Signing task not found.' }, 404);
        }

        const origin = new URL(c.req.url).origin;
        
        const pdfUrl = `${origin}/storage/documents/${task.pdfPath}`;
        
        let signatureImageUrl = null;
        if (task.signatureImagePath) {
            signatureImageUrl = `${origin}/api/signatures/view/${task.signatureImagePath}`;
        }

        return c.json({
            documentId: id,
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
        console.error(`Error ID ${c.req.param('id')}:`, error);
        return c.json({ error: 'Internal Server Error.' }, 500);
    }
  }
}