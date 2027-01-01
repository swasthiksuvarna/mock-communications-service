import type Redis from 'ioredis';
import type { CallEventStream } from '../../application/ports';
import type { CallStateChanged } from '../../domain/calling/call-event';
import { keys } from './keys';

type Listener = (event: CallStateChanged) => void;

/** One Redis subscription per process, fanned out in memory to the sockets it serves. */
export class RedisEventStream implements CallEventStream {
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(private readonly subscriber: Redis) {}

  async start(): Promise<void> {
    this.subscriber.on('message', (_channel, message) => {
      const event = JSON.parse(message) as CallStateChanged;
      this.listeners.get(event.callId)?.forEach((listener) => listener(event));
    });
    await this.subscriber.subscribe(keys.events);
  }

  subscribe(callId: string, listener: Listener): () => void {
    const set = this.listeners.get(callId) ?? new Set<Listener>();
    this.listeners.set(callId, set.add(listener));
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(callId);
    };
  }
}
