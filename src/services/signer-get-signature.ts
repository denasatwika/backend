import { eq } from 'drizzle-orm';
import { db } from '../db/db';
import { signatures } from '../db/schema';

export class SignerGetSignatureService {

  async getSignatureByUserId(userId: string) {
    const [signature] = await db
      .select()
      .from(signatures)
      .where(eq(signatures.userId, userId))
      .limit(1);

    return signature || null;
  }
}