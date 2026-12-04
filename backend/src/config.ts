import { isEnabled } from '@dabaran/shared';
import type { GoogleConnectionConfig } from './google/auth';

/** Server settings, read once from environment variables (see backend/.env.example). */
export interface AppConfig {
  port: number;
  /** In-memory demo data instead of Supabase. */
  demoMode: boolean;
  supabaseUrl: string;
  supabasePublishableKey: string;
  /** Keyless Google Workspace access (see src/google/auth.ts). None of these are secrets. */
  google: GoogleConnectionConfig;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: Number(env.PORT) || 4000,
    demoMode: isEnabled(env.DEMO_MODE),
    supabaseUrl: env.SUPABASE_URL || '',
    supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY || '',
    google: {
      serviceAccountEmail: env.GOOGLE_SERVICE_ACCOUNT_EMAIL || '',
      projectNumber: env.GCP_PROJECT_NUMBER || '',
      workloadIdentityPoolId: env.GCP_WORKLOAD_IDENTITY_POOL_ID || 'vercel',
      workloadIdentityProviderId: env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID || 'vercel',
    },
  };
}
