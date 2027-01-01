import type { Call } from '../../domain/calling/call';
import { CallNotFoundError } from '../../domain/calling/errors';
import type { CallReader, RecordingStorage } from '../ports';

export interface CallView {
  readonly call: Call;
  readonly recordingUrl: string | null;
}

export class GetCall {
  constructor(
    private readonly live: CallReader,
    private readonly archive: CallReader,
    private readonly storage: RecordingStorage,
  ) {}

  /** A call owned by another API key is reported as not found, so ids cannot be probed. */
  async execute(callId: string, apiClientId: string): Promise<CallView> {
    const call = (await this.live.findById(callId)) ?? (await this.archive.findById(callId));
    if (!call || call.apiClientId !== apiClientId) throw new CallNotFoundError();

    const recordingUrl = call.recordingKey ? await this.storage.urlFor(call.recordingKey) : null;
    return { call, recordingUrl };
  }
}
