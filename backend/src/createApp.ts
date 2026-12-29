/**
 * Builds the Express application. Kept separate from server.ts so tests can create an app
 * without opening a fixed port.
 *
 * Request flow:
 *   JSON body → public routes (health, payment webhook, scheduled jobs) → authenticate →
 *   CRM routes → errors
 */
import express from 'express';
import type { HealthResponse, OkResponse } from '@dabaran/shared';
import type { AppConfig } from './config';
import { createGoogleAuth, isGoogleConfigured } from './google/auth';
import { authenticate } from './http/auth';
import { errorHandler, notFound } from './http/errors';
import { createDemoStore } from './repositories/DemoRepository';
import { adminRoutes } from './routes/admin';
import { clientRoutes } from './routes/clients';
import { cronRoutes } from './routes/cron';
import { googleRoutes } from './routes/google';
import { inboxRoutes } from './routes/inbox';
import { mailRoutes } from './routes/mail';
import { paymentPortalRoutes } from './routes/paymentPortal';
import { memberRoutes } from './routes/members';
import { profileRoutes } from './routes/profile';
import { projectRoutes } from './routes/projects';
import { sessionRoutes } from './routes/session';
import { taskFileRoutes } from './routes/taskFiles';
import { taskRoutes } from './routes/tasks';
import { workspaceRoutes } from './routes/workspace';

export function createApp(config: AppConfig) {
  const app = express();
  app.disable('x-powered-by');
  // Emails with attachments are bigger (Vercel accepts up to 4.5 MB per request).
  app.use('/api/inbox', express.json({ limit: '4500kb' }));
  app.use(express.json({ limit: '100kb' }));

  const demoStore = config.demoMode ? createDemoStore() : null;

  // ── Public routes (no signed-in user) ──
  app.get('/api/health', (_req, res) => {
    const body: HealthResponse = { ok: true, mode: config.demoMode ? 'demo' : 'live' };
    res.json(body);
  });
  app.use('/api', paymentPortalRoutes);
  // One Google connection per server, so access tokens are reused until they expire.
  const google = isGoogleConfigured(config.google) ? createGoogleAuth(config.google) : null;
  app.use('/api', cronRoutes(config, google));

  // ── Everything below requires a signed-in member ──
  app.use('/api', authenticate(config, demoStore));
  app.use(
    '/api',
    workspaceRoutes,
    projectRoutes,
    taskRoutes,
    taskFileRoutes(config, google),
    clientRoutes,
    memberRoutes,
    profileRoutes,
    adminRoutes,
    inboxRoutes(config, google),
    mailRoutes(config, google),
    googleRoutes(config, google),
    sessionRoutes(config),
  );

  if (demoStore) {
    app.post('/api/demo/reset', (_req, res) => {
      demoStore.reset();
      const body: OkResponse = { ok: true };
      res.json(body);
    });
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
