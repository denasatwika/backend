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

export const SignerSessionResponseSchema = z.object({
  documentId: z.string(),
  documentTitle: z.string(),
  pdfUrl: z.string(),
  fields: z.array(z.object({
    id: z.string(),
    page: z.number().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
    signed: z.boolean(),
    signatureImageUrl: z.string().nullable(),
  }))
});

export const SignatorySchema = z.object({
  id: z.string().uuid(),
  status: z.string(),
  signedAt: z.string().nullable().optional(),
  rejectedReason: z.string().nullable().optional(),

  name: z.string().nullable().optional(),
  role: z.string().nullable().optional(),
  
  position: z.any().optional(), 
  userId: z.string().uuid()
});