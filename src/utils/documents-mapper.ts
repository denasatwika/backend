export const toDocumentDTO = (doc: any, baseUrl: string) => {
  return {
    id: doc.id,
    title: doc.title,
    status: doc.status,
    mimeType: doc.mimeType,
    size: doc.sizeBytes, 
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : doc.createdAt,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc.updatedAt,
    documentUrl: `${baseUrl}/documents/view/${doc.filePath}`,
    
    signatories: doc.signatories?.map((sig: any) => ({
      id: sig.id,
      status: sig.status,
      name: sig.signerName,
      role: sig.signerRole,
      position: sig.position
    })) || []
  };
};