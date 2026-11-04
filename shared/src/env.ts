/**
 * Reads an on/off environment variable forgivingly, so values typed into hosting dashboards
 * like `True`, ` true `, `"true"`, `1` or `yes` all count as on. Anything else is off.
 */
export function isEnabled(value: string | undefined): boolean {
  if (!value) return false;
  const normalized = value
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim()
    .toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}
