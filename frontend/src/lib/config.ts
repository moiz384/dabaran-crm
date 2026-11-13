/**
 * Frontend settings from environment variables (see frontend/.env.example).
 * Must match the backend: NEXT_PUBLIC_DEMO_MODE here ↔ DEMO_MODE in backend/.env.
 */
import { isEnabled } from '@dabaran/shared';

export const DEMO_MODE = isEnabled(process.env.NEXT_PUBLIC_DEMO_MODE);

/**
 * Supabase identifier of the Zoho OIDC provider, e.g. "custom:zoho" (a bare "zoho" also works).
 * null = Zoho sign-in is not set up.
 */
export const ZOHO_PROVIDER_ID = customProviderId(process.env.NEXT_PUBLIC_ZOHO_PROVIDER_ID);

function customProviderId(value: string | undefined): `custom:${string}` | null {
  const id = (value ?? '').trim().replace(/^["']|["']$/g, '');
  if (!id) return null;
  return id.startsWith('custom:') ? (id as `custom:${string}`) : `custom:${id}`;
}
