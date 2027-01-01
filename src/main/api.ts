import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import { GetCall } from '../application/use-cases/get-call';
import { InitiateCall } from '../application/use-cases/initiate-call';
import { CachingApiClientRepository } from '../infrastructure/database/repositories/caching-api-client.repository';
import { TypeOrmApiClientRepository } from '../infrastructure/database/repositories/typeorm-api-client.repository';
import { RedisAuthThrottle } from '../infrastructure/redis/redis-auth-throttle';
import { loadConfig } from '../infrastructure/config';
import { RedisRequestLimiter } from '../infrastructure/redis/redis-request-limiter';
import { RedisEventStream } from '../infrastructure/redis/redis-event-stream';
import { Authenticator } from '../interfaces/auth/authenticator';
import { createApp } from '../interfaces/http/app';
import { CallStreamGateway } from '../interfaces/ws/call-stream-gateway';
import { StreamTickets } from '../interfaces/ws/ticket';
import { buildContainer, closeContainer, onShutdown, startManagement } from './container';

async function main(): Promise<void> {
  const container = await buildContainer(loadConfig());
  const subscriber = container.redis.duplicate();
  subscriber.on('error', (error) => container.logger.error({ error }, 'redis subscriber error'));
  const events = new RedisEventStream(subscriber);
  await events.start();

  const authenticator = new Authenticator(
    new CachingApiClientRepository(new TypeOrmApiClientRepository(container.dataSource)),
    new RedisAuthThrottle(container.redis, container.config.AUTH_FAILURES_PER_MINUTE),
  );
  const getCall = new GetCall(container.store, container.repository, container.storage);
  const tickets = new StreamTickets(
    container.config.WS_TICKET_SECRET,
    container.config.WS_TICKET_TTL_SECONDS,
  );
  const initiateCall = new InitiateCall(
    container.store,
    container.scheduler,
    container.timing,
    container.ids,
    container.outcomes,
    container.clock,
    (error, callId) => container.logger.error({ error, callId }, 'scheduling failed, reconciler will retry'),
  );

  const server = createServer(
    createApp({
      authenticator,
      initiateCall,
      getCall,
      tickets,
      limiter: new RedisRequestLimiter(container.redis, container.config.API_REQUESTS_PER_MINUTE),
      metrics: container.metrics,
      publicBaseUrl: container.config.PUBLIC_BASE_URL,
      logger: container.logger,
      trustProxyHops: container.config.TRUST_PROXY_HOPS,
    }),
  );
  const gateway = new CallStreamGateway(
    events,
    container.store,
    getCall,
    authenticator,
    tickets,
    container.logger,
    container.config.WS_MAX_CONNECTIONS,
  );
  gateway.attach(server);
  // Bounds slow-request attacks.
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  server.listen(container.config.PORT, () =>
    container.logger.info({ port: container.config.PORT }, 'api listening'),
  );

  const drain = startManagement(container);

  onShutdown(container.logger, async () => {
    drain();
    // Lets the load balancer stop routing here before connections close.
    await setTimeout(container.config.SHUTDOWN_DRAIN_MS);
    gateway.close();
    await new Promise((resolve) => server.close(resolve));
    await subscriber.quit();
    await closeContainer(container);
  });
}

main().catch((error: unknown) => {
  process.stderr.write(`${String(error)}\n`);
  process.exit(1);
});
