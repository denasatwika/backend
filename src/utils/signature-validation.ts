import { z } from '@hono/zod-openapi';
import { uuid } from 'zod';

export const UploadImageSignatureSchema = z.object({
  signatureFile: z
    .any() 
    .openapi({
      type: 'string',
      format: 'binary',
      description: 'The signature image file (PNG or JPG, max 2MB).',
    }),
});

export const UploadCanvasRequestSchema = z.object({
  signatureBase64: z.string().openapi({
    example: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE...',
    description: 'Base64 encoded PNG image data of the signature',
  })
  .refine((val) => val.startsWith('data:image/png;base64,'), {
    message: 'Invalid PNG base64 data',
  }),
});

export const SignatureResponseSchema = z.object({
  id: z.string().uuid().openapi({ example: '550e8400-e29b-41d4-a716-446655440000' }),
  userId: z.string().uuid().openapi({ example: 'a93b7ba5-0e17-4b87-bfa2-2d12e22ed331' }),
  
  signatureUrl: z.string().openapi({ 
    example: 'http://localhost:8787/signatures/view/1723123-uuid.png',
    description: 'URL to access the uploaded signature image'
  }),
  
  createdAt: z.string().or(z.date()).openapi({ example: '2024-01-30T10:00:00Z' }),
  updatedAt: z.string().or(z.date()).nullable().openapi({ example: '2024-01-30T12:00:00Z' }),
});