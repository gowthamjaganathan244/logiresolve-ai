/**
 * Evidence storage contract (private S3 bucket, presigned uploads, malware scanning).
 *
 * Flow: createUploadUrl → browser PUTs directly to S3 → confirmUpload (backend HeadObject checks
 * size, type and checksum) → GuardDuty Malware Protection for S3 tags the object → scan result
 * event updates the attachment. A presigned URL is never treated as a completed upload, and a
 * completed upload is never treated as safe until the scan result is CLEAN.
 */
import type { ScanStatus } from '@/lib/domain/types';
import { notConfigured } from './not-configured';

export interface UploadAuthorisation {
  uploadId: string;
  url: string;
  /** Required headers for the PUT (content-type, checksum, SSE-KMS). */
  headers: Record<string, string>;
  expiresAt: string;
  objectKey: string; // evidence/{caseId}/{uploadId}/{safeFileName}
}
export interface EvidenceStorage {
  createUploadUrl(input: {
    caseId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    sha256: string;
    uploadedBy: string;
  }): Promise<UploadAuthorisation>;
  confirmUpload(uploadId: string): Promise<{ objectKey: string; sizeBytes: number; scanStatus: ScanStatus }>;
  scanStatus(objectKey: string): Promise<ScanStatus>;
  /** Short-lived download URL, only for CLEAN objects and authorised staff. */
  createDownloadUrl(objectKey: string, requestedBy: string): Promise<{ url: string; expiresAt: string }>;
}
export const EVIDENCE_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  allowedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf', 'text/plain'],
  uploadUrlTtlSeconds: 300,
  downloadUrlTtlSeconds: 60,
};

export class LiveEvidenceStorage implements EvidenceStorage {
  createUploadUrl(): Promise<never> {
    return notConfigured('Amazon S3 evidence storage');
  }
  confirmUpload(): Promise<never> {
    return notConfigured('Amazon S3 evidence storage');
  }
  scanStatus(): Promise<never> {
    return notConfigured('Amazon S3 evidence storage');
  }
  createDownloadUrl(): Promise<never> {
    return notConfigured('Amazon S3 evidence storage');
  }
}
