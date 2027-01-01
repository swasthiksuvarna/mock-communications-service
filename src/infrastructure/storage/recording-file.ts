const MAX_BYTES = 25 * 1024 * 1024;

export class InvalidRecordingError extends Error {
  constructor(reason: string) {
    super(`Invalid recording: ${reason}`);
    this.name = 'InvalidRecordingError';
  }
}

/** Accepts an ID3 tag or an MPEG frame sync; anything else never reaches the bucket. */
export function assertValidMp3(body: Buffer): void {
  if (body.length === 0 || body.length > MAX_BYTES) throw new InvalidRecordingError('size out of range');
  const hasId3Tag = body.subarray(0, 3).toString('latin1') === 'ID3';
  const hasFrameSync = body[0] === 0xff && ((body[1] ?? 0) & 0xe0) === 0xe0;
  if (!hasId3Tag && !hasFrameSync) throw new InvalidRecordingError('not an MP3 file');
}
