/**
 * Vercel entry point: the Express app as a request handler.
 * No app.listen() — Vercel calls the handler once per request.
 * Settings come from the Vercel project's Environment Variables (DEMO_MODE, SUPABASE_URL, …).
 * Built by scripts/build-vercel.mjs.
 */
import { createApp } from './createApp';
import { loadConfig } from './config';

export default createApp(loadConfig());
