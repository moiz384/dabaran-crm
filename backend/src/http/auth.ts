/**
 * Works out WHO is calling, and gives the request a repository bound to that member.
 *
 * Demo mode: the `X-Demo-User` header names a seeded member (defaults to a Senior PM).
 * Live mode: `Authorization: Bearer <Supabase access token>` is verified with Supabase Auth.
 */
import type { RequestHandler, Response } from 'express';
import { createClient } from '@supabase/supabase-js';
import { COMPANY_DOMAINS_TEXT, DEMO_USER_HEADER, isCompanyEmail } from '@dabaran/shared';
import type { AppConfig } from '../config';
import type { CRMRepository } from '../repositories/CRMRepository';
import { DEFAULT_DEMO_USER, DemoRepository, type DemoStore } from '../repositories/DemoRepository';
import { SupabaseRepository } from '../repositories/SupabaseRepository';
import { HttpError } from './errors';

/** The signed-in member's repository, set by `authenticate`. */
export function repo(res: Response): CRMRepository {
  const repository = res.locals.repo as CRMRepository | undefined;
  if (!repository) throw new HttpError(500, 'Request was not authenticated');
  return repository;
}

/** The signed-in member's id, set by `authenticate`. */
export function userId(res: Response): string {
  const id = res.locals.userId as string | undefined;
  if (!id) throw new HttpError(500, 'Request was not authenticated');
  return id;
}

export function authenticate(config: AppConfig, demoStore: DemoStore | null): RequestHandler {
  if (config.demoMode && demoStore) {
    return (req, res, next) => {
      const memberId = req.header(DEMO_USER_HEADER) || DEFAULT_DEMO_USER;
      if (!demoStore.state.members.some(m => m.id === memberId)) {
        throw new HttpError(401, `Unknown demo user "${memberId}"`);
      }
      res.locals.repo = new DemoRepository(demoStore, memberId);
      res.locals.userId = memberId;
      res.locals.userEmail = demoStore.state.members.find(m => m.id === memberId)?.email;
      next();
    };
  }

  return async (req, res, next) => {
    if (!config.supabaseUrl || !config.supabasePublishableKey) {
      throw new HttpError(503, 'Supabase is not configured on the API server');
    }
    const token = req.header('authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) throw new HttpError(401, 'Sign in is required');

    // A client that acts as this user, so database Row Level Security applies.
    const db = createClient(config.supabaseUrl, config.supabasePublishableKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) throw new HttpError(401, 'Session expired — please sign in again');
    // The database refuses these too (0004_google_workspace_staff.sql); this gives a clear message.
    if (!isCompanyEmail(data.user.email)) {
      throw new HttpError(
        403,
        `Only company Google Workspace accounts (${COMPANY_DOMAINS_TEXT}) can use the CRM`,
      );
    }

    res.locals.repo = new SupabaseRepository(db, data.user.id);
    res.locals.userId = data.user.id;
    res.locals.userEmail = data.user.email;
    next();
  };
}
