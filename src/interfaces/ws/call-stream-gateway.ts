import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Logger } from 'pino';
import { WebSocket, WebSocketServer } from 'ws';
import type { CallEventStream, LiveCallStore } from '../../application/ports';
import type { GetCall } from '../../application/use-cases/get-call';
import type { CallStateChanged } from '../../domain/calling/call-event';
import { CallStatus } from '../../domain/calling/call-status';
import type { Authenticator } from '../auth/authenticator';
import type { StreamTickets } from './ticket';

const PATH = /^\/calls\/([0-9a-f-]{36})\/events$/i;
const HEARTBEAT_MS = 30_000;
const MAX_BUFFERED_BYTES = 64 * 1024;

/** Streams one call's transitions to each connected socket. */
export class CallStreamGateway {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  private readonly alive = new WeakSet<WebSocket>();
  private heartbeat?: NodeJS.Timeout;

  constructor(
    private readonly events: CallEventStream,
    private readonly store: LiveCallStore,
    private readonly getCall: GetCall,
    private readonly authenticator: Authenticator,
    private readonly tickets: StreamTickets,
    private readonly logger: Logger,
    private readonly maxConnections: number,
  ) {}

  attach(http: Server): void {
    http.on('upgrade', (request, socket, head) => {
      this.upgrade(request, socket, head).catch((error: unknown) => {
        this.logger.error({ err: error }, 'websocket upgrade failed');
        socket.destroy();
      });
    });
    this.heartbeat = setInterval(() => this.ping(), HEARTBEAT_MS);
  }

  close(): void {
    clearInterval(this.heartbeat);
    this.server.clients.forEach((client) => client.close(1001, 'server shutting down'));
  }

  private async upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    socket.on('error', () => socket.destroy());
    const url = new URL(request.url ?? '/', 'http://internal');
    const callId = PATH.exec(url.pathname)?.[1];
    if (!callId) return this.reject(socket, '404 Not Found');

    if (this.server.clients.size >= this.maxConnections)
      return this.reject(socket, '503 Service Unavailable');

    const ticket = url.searchParams.get('ticket');
    if (!ticket || !this.tickets.verify(callId, ticket)) {
      const source = request.socket.remoteAddress ?? 'unknown';
      const auth = await this.authenticator.authenticate(request.headers.authorization, source);
      if (auth.kind !== 'ok') {
        return this.reject(socket, auth.kind === 'throttled' ? '429 Too Many Requests' : '401 Unauthorized');
      }
      const owned = await this.getCall.execute(callId, auth.client.id).catch(() => null);
      if (!owned) return this.reject(socket, '404 Not Found');
    }

    this.server.handleUpgrade(request, socket, head, (ws) => {
      this.stream(ws, callId).catch((error: unknown) => {
        this.logger.error({ error, callId }, 'call stream failed');
        ws.close(1011);
      });
    });
  }

  /** Subscribe first, then replay history, so no transition falls between the two. */
  private async stream(ws: WebSocket, callId: string): Promise<void> {
    this.alive.add(ws);
    ws.on('pong', () => this.alive.add(ws));
    ws.on('error', () => ws.terminate());

    let lastVersion = 0;
    let pending: CallStateChanged[] | null = [];
    const send = (event: CallStateChanged) => {
      if (event.version <= lastVersion || ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) return ws.close(1013, 'slow consumer');
      lastVersion = event.version;
      ws.send(
        JSON.stringify({
          type: 'call.state_changed',
          call_id: event.callId,
          status: event.status,
          occurred_at: event.occurredAt,
        }),
      );
      if (event.status === CallStatus.Completed) ws.close(1000, 'call completed');
    };

    const unsubscribe = this.events.subscribe(callId, (event) =>
      pending ? pending.push(event) : send(event),
    );
    ws.on('close', unsubscribe);

    const history = await this.store.history(callId);
    history
      .concat(pending)
      .sort((a, b) => a.version - b.version)
      .forEach(send);
    pending = null;

    // History expires after completion; an old call gets a clean close.
    if (history.length === 0 && (await this.store.findById(callId)) === null) {
      ws.close(1000, 'call no longer live');
    }
  }

  private ping(): void {
    this.server.clients.forEach((ws) => {
      if (!this.alive.delete(ws)) return ws.terminate();
      ws.ping();
    });
  }

  private reject(socket: Duplex, status: string): void {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }
}
