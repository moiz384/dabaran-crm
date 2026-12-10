import type { Response } from 'express';
import { HttpError } from './errors';

/**
 * For requests that can take a while (e.g. Claude analysing an email): answers straight away
 * and sends a space every few seconds until the result is ready, so no proxy in between gives
 * up waiting. Leading spaces are valid JSON. Because the status is already sent (200), a
 * failure comes back as `{ error, status }` in the body; the frontend checks for it.
 */
export async function sendSlowJson(res: Response, work: () => Promise<unknown>) {
  res.status(200);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.flushHeaders();
  res.write(' ');
  const keepAlive = setInterval(() => res.write(' '), 5_000);
  try {
    const body = await work();
    res.end(JSON.stringify(body));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : e instanceof Error ? 400 : 500;
    const error = e instanceof Error && status !== 500 ? e.message : 'Unexpected server error';
    if (status === 500) console.error(e);
    res.end(JSON.stringify({ error, status }));
  } finally {
    clearInterval(keepAlive);
  }
}
