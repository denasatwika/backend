import type { AuthContext } from '../types/hono';
import { UpdateDocumentRequestSchema } from '../utils/documents-validation';
import { DocumentUpdateService } from '../services/documents-update.service';
import { AuthVariables } from '../types/hono';
import { z } from 'zod';
import { logger } from '../utils/logger';
import { AppError } from '../types/errors-documents';
import { toDocumentDTO } from '../utils/documents-mapper';
import { eq, desc } from "drizzle-orm";
import { notifications } from "../db/schema";
import { db } from '../db/db';

export class DocumentUpdateController {
  constructor(private readonly service = new DocumentUpdateService()) {}

  updateDocument = async (c: AuthContext) => {
    try {
      const docId = c.req.param('id');
      
      const body = await c.req.json(); 
      const validatedBody = UpdateDocumentRequestSchema.parse(body);

      if (!validatedBody.title && !validatedBody.signers) {
          return c.json({ error: 'Provide title or signers to update' }, 400);
      }

      const result = await this.service.updateDocument(docId, validatedBody);

      if (!result) {
        return c.json({ error: 'Document not found' }, 404);
      }

      const baseUrl = `${new URL(c.req.url).protocol}//${new URL(c.req.url).host}`;
      return c.json(toDocumentDTO(result, baseUrl), 200);

    } catch (error) {
      logger.error({ err: error }, 'Update Document Error');

        if (error instanceof z.ZodError) {
            return c.json({
            code: 'VALIDATION_ERROR',
            message: 'Input validation failed',
            details: error.flatten().fieldErrors 
            }, 400);
        }

        if (error instanceof AppError) {
            return c.json({
            code: error.errorCode,
            message: error.message
            }, error.statusCode);
        }
        return c.json({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Internal Server Error'
        }, 500);
        };
    }

  getNotifications = async (c: AuthContext) => {
    const employeeId = c.get('employeeId');

    if (!employeeId) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    const result = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, employeeId))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return c.json({ data: result }, 200);
  };

}