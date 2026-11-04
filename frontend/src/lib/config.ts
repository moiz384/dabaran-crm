/**
 * Frontend settings from environment variables (see frontend/.env.example).
 * Must match the backend: NEXT_PUBLIC_DEMO_MODE here ↔ DEMO_MODE in backend/.env.
 */
import { isEnabled } from '@dabaran/shared';

export const DEMO_MODE = isEnabled(process.env.NEXT_PUBLIC_DEMO_MODE);
