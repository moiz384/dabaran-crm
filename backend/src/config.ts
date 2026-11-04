import { isEnabled } from '@dabaran/shared';

/** Server settings, read once from environment variables (see backend/.env.example). */
export interface AppConfig {
  port: number;
  /** In-memory demo data instead of Supabase. */
  demoMode: boolean;
  supabaseUrl: string;
  supabasePublishableKey: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number(env.PORT) || 4000,
    demoMode: isEnabled(env.DEMO_MODE),
    supabaseUrl: env.SUPABASE_URL || '',
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY || '',
  };
}
