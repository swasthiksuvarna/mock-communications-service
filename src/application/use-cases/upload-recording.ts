import type { Clock, LiveCallStore, RecordingStorage } from '../ports';

export class UploadRecording {
  constructor(
    private readonly store: LiveCallStore,
    private readonly storage: RecordingStorage,
    private readonly clock: Clock,
  ) {}

  /** Idempotent: the object key is derived from the call id and attaching happens once. */
  async execute(callId: string): Promise<void> {
    const call = await this.store.findById(callId);
    if (!call?.needsRecording) return;
    const key = await this.storage.upload(callId);
    await this.store.attachRecording(callId, key, this.clock.now());
  }
}
