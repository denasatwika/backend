import { db } from '../db/db';
import { userSignatures, documents, signatures } from '../db/schema';
import { eq, and } from 'drizzle-orm';

export class SignerService {
  
  async getSigningSession(documentId: string, userId: string) {
    const [task] = await db.select({
        signatureTaskId: userSignatures.id,
        documentTitle: documents.title,
        pdfPath: documents.filePath,
        position: userSignatures.position,
        status: userSignatures.status,
        signatureImagePath: signatures.signatureImagePath,
    })
    .from(userSignatures)
    .innerJoin(documents, eq(userSignatures.documentId, documents.id))
    .leftJoin(signatures, eq(userSignatures.signatureId, signatures.id))
    .where(and(
        eq(userSignatures.documentId, documentId),
        eq(userSignatures.userId, userId)
    ));

    return task;
  }
}