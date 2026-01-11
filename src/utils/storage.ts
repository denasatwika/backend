import { mkdir } from 'fs/promises';
import path from 'path';

export const ensureStorageDirectories = async () => {
  try {
    const signatureDir = path.resolve(process.cwd(), 'storage', 'signatures');

    await mkdir(signatureDir, { recursive: true });


  } catch (error) {
    console.error('CRITICAL ERROR: Gagal membuat direktori storage:', error);
    throw new Error('Failed to initialize storage directories');
  }
};