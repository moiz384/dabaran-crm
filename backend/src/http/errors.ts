import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ErrorResponse } from '@dabaran/shared';

/** Throw this from a route to send a specific HTTP status. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const notFound: RequestHandler = (req, res) => {
  const body: ErrorResponse = { error: `No route for ${req.method} ${req.path}` };
  res.status(404).json(body);
};

/**
 * Turns thrown errors into `{ error }` JSON.
 * - HttpError        → its own status
 * - Error            → 400: business-rule and database-policy rejections ("Invalid budget", RLS…)
 * - anything else    → 500
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let status = 500;
  let message = 'Unexpected server error';

  if (err instanceof HttpError) {
    status = err.status;
    message = err.message;
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    message = 'Request body must be valid JSON';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large';
  } else if (err instanceof Error) {
    status = 400;
    message = err.message;
  }

  if (status === 500) console.error(err); // only truly unexpected failures
  const body: ErrorResponse = { error: message };
  res.status(status).json(body);
};
