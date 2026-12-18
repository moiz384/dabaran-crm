import { Router } from 'express';
import type { ClientUpdate, CreateClientResponse } from '@dabaran/shared';
import { repo } from '../http/auth';
import { asBody, definedOnly, optionalString, patchString, requiredString } from '../http/body';

export const clientRoutes = Router();

/** POST /api/clients — add a client company. */
clientRoutes.post('/clients', async (req, res) => {
  const body = asBody(req.body);
  const response: CreateClientResponse = {
    client: await repo(res).createClient({
      legalName: requiredString(body, 'legalName'),
      brandName: optionalString(body, 'brandName') ?? '',
      summary: optionalString(body, 'summary') ?? '',
    }),
  };
  res.status(201).json(response);
});

/** PATCH /api/clients/:clientId — Admins, Senior PMs and whoever added it. Send only what changes. */
clientRoutes.patch('/clients/:clientId', async (req, res) => {
  const body = asBody(req.body);
  const changes: ClientUpdate = definedOnly({
    legalName: patchString(body, 'legalName'),
    brandName: patchString(body, 'brandName'),
    summary: patchString(body, 'summary'),
  });
  const response: CreateClientResponse = {
    client: await repo(res).updateClient(req.params.clientId, changes),
  };
  res.json(response);
});
