import { eq } from 'drizzle-orm';
import { db } from '../db/db';
import { signatures } from '../db/schema';
import path from 'path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export class SignerUploadSignatureService {

  async uploadImageSignature(userId: string, file: File) {
    const uploadDir = path.resolve(process.cwd(), 'storage', 'signatures');
    await fs.mkdir(uploadDir, { recursive: true });

    const [existingSignature] = await db
      .select()
      .from(signatures)
      .where(eq(signatures.userId, userId))
      .limit(1);

    if (existingSignature) {
      const oldFilePath = path.join(uploadDir, existingSignature.signatureImagePath);
      try {
        const fileExists = await fs.stat(oldFilePath).then(() => true).catch(() => false);
        if (fileExists) {
          await fs.unlink(oldFilePath);
        }
      } catch (unlinkError) {
        console.warn(`[WARNING] Failed to delete old signature file ${oldFilePath}:`, unlinkError);
      }
    }

    const fileExt = path.extname(file.name) || '.png';
    const uniqueFilename = `${Date.now()}-${randomUUID()}${fileExt}`;
    const destinationPath = path.join(uploadDir, uniqueFilename);

    await Bun.write(destinationPath, file);

    if (existingSignature) {
      const [updated] = await db
        .update(signatures)
        .set({
          signatureImagePath: uniqueFilename,
          updatedAt: new Date(),
        })
        .where(eq(signatures.id, existingSignature.id))
        .returning();
      return updated;
    } else {
      const [inserted] = await db
        .insert(signatures)
        .values({
          userId: userId,
          signatureImagePath: uniqueFilename,
        })
        .returning();
      return inserted;
    }
  }

  async uploadCanvasSignature(userId: string, base64String: string) {
    const uploadDir = path.resolve(process.cwd(), 'storage', 'signatures');
    await fs.mkdir(uploadDir, { recursive: true });

    const [existingSignature] = await db
      .select()
      .from(signatures)
      .where(eq(signatures.userId, userId))
      .limit(1);

    if (existingSignature) {
      const oldFilePath = path.join(uploadDir, existingSignature.signatureImagePath);
      try {
        const fileExists = await fs.stat(oldFilePath).then(() => true).catch(() => false);
        if (fileExists) await fs.unlink(oldFilePath);
      } catch (e) {
        console.warn('Failed to delete old signature file:', e);
      }
    }

    const base64Data = base64String.replace(/^data:image\/png;base64,/, "");
    const imageBuffer = Buffer.from(base64Data, 'base64');
    
    const uniqueFilename = `${Date.now()}-${randomUUID()}.png`;
    const destinationPath = path.join(uploadDir, uniqueFilename);

    await Bun.write(destinationPath, imageBuffer);

    if (existingSignature) {
      const [updated] = await db
        .update(signatures)
        .set({
          signatureImagePath: uniqueFilename,
          updatedAt: new Date(),
        })
        .where(eq(signatures.id, existingSignature.id))
        .returning();
      return updated;
    } else {
      const [inserted] = await db
        .insert(signatures)
        .values({
          userId: userId,
          signatureImagePath: uniqueFilename,
        })
        .returning();
      return inserted;
    }
  }
}