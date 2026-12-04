/** The keyless Google sign-in chain, against a fake Google. Run with: npm test -w @dabaran/backend */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGoogleAuth, GOOGLE_SCOPES, GoogleAuthError } from '../src/google/auth';

const CONFIG = {
  serviceAccountEmail: 'crm-google-sync@dabaran-crm.iam.gserviceaccount.com',
  projectNumber: '872610263198',
  workloadIdentityPoolId: 'vercel',
  workloadIdentityProviderId: 'vercel',
};

type Call = { url: string; init: RequestInit };

function fakeGoogle(overrides: Partial<Record<'sts' | 'sign' | 'token', Response>> = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.startsWith('https://sts.'))
      return overrides.sts ?? json({ access_token: 'federated', expires_in: 3600 });
    if (url.includes(':signJwt'))
      return overrides.sign ?? json({ keyId: 'k', signedJwt: 'signed.jwt' });
    return overrides.token ?? json({ access_token: 'delegated', expires_in: 3600 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

test('Vercel identity → federated token → signed JWT for the user → access token, then cached', async () => {
  const google = fakeGoogle();
  const auth = createGoogleAuth(CONFIG, google.fetchImpl);
  const token = await auth.accessToken('vercel-oidc', 'nadia@dabaran.com', [GOOGLE_SCOPES.gmail]);
  assert.equal(token, 'delegated');
  assert.equal(google.calls.length, 3);

  const sts = JSON.parse(String(google.calls[0].init.body));
  assert.equal(sts.subjectToken, 'vercel-oidc');
  assert.equal(
    sts.audience,
    '//iam.googleapis.com/projects/872610263198/locations/global/workloadIdentityPools/vercel/providers/vercel',
  );

  const sign = google.calls[1];
  assert.match(
    sign.url,
    /serviceAccounts\/crm-google-sync%40dabaran-crm\.iam\.gserviceaccount\.com:signJwt$/,
  );
  assert.equal((sign.init.headers as Record<string, string>).Authorization, 'Bearer federated');
  const claims = JSON.parse(JSON.parse(String(sign.init.body)).payload);
  assert.equal(claims.iss, CONFIG.serviceAccountEmail);
  assert.equal(claims.sub, 'nadia@dabaran.com');
  assert.equal(claims.scope, GOOGLE_SCOPES.gmail);
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');

  const exchange = new URLSearchParams(String(google.calls[2].init.body));
  assert.equal(exchange.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.equal(exchange.get('assertion'), 'signed.jwt');

  // Same user and scopes: cached. Another user: reuses the federated token.
  await auth.accessToken('vercel-oidc', 'nadia@dabaran.com', [GOOGLE_SCOPES.gmail]);
  assert.equal(google.calls.length, 3);
  await auth.accessToken('vercel-oidc', 'ayra@dabaran.com', [GOOGLE_SCOPES.gmail]);
  assert.equal(google.calls.length, 5);
});

test('explains which step failed', async () => {
  const auth = createGoogleAuth(CONFIG, fakeGoogle().fetchImpl);
  await assert.rejects(
    auth.accessToken(undefined, 'a@dabaran.com', [GOOGLE_SCOPES.gmail]),
    (e: unknown) => e instanceof GoogleAuthError && e.step === 'vercel',
  );

  const refused = fakeGoogle({
    token: new Response(
      JSON.stringify({
        error: 'unauthorized_client',
        error_description: 'Client is unauthorized to retrieve access tokens using this method',
      }),
      { status: 401 },
    ),
  });
  await assert.rejects(
    createGoogleAuth(CONFIG, refused.fetchImpl).accessToken('t', 'a@dabaran.com', [
      GOOGLE_SCOPES.gmail,
    ]),
    /Google refused access for a@dabaran\.com: Client is unauthorized/,
  );

  const noTrust = fakeGoogle({
    sts: new Response(
      JSON.stringify({
        error: 'invalid_grant',
        error_description: 'The audience in ID Token does not match',
      }),
      { status: 400 },
    ),
  });
  await assert.rejects(
    createGoogleAuth(CONFIG, noTrust.fetchImpl).accessToken('t', 'a@dabaran.com', [
      GOOGLE_SCOPES.gmail,
    ]),
    /Google refused Vercel's identity: The audience/,
  );
});
