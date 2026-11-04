import { Router } from 'express';
import type { ErrorResponse } from '@dabaran/shared';

/**
 * POST /api/payment-portal/webhook
 *
 * Intentionally disabled: the payment.dabaran.com webhook contract and signing scheme have not
 * been verified. Do not accept untrusted paid events as a project or payment record.
 *
 * When enabling: verify the signature with PAYMENT_PORTAL_WEBHOOK_SECRET, then record the event
 * with ingestVerifiedPaidEvent() rules (@dabaran/shared) using server-only Supabase credentials.
 * This route is mounted BEFORE user authentication because the portal is not a signed-in user.
 */
export const paymentPortalRoutes = Router();

paymentPortalRoutes.post('/payment-portal/webhook', (_req, res) => {
  const body: ErrorResponse = {
    error:
      'Payment portal integration not configured. Verify the real API contract and signature format first.',
  };
  res.status(501).json(body);
});
