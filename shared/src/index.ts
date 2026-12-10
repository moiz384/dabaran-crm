/**
 * @dabaran/shared — code used by BOTH the frontend and the backend.
 *   domain.ts → data types and business rules (who may do what, how records change)
 *   mail.ts   → email: mailboxes, threads, messages and sending rules
 *   analysis.ts → AI analysis of client emails (suggestions for projects and tasks)
 *   api.ts    → HTTP contract: endpoints, request and response shapes
 *   env.ts    → forgiving parsing of on/off environment variables
 */
export * from './domain';
export * from './mail';
export * from './analysis';
export * from './api';
export * from './env';
