/**
 * Small helpers to read and type-check JSON request bodies.
 * They only check *shape*; business rules (dates, budgets, roles) live in @dabaran/shared.
 */
import { HttpError } from './errors';

type Body = Record<string, unknown>;

export function asBody(value: unknown): Body {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Request body must be a JSON object');
  }
  return value as Body;
}

export function requiredString(body: Body, key: string): string {
  const value = body[key];
  if (typeof value !== 'string') throw new HttpError(400, `"${key}" must be a string`);
  return value;
}

export function optionalString(body: Body, key: string): string | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new HttpError(400, `"${key}" must be a string`);
  return value;
}

export function optionalNumber(body: Body, key: string): number | null {
  const value = body[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number') throw new HttpError(400, `"${key}" must be a number`);
  return value;
}

/** For PATCH bodies: undefined when the key is missing; a string otherwise (null not allowed). */
export function patchString(body: Body, key: string): string | undefined {
  if (!(key in body)) return undefined;
  const value = body[key];
  if (typeof value !== 'string') throw new HttpError(400, `"${key}" must be a string`);
  return value;
}

/** For PATCH bodies: undefined when missing, null to clear, otherwise a string. */
export function patchNullableString(body: Body, key: string): string | null | undefined {
  if (!(key in body)) return undefined;
  const value = body[key];
  if (value === null) return null;
  if (typeof value !== 'string') throw new HttpError(400, `"${key}" must be a string or null`);
  return value;
}

/** For PATCH bodies: undefined when missing, null to clear, otherwise a number. */
export function patchNullableNumber(body: Body, key: string): number | null | undefined {
  if (!(key in body)) return undefined;
  const value = body[key];
  if (value === null) return null;
  if (typeof value !== 'number') throw new HttpError(400, `"${key}" must be a number or null`);
  return value;
}

/** Drops keys whose value is undefined (left out of a PATCH). */
export function definedOnly<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** Accepts only one of the listed values. */
export function optionalEnum<T extends string>(
  body: Body,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = optionalString(body, key);
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) {
    throw new HttpError(400, `"${key}" must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

export function optionalBoolean(body: Body, key: string): boolean | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'boolean') throw new HttpError(400, `"${key}" must be true or false`);
  return value;
}

/** A list of strings; missing means an empty list. */
export function stringList(body: Body, key: string): string[] {
  const value = body[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some(v => typeof v !== 'string')) {
    throw new HttpError(400, `"${key}" must be a list of strings`);
  }
  return value as string[];
}

/** Files attached in the CRM editor: [{ filename, mimeType, data (base64) }]. */
export function attachmentList(
  body: Body,
  key = 'attachments',
): { filename: string; mimeType: string; data: string }[] {
  const value = body[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, `"${key}" must be a list`);
  return value.map(item => {
    const a = asBody(item);
    return {
      filename: requiredString(a, 'filename'),
      mimeType: optionalString(a, 'mimeType') || 'application/octet-stream',
      data: requiredString(a, 'data'),
    };
  });
}
