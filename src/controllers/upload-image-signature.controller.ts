import type { Context } from 'hono';
import { SignatureService } from '../services/upload-image-signature.service';
import type { AuthVariables } from '../types/hono';
import { 
  AppError, 
  ForeignKeyError, 
  DatabaseError, 
  getPostgresErrorCode, 
  getPostgresConstraint 
} from '../types/errors-documents';

export class SignatureController {
  private service: SignatureService;

  constructor() {
    this.service = new SignatureService();
  }

  private handleError(c: Context, error: any) {
    console.error('Error captured in Controller:', error);

    const pgCode = getPostgresErrorCode(error);

    if (pgCode === '23503') {
      const constraint = getPostgresConstraint(error);
      const customError = new ForeignKeyError('Employee/User ID referenced does not exist.', constraint || undefined);
      return c.json({
        success: false,
        error: customError.message,
        code: customError.errorCode
      }, customError.statusCode);
    }

    if (error instanceof AppError) {
      return c.json({
        success: false,
        error: error.message,
        code: error.errorCode,
        details: (error as any).details || undefined
      }, error.statusCode);
    }

    return c.json({
      success: false,
      error: error.message || 'Unknown Internal Error', 
      originalError: error,
      stack: error.stack  
    }, 500);
  }

  getMySignature = async (c: Context<{ Variables: AuthVariables }>) => {
    try {
      const employeeId = c.get('employeeId');

      if (!employeeId) {
        return c.json({ error: 'Unauthorized' }, 401);
      }

      const data = await this.service.getSignaturesByUserId(employeeId);

      if (data.length === 0) {
        return c.json({ message: 'You don\'t have a signature yet.', data: [] }, 404);
      }

      const url = new URL(c.req.url);
      const baseUrl = `${url.protocol}//${url.host}`;

      const signaturesWithUrls = data.map(sig => ({
        ...sig,
        signatureImageUrl: `${baseUrl}/signatures/view/${sig.signatureImagePath}`
      }));

      return c.json({ data: signaturesWithUrls }, 200);

    } catch (error) {
      return this.handleError(c, error);
    }
  };

  uploadFile = async (c: Context<{ Variables: AuthVariables }>) => {
    try {
      const employeeId = c.get('employeeId');
      
      if (!employeeId) {
         return c.json({ error: 'Unauthorized: Employee ID not found' }, 401);
      }

      const body = await c.req.parseBody();
      const signatureFile = body['signatureFile'];

      if (!(signatureFile instanceof File)) {
        return c.json({ error: 'A signature file is required.' }, 400);
      }

      if (signatureFile.type !== 'image/png') {
        return c.json({ error: 'Only PNG files are allowed.' }, 415);
      }
      
      if (signatureFile.size > 2 * 1024 * 1024) { // 2MB
        return c.json({ error: 'File size exceeds 2MB.' }, 413);
      }

      const arrayBuffer = await signatureFile.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const result = await this.service.saveSignature(employeeId, buffer, '.png');

      return c.json(result.data, result.action === 'created' ? 201 : 200);

    } catch (error) {
      return this.handleError(c, error);
    }
  };

  saveCanvas = async (c: Context<{ Variables: AuthVariables }>) => {
    try {
      const employeeId = c.get('employeeId');

      if (!employeeId) {
         return c.json({ error: 'Unauthorized' }, 401);
      }

      const { signatureBase64 } = await c.req.json();

      if (!signatureBase64 || typeof signatureBase64 !== 'string' || !signatureBase64.startsWith('data:image/png;base64,')) {
        return c.json({ error: 'Format base64 tidak valid (harus PNG).' }, 400);
      }

      const base64Data = signatureBase64.replace(/^data:image\/png;base64,/, "");
      const buffer = Buffer.from(base64Data, 'base64');

      const result = await this.service.saveSignature(employeeId, buffer, '.png');

      return c.json(result.data, result.action === 'created' ? 201 : 200);

    } catch (error) {
      return this.handleError(c, error);
    }
  };
}