/**
 * Frontend settings from environment variables (see frontend/.env.example).
 * Must match the backend: NEXT_PUBLIC_DEMO_MODE here ↔ DEMO_MODE in backend/.env.
 */
export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === 'true';
