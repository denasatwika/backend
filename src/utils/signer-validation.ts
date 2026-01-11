import { z } from 'zod';

export const SignatureSchema = z.object({
  id: z.string().uuid().or(z.number()), 
  userId: z.string().or(z.number()),
  signatureImagePath: z.string(),
  createdAt: z.string(),
  signatureImageUrl: z.string().optional()
});

export const SignatureResponseSchema = z.object({
    data: z.union([SignatureSchema, z.array(SignatureSchema)])
});