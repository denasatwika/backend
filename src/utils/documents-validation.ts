import { z } from '@hono/zod-openapi';

export const DocumentSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  status: z.enum(['draft', 'pending', 'approved', 'rejected']),
  uploaderName: z.string().nullable().optional(),

  createdAt: z.union([z.string(), z.date()]).transform((val) => 
    val instanceof Date ? val.toISOString() : val
  ).openapi({ type: 'string', format: 'date-time' }),
  
  updatedAt: z.union([z.string(), z.date()]).optional().transform((val) => 
    val instanceof Date ? val.toISOString() : val
  ).openapi({ type: 'string', format: 'date-time' }),

  size: z.number(),    
  mimeType: z.string().optional(), 
}).openapi('Document');

export const UploadResponseSchema = z.object({
  batchId: z.string(), 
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

const SignerItemSchema = z.object({
  userId: z.string().uuid(),
  position: z.object({
    page: z.number(),
    x: z.number(),
    y: z.number(),
  }).loose()
});

export const UpdateDocumentRequestSchema = z.object({
  title: z.string().optional(),
  signers: z.array(SignerItemSchema).optional(),
}).openapi('UpdateDocumentRequest');

export const DocumentListResponseSchema = z.array(DocumentSchema)
  .openapi('DocumentListResponse');

export const DeleteResponseSchema = z.object({
  message: z.string()
}).openapi('DeleteResponse');

export const SignerSessionResponseSchema = z.object({
  documentId: z.string().uuid(),
  documentTitle: z.string(),
  pdfUrl: z.string(),
  fields: z.array(z.object({
    id: z.number(), 
    signed: z.boolean(),
    signatureImageUrl: z.string().nullable(),
    page: z.number().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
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

export const DocumentDetailResponseSchema = DocumentSchema.extend({
  signatories: z.array(SignatorySchema)
}).openapi('DocumentDetailResponse');

export const NotificationSchema = z.object({
  id: z.string().uuid(),
  status: z.string(),
  title: z.string(),
  documentId: z.string().uuid().nullable(),
  isRead: z.boolean(),
  createdAt: z.string(),
});