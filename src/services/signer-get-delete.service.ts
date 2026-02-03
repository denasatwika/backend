import { eq, desc, and } from 'drizzle-orm';
import { db } from '../db/db';
import { documents, userSignatures, employees } from '../db/schema';

export class SignerGetDeleteService {
  async getAllDocuments(userId: string) {
    const results = await db
      .select({
        id: documents.id,
        title: documents.title,
        filename: documents.filename,
        filePath: documents.filePath,
        sizeBytes: documents.sizeBytes,
        createdAt: documents.createdAt,
        updatedAt: documents.updatedAt,
        signatureId: userSignatures.id,
        uploaderName: employees.fullName,
        mySignatureStatus: userSignatures.status, 
      })
      .from(userSignatures)
      .innerJoin(documents, eq(userSignatures.documentId, documents.id))
      .leftJoin(employees, eq(documents.uploadedByUserId, employees.id))
      .where(
        and(
          eq(userSignatures.userId, userId),
        )
      )
      .orderBy(desc(documents.createdAt));

    return results;
  }
}