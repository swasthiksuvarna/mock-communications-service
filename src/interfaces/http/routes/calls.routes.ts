import { createHash } from 'node:crypto';
import express, { Router } from 'express';
import type { GetCall } from '../../../application/use-cases/get-call';
import type { InitiateCall } from '../../../application/use-cases/initiate-call';
import type { ApiClient } from '../../../domain/access/api-client';
import type { StreamTickets } from '../../ws/ticket';
import { methodNotAllowed, requireJson } from '../middleware/errors';
import { presentCall } from '../presenters';
import { callParamsSchema, createCallHeadersSchema, createCallSchema } from '../schemas';

export interface CallRouteDependencies {
  initiateCall: InitiateCall;
  getCall: GetCall;
  tickets: StreamTickets;
  publicBaseUrl: string;
}

export function callRoutes({ initiateCall, getCall, tickets, publicBaseUrl }: CallRouteDependencies): Router {
  const router = Router();
  const wsBaseUrl = publicBaseUrl.replace(/^http/, 'ws').replace(/\/$/, '');

  router
    .route('/')
    .post(requireJson, express.json({ limit: '16kb' }), async (req, res) => {
      const body = createCallSchema.parse(req.body);
      const key = createCallHeadersSchema.parse(req.headers)['idempotency-key'];
      const { callId, replayed } = await initiateCall.execute({
        client: res.locals.client as ApiClient,
        ...body,
        idempotency: key
          ? { key, fingerprint: createHash('sha256').update(JSON.stringify(body)).digest('hex') }
          : undefined,
      });
      res
        .status(replayed ? 200 : 201)
        .location(`/calls/${callId}`)
        .json({
          call_id: callId,
          websocket_url: `${wsBaseUrl}/calls/${callId}/events?ticket=${tickets.issue(callId)}`,
        });
    })
    .all(methodNotAllowed('POST'));

  router
    .route('/:id')
    .get(async (req, res) => {
      const { id } = callParamsSchema.parse(req.params);
      res.json(presentCall(await getCall.execute(id, (res.locals.client as ApiClient).id)));
    })
    .all(methodNotAllowed('GET, HEAD'));

  return router;
}
