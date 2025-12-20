import { z } from '@hono/zod-openapi';

export const DocumentSchema = z.object({
  id: z.string().uuid(),
  batchId: z.string(),
  title: z.string(),
  filename: z.string(),
  status: z.enum(['draft', 'pending', 'approved', 'rejected']),
  createdAt: z.union([z.string(), z.date()]).transform((val) => 
  val instanceof Date ? val.toISOString() : val
).openapi({
  type: 'string',
  format: 'date-time', 
  example: '2025-12-19T10:00:00.000Z'
}),
updatedAt: z.union([z.string(), z.date()]).optional().transform((val) => 
  val instanceof Date ? val.toISOString() : val
).openapi({
  type: 'string',
  format: 'date-time'
}),
  sizeBytes: z.number(),
}).openapi('Document');

export const UploadResponseSchema = z.object({
  uploadBatchId: z.string(),
  uploaded: z.array(DocumentSchema),
  failed: z.array(z.object({
    filename: z.string(),
    reason: z.string()
  }))
}).openapi('DocumentUploadResponse');

export const BatchResponseSchema = z.object({
  batchId: z.string(),
  documents: z.array(DocumentSchema),
  totalCount: z.number()
}).openapi('DocumentBatchResponse');