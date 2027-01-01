import { describe, expect, it } from 'vitest';
import { assertValidMp3, InvalidRecordingError } from '../src/infrastructure/storage/recording-file';

describe('assertValidMp3', () => {
  it.each([Buffer.from('ID3\u0004rest'), Buffer.from([0xff, 0xfb, 0x90, 0x00])])(
    'accepts an MP3 header',
    (body) => {
      expect(() => assertValidMp3(body)).not.toThrow();
    },
  );

  it.each([Buffer.alloc(0), Buffer.from('<html>'), Buffer.alloc(26 * 1024 * 1024, 0xff)])(
    'rejects bad input',
    (body) => {
      expect(() => assertValidMp3(body)).toThrow(InvalidRecordingError);
    },
  );
});
