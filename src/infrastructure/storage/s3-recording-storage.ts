import { readFile } from 'node:fs/promises';
import { CreateBucketCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { RecordingStorage } from '../../application/ports';
import { assertValidMp3 } from './recording-file';

export interface S3Options {
  bucket: string;
  region: string;
  recordingFile: string;
  urlTtlSeconds: number;
  serverSideEncryption?: 'AES256' | 'aws:kms';
  /** Unset on AWS. Set for an S3-compatible mock. */
  endpoint?: string;
  /** Host that API consumers can reach, when it differs from the in-cluster endpoint. */
  publicEndpoint?: string;
}

/** Private bucket; objects are reachable only through short-lived signed URLs. */
export class S3RecordingStorage implements RecordingStorage {
  private readonly client: S3Client;
  private readonly signer: S3Client;

  constructor(private readonly options: S3Options) {
    const build = (endpoint?: string) =>
      new S3Client({ region: options.region, ...(endpoint && { endpoint, forcePathStyle: true }) });
    this.client = build(options.endpoint);
    this.signer = build(options.publicEndpoint ?? options.endpoint);
  }

  /** For the local mock only; on AWS the bucket is provisioned by infrastructure code. */
  async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new CreateBucketCommand({ Bucket: this.options.bucket }));
    } catch (error) {
      const name = (error as Error).name;
      if (name !== 'BucketAlreadyOwnedByYou' && name !== 'BucketAlreadyExists') throw error;
    }
  }

  /**
   * Switches to multipart above 5 MiB and aborts the parts on failure. S3 verifies the SHA-256
   * checksum, so a corrupted transfer is rejected. The key is deterministic, so retries overwrite.
   */
  async upload(callId: string): Promise<string> {
    const key = `recordings/${callId}.mp3`;
    // Path is deployment configuration.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const body = await readFile(this.options.recordingFile);
    assertValidMp3(body);

    await new Upload({
      client: this.client,
      queueSize: 4,
      params: {
        Bucket: this.options.bucket,
        Key: key,
        Body: body,
        ContentType: 'audio/mpeg',
        ChecksumAlgorithm: 'SHA256',
        ServerSideEncryption: this.options.serverSideEncryption,
      },
    }).done();
    return key;
  }

  urlFor(recordingKey: string): Promise<string> {
    return getSignedUrl(
      this.signer,
      new GetObjectCommand({
        Bucket: this.options.bucket,
        Key: recordingKey,
        ResponseContentDisposition: 'attachment',
        ResponseCacheControl: 'no-store',
      }),
      { expiresIn: this.options.urlTtlSeconds },
    );
  }
}
