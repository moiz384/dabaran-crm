/**
 * Display formatting helpers shared by every screen.
 * Pure functions only — no React, no CRM state.
 */

/** "2026-11-04" or ISO timestamp → "04 Nov 2026". Missing dates read as "Not started". */
export function formatDate(iso: string | null): string {
  if (!iso) return 'Not started';
  // Pin to midday so the date never shifts across time zones.
  return new Date(iso.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/** 1234.5 → "$1,234.50". Missing amounts read as "Not provided". */
export function formatCurrency(amount: number | null): string {
  if (amount == null) return 'Not provided';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(amount);
}

/** "Alex Smith" → "AS" (max two letters). */
export function initials(name: string): string {
  return name
    .split(' ')
    .map(word => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** 4 → "04" — used by the dashboard stat tiles. */
export function padTwo(value: number): string {
  return value.toString().padStart(2, '0');
}
