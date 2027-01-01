import { describe, expect, it } from 'vitest';
import { AdvanceCall } from '../src/application/use-cases/advance-call';
import { UploadRecording } from '../src/application/use-cases/upload-recording';
import { clock, InMemoryCallStore, newCall, now, RecordingSpy, timing } from './fakes';

const setup = (call = newCall()) => {
  const store = new InMemoryCallStore(call);
  const spy = new RecordingSpy();
  return { store, spy, advance: new AdvanceCall(store, spy, spy, timing, clock) };
};

describe('AdvanceCall', () => {
  it('commits the transition and schedules the next one', async () => {
    const { store, spy, advance } = setup();
    await advance.execute(store.call.id, 'QUEUED');
    expect(store.call.status).toBe('RINGING');
    expect(spy.scheduled).toEqual(['RINGING']);
  });

  it('does not advance twice when a job is redelivered', async () => {
    const { store, advance } = setup();
    await advance.execute(store.call.id, 'QUEUED');
    await advance.execute(store.call.id, 'QUEUED');
    expect(store.call.status).toBe('RINGING');
    expect(store.call.version).toBe(2);
  });

  it('queues the recording once the call completes', async () => {
    const { store, spy, advance } = setup(newCall().advance(now).advance(now));
    await advance.execute(store.call.id, 'ANSWERED');
    expect(store.call.status).toBe('COMPLETED');
    expect(spy.enqueued).toEqual([store.call.id]);
  });
});

describe('UploadRecording', () => {
  it('uploads only once', async () => {
    const { store } = setup(newCall().advance(now).advance(now).advance(now));
    let uploads = 0;
    const storage = { upload: async () => `key-${++uploads}`, urlFor: async (key: string) => key };
    const useCase = new UploadRecording(store, storage, clock);
    await useCase.execute(store.call.id);
    await useCase.execute(store.call.id);
    expect(uploads).toBe(1);
    expect(store.call.recordingKey).toBe('key-1');
  });
});
