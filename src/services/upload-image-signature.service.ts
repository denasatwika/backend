import { promises as fs } from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import { db } from '../db/db';
import { signatures } from '../db/schema';
import { eq, desc } from 'drizzle-orm';
import { ensureStorageDirectories } from '../utils/storage';

const STORAGE_PATH = path.resolve(process.cwd(), 'storage', 'signatures');

export class SignatureService {
  
  async getSignaturesByUserId(userId: string) {
    return await db.select()
      .from(signatures)
      .where(eq(signatures.userId, userId))
      .orderBy(desc(signatures.createdAt));
  }

  async saveSignature(userId: string, imageBuffer: Buffer, extension: string = '.png') {
    await ensureStorageDirectories();

    const [existingSignature] = await db.select()
        .from(signatures)
        .where(eq(signatures.userId, userId));

    if (existingSignature) {
        const oldFilePath = path.join(STORAGE_PATH, existingSignature.signatureImagePath);
        try {
            await fs.unlink(oldFilePath);
        } catch (unlinkError: any) {
            console.warn(`Gagal menghapus file lama ${oldFilePath}:`, unlinkError.message);
        }
    }

    const uniqueFilename = `${Date.now()}-${randomUUID()}${extension}`;
    const signatureFilePath = path.join(STORAGE_PATH, uniqueFilename);
    
    await fs.writeFile(signatureFilePath, imageBuffer);

    if (existingSignature) {
        const [updated] = await db.update(signatures)
            .set({ signatureImagePath: uniqueFilename, createdAt: new Date() })
            .where(eq(signatures.id, existingSignature.id))
            .returning();
        return { action: 'updated', data: updated };
    } else {
        const [inserted] = await db.insert(signatures).values({
            userId: userId,
            signatureImagePath: uniqueFilename,
        }).returning();
        return { action: 'created', data: inserted };
    }
  }
}