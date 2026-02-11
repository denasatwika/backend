import { db } from '../db/db';
import { userSignatures, documents, signatures } from '../db/schema';
import { eq, and } from 'drizzle-orm';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import fs from 'fs/promises';

export class SignerSessionService {
  
  async getSigningSession(userId: string, documentId: string) {
    const result = await db
      .select({
        signatureTaskId: userSignatures.id,
        position: userSignatures.position,
        status: userSignatures.status,
        
        documentTitle: documents.title,
        pdfPath: documents.filePath,
        signatureImagePath: signatures.signatureImagePath,
      })
      .from(userSignatures)
      .innerJoin(documents, eq(userSignatures.documentId, documents.id))
      .leftJoin(signatures, eq(signatures.userId, userId)) 
      .where(
        and(
          eq(userSignatures.documentId, documentId),
          eq(userSignatures.userId, userId)
        )
      )

    return result[0] || null;
  }

  async signDocument(userId: string, documentId: string, signatureId: string) {
    const [taskToSign] = await db
      .select()
      .from(userSignatures)
      .where(and(
        eq(userSignatures.documentId, documentId),
        eq(userSignatures.userId, userId),
        eq(userSignatures.status, 'pending')
      ))
      .limit(1);

    if (!taskToSign) {
      throw new Error('The signature task has not been found or has been completed.');
    }

    const [docData] = await db.select().from(documents).where(eq(documents.id, documentId)).limit(1);
    const [sigData] = await db.select().from(signatures).where(eq(signatures.id, signatureId)).limit(1);

    if (!docData || !sigData) {
      throw new Error('Document or signature file not found in database.');
    }

    const storagePath = path.resolve(process.cwd(), 'storage');
    const pdfPath = path.join(storagePath, 'documents', docData.filePath);
    const signaturePath = path.join(storagePath, 'signatures', sigData.signatureImagePath);

    try {
      await fs.access(pdfPath);
      await fs.access(signaturePath);
    } catch (e) {
      throw new Error('Document or signature file not found on server.');
    }

    const pdfBuffer = await fs.readFile(pdfPath);
    const signatureBuffer = await fs.readFile(signaturePath);

    const pdfDoc = await PDFDocument.load(pdfBuffer);
    const pngImage = await pdfDoc.embedPng(signatureBuffer);

    const position = taskToSign.position as any; 
   
    if (!position || !position.page) {
        throw new Error("The signature position is invalid on this task.");
    }

    const pages = pdfDoc.getPages();
    const targetPage = pages[position.page - 1]; 
    if (!targetPage) throw new Error("Target page not found in PDF.");

    const { height: pageHeight } = targetPage.getSize();
    const finalY = pageHeight - position.y - position.height;

    targetPage.drawImage(pngImage, {
      x: position.x,
      y: finalY,
      width: position.width,
      height: position.height,
    });

    const pdfBytes = await pdfDoc.save();
    const newFilename = `signed-${Date.now()}-${docData.filename}`; 
    const newFilePath = path.join(storagePath, 'documents', newFilename);
    
    await fs.writeFile(newFilePath, pdfBytes);

    await db.transaction(async (tx) => {
      await tx.update(userSignatures)
        .set({
          signatureId: signatureId,
          status: 'signed',
          signedAt: new Date(),
        })
        .where(eq(userSignatures.id, taskToSign.id));

      await tx.update(documents)
        .set({
            filePath: newFilename, 
            updatedAt: new Date(),
        })
        .where(eq(documents.id, documentId));
    });

    return {
        success: true,
        message: 'Document signed successfully.',
        pdfUrl: newFilename,
        documentId: documentId
    };
  }

  async rejectDocument(userId: string, documentId: string, reason: string) {
    const [taskToReject] = await db.select({ id: userSignatures.id })
        .from(userSignatures)
        .where(and(
            eq(userSignatures.documentId, documentId),
            eq(userSignatures.userId, userId),
            eq(userSignatures.status, 'pending')
        ));
    
    if (!taskToReject) {
        throw new Error('The signature task has not been found or has been completed.');
    }

    return await db.transaction(async (tx) => {
        await tx.update(userSignatures)
            .set({
                status: 'rejected',
                rejectedReason: reason,
                signedAt: new Date()
            })
            .where(eq(userSignatures.id, taskToReject.id));

        await tx.update(documents)
            .set({ 
                status: 'rejected', 
                updatedAt: new Date() 
            })
            .where(eq(documents.id, documentId));

        return { message: 'Document was successfully rejected.' };
    });
  }
}