/**
 * Keyless access to Google Workspace for the CRM's service account (crm-google-sync).
 *
 * No key file exists. Instead, on each call:
 *   1. Vercel gives the function a short-lived OIDC token proving "the dabaran-crm backend,
 *      production" (request header x-vercel-oidc-token).
 *   2. Google's Security Token Service swaps it for a federated token. The workload identity
 *      pool only accepts tokens from that exact Vercel project and environment.
 *   3. The federated token asks IAM to sign a JWT as the service account, naming the
 *      Workspace user to act as. That's domain-wide delegation.
 *   4. Google's OAuth endpoint swaps the signed JWT for an access token limited to the
 *      requested scopes (and to what the Admin console's delegation allows).
 * Tokens are cached in memory until shortly before they expire.
 */

export interface GoogleConnectionConfig {
  /** crm-google-sync@dabaran-crm.iam.gserviceaccount.com */
  serviceAccountEmail: string;
  /** Google Cloud project number (digits), e.g. 872610263198. */
  projectNumber: string;
  workloadIdentityPoolId: string;
  workloadIdentityProviderId: string;
}

/** Everything the CRM asks Google for. Must match the domain-wide delegation in Admin. */
export const GOOGLE_SCOPES = {
  directoryUsers: 'https://www.googleapis.com/auth/admin.directory.user.readonly',
  directoryGroups: 'https://www.googleapis.com/auth/admin.directory.group.readonly',
  gmail: 'https://www.googleapis.com/auth/gmail.modify',
  /** Task files in the "Dabaran CRM" shared drive (used as the dabaran.com admin only). */
  drive: 'https://www.googleapis.com/auth/drive',
} as const;

/** Whether the server has the settings needed to reach Google. */
export const isGoogleConfigured = (c: Partial<GoogleConnectionConfig>) =>
  Boolean(
    c.serviceAccountEmail &&
    c.projectNumber &&
    c.workloadIdentityPoolId &&
    c.workloadIdentityProviderId,
  );

export class GoogleAuthError extends Error {
  constructor(
    readonly step: 'vercel' | 'sts' | 'sign' | 'token',
    message: string,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

/** Reads Google's `{ error: { message } }` or `{ error_description }` bodies. */
async function failure(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const body = JSON.parse(text) as {
      error?: string | { message?: string };
      error_description?: string;
    };
    if (typeof body.error === 'object' && body.error?.message) return body.error.message;
    if (body.error_description) return body.error_description;
    if (typeof body.error === 'string') return body.error;
  } catch {
    // not JSON
  }
  return `HTTP ${res.status}${text ? `: ${text.slice(0, 200)}` : ''}`;
}

interface Cached {
  token: string;
  expiresAt: number;
}

/** Refresh a minute early so a token never expires mid-request. */
const EARLY_MS = 60_000;

export function createGoogleAuth(config: GoogleConnectionConfig, fetchImpl: Fetch = fetch) {
  let federated: Cached | null = null;
  const delegated = new Map<string, Cached>();
  const fresh = (c: Cached | null | undefined): c is Cached =>
    Boolean(c && c.expiresAt - EARLY_MS > Date.now());

  async function federatedToken(vercelOidcToken: string): Promise<string> {
    if (fresh(federated)) return federated.token;
    const res = await fetchImpl('https://sts.googleapis.com/v1/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
        audience:
          `//iam.googleapis.com/projects/${config.projectNumber}/locations/global/` +
          `workloadIdentityPools/${config.workloadIdentityPoolId}/providers/${config.workloadIdentityProviderId}`,
        scope: 'https://www.googleapis.com/auth/cloud-platform',
        requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
        subjectToken: vercelOidcToken,
        subjectTokenType: 'urn:ietf:params:oauth:token-type:jwt',
      }),
    });
    if (!res.ok)
      throw new GoogleAuthError('sts', `Google refused Vercel's identity: ${await failure(res)}`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    federated = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return federated.token;
  }

  /**
   * An access token that acts as `user` (a Workspace address) with `scopes`.
   * @param vercelOidcToken from the request's x-vercel-oidc-token header
   */
  async function accessToken(
    vercelOidcToken: string | undefined,
    user: string,
    scopes: string[],
  ): Promise<string> {
    const key = `${user.toLowerCase()} ${[...scopes].sort().join(' ')}`;
    const cached = delegated.get(key);
    if (fresh(cached)) return cached.token;
    if (!vercelOidcToken) {
      throw new GoogleAuthError(
        'vercel',
        'No Vercel identity token on this request. Google access only works on the deployed backend.',
      );
    }

    const now = Math.floor(Date.now() / 1000);
    const sign = await fetchImpl(
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(config.serviceAccountEmail)}:signJwt`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await federatedToken(vercelOidcToken)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payload: JSON.stringify({
            iss: config.serviceAccountEmail,
            sub: user,
            scope: scopes.join(' '),
            aud: 'https://oauth2.googleapis.com/token',
            iat: now,
            exp: now + 3600,
          }),
        }),
      },
    );
    if (!sign.ok) {
      throw new GoogleAuthError(
        'sign',
        `Google wouldn't sign as the service account: ${await failure(sign)}`,
      );
    }
    const { signedJwt } = (await sign.json()) as { signedJwt: string };

    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signedJwt,
      }),
    });
    if (!res.ok) {
      // Usually: the scopes aren't authorised in Admin → Domain-wide delegation, or the user
      // isn't in the Workspace.
      throw new GoogleAuthError(
        'token',
        `Google refused access for ${user}: ${await failure(res)}`,
      );
    }
    const body = (await res.json()) as { access_token: string; expires_in: number };
    delegated.set(key, {
      token: body.access_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    });
    return body.access_token;
  }

  return { accessToken };
}

export type GoogleAuth = ReturnType<typeof createGoogleAuth>;
