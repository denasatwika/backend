import { db } from '../db/db';
import { documents, userSignatures, employees, notifications } from '../db/schema';
import { eq, type InferInsertModel } from 'drizzle-orm';
import { join, extname } from 'path';
import { mkdir } from 'fs/promises';
import { NotFoundError } from '../types/errors';
import { logger } from '../utils/logger';
import { websocketService } from "./websocket.service";

export class DocumentUpdateService {
  private storagePath = join(process.cwd(), 'storage', 'documents');

  constructor() {
    this.ensureStorageDirectory();
  }

  private async ensureStorageDirectory() {
    await mkdir(this.storagePath, { recursive: true });
  }

  async updateDocument(docId: string, data: { title?: string; signers?: any[] }) {
    logger.info({ docId }, 'Starting document update transaction');

    const existingDoc = await db.query.documents.findFirst({
        where: eq(documents.id, docId)
    });
    
    if (!existingDoc) {
        throw new NotFoundError('Document');
    }

    await db.transaction(async (tx) => {
      if (data.title) {
        await tx.update(documents)
          .set({ 
            title: data.title, 
            updatedAt: new Date() 
          })
          .where(eq(documents.id, docId));
      }

      if (data.signers && Array.isArray(data.signers)) {
        await tx.delete(userSignatures).where(eq(userSignatures.documentId, docId));

        if (data.signers.length > 0) {
          type NewSignature = InferInsertModel<typeof userSignatures>;

          const signatureTasks: NewSignature[] = data.signers.map((signer: any) => ({
            documentId: docId,
            userId: signer.userId,
            position: signer.position,
            status: 'pending',
          }));

          await tx.insert(userSignatures).values(signatureTasks);

          await tx.update(documents)
            .set({ status: 'pending', updatedAt: new Date() })
            .where(eq(documents.id, docId));
        
        } else {
          await tx.update(documents)
            .set({ status: 'draft', updatedAt: new Date() })
            .where(eq(documents.id, docId));
        }
      }
    });

    const finalDoc = await db.query.documents.findFirst({
        where: eq(documents.id, docId)
    });

    const signatories = await db
      .select({
        id: userSignatures.id,
        userId: userSignatures.userId,
        status: userSignatures.status,
        position: userSignatures.position,
        signerName: employees.fullName,
        signerRole: employees.role,
      })
      .from(userSignatures)
      .leftJoin(employees, eq(userSignatures.userId, employees.id))
      .where(eq(userSignatures.documentId, docId));

    if (data.signers && data.signers.length > 0) {
      for (const signer of signatories) {
        if (signer.status === 'pending') {
          const [notif] = await db.insert(notifications).values({
            userId: signer.userId,
            status: "Menunggu Aksi",
            title: finalDoc?.title || "Tanpa Judul",
            documentId: docId,
          }).returning();

          websocketService.sendMessage(signer.userId, {
            type: "NEW_DOCUMENT_ASSIGNED",
            payload: {
              status: notif.status,
              title: notif.title,
              documentId: notif.documentId,
              timestamp: notif.createdAt.toISOString()
            }
          });
        }
      }
    }
    
    return {
        ...finalDoc,
        signatories
    };
  }
}