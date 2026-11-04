import { Router } from 'express';
import type { CreateClientResponse } from '@dabaran/shared';
import { repo } from '../http/auth';
import { asBody, optionalString, requiredString } from '../http/body';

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
