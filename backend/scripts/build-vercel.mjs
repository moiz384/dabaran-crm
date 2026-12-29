/**
 * Builds the API for Vercel using the Build Output API (v3):
 *   .vercel/output/config.json                 → send every path to the "index" function
 *   .vercel/output/functions/index.func/       → one self-contained Node.js function
 *
 * Everything (Express, Supabase client, @dabaran/shared) is bundled into a single file, so the
 * deployment does not depend on node_modules or on Vercel compiling our TypeScript.
 * Vercel runs this via `buildCommand` in backend/vercel.json.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { build } from 'tsup';

const OUTPUT = '.vercel/output';
const FUNCTION_DIR = `${OUTPUT}/functions/index.func`;

await rm(OUTPUT, { recursive: true, force: true });
await mkdir(FUNCTION_DIR, { recursive: true });

await build({
  config: false,
  entry: { app: 'src/vercel.ts' },
  format: ['cjs'],
  platform: 'node',
  target: 'node22',
  outDir: FUNCTION_DIR,
  outExtension: () => ({ js: '.js' }),
  noExternal: [/.*/], // bundle every dependency
  splitting: false,
  sourcemap: false,
  clean: false,
  silent: true,
});

const write = (path, data) =>
  writeFile(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');

// The repo uses ES modules; this folder holds a CommonJS bundle.
await write(`${FUNCTION_DIR}/package.json`, { type: 'commonjs' });
await write(
  `${FUNCTION_DIR}/index.js`,
  "const app = require('./app.js');\nmodule.exports = app.default || app;\n",
);
await write(`${FUNCTION_DIR}/.vc-config.json`, {
  runtime: 'nodejs22.x',
  handler: 'index.js',
  launcherType: 'Nodejs',
  shouldAddHelpers: false, // Express parses bodies itself
  maxDuration: 300, // seconds (Vercel Pro); background syncs stop themselves at ~4 minutes
});
await write(`${OUTPUT}/config.json`, {
  version: 3,
  routes: [{ src: '/(.*)', dest: '/index' }],
  // Vercel Cron (UTC, Vercel Pro). Staff from Google every hour; Gmail every 5 minutes (each run
  // stops by ~4 minutes, so runs don't overlap).
  crons: [
    { path: '/api/cron/directory-sync', schedule: '0 * * * *' },
    { path: '/api/cron/mail-sync', schedule: '*/5 * * * *' },
    { path: '/api/cron/notification-emails', schedule: '*/5 * * * *' },
    // Due-date reminders: 04:00 UTC = 9:00 in Pakistan (no daylight saving there).
    { path: '/api/cron/due-reminders', schedule: '0 4 * * *' },
  ],
});

console.log(`Vercel output written to backend/${OUTPUT}`);
