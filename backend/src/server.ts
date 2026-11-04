/** Entry point: load backend/.env, build the app and listen. */
import { createApp } from './app';
import { loadConfig } from './config';

try {
  process.loadEnvFile(); // reads ./.env when present (Node 21.7+)
} catch {
  // No .env file — rely on real environment variables.
}

const config = loadConfig();
createApp(config).listen(config.port, () => {
  console.log(
    `Dabaran API listening on http://localhost:${config.port} (${config.demoMode ? 'DEMO' : 'LIVE'} mode)`,
  );
});
