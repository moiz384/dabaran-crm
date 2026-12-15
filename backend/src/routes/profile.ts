import express, { Router } from 'express';
import {
  AVATAR_CONTENT_TYPES,
  AVATAR_MAX_BYTES,
  type AvatarContentType,
  type AvatarResponse,
  type EmailAlertsRequest,
} from '@dabaran/shared';
import { repo } from '../http/auth';
import { asBody, optionalBoolean } from '../http/body';
import { HttpError } from '../http/errors';

/** The signed-in member's own profile. */
export const profileRoutes = Router();

/**
 * PUT /api/me/avatar — upload a profile photo.
 * Body is the raw image (not JSON); Content-Type says which format.
 */
profileRoutes.put(
  '/me/avatar',
  express.raw({ type: [...AVATAR_CONTENT_TYPES], limit: AVATAR_MAX_BYTES }),
  async (req, res) => {
    const contentType = req.header('content-type')?.split(';')[0].trim().toLowerCase();
    if (!isAvatarType(contentType) || !Buffer.isBuffer(req.body)) {
      throw new HttpError(415, `Upload a ${AVATAR_CONTENT_TYPES.join(', ')} image`);
    }
    if (req.body.length === 0) throw new HttpError(400, 'The image is empty');
    // Don't trust the header alone: the bytes must really be that kind of image.
    if (!looksLike(contentType, req.body)) {
      throw new HttpError(400, 'The file is not a valid image');
    }

    const body: AvatarResponse = { avatarUrl: await repo(res).setAvatar(req.body, contentType) };
    res.json(body);
  },
);

/** DELETE /api/me/avatar — remove the profile photo (initials are shown instead). */
profileRoutes.delete('/me/avatar', async (_req, res) => {
  await repo(res).removeAvatar();
  const body: AvatarResponse = { avatarUrl: null };
  res.json(body);
});

/** PUT /api/me/email-alerts — { emailAlerts: true | false }. */
profileRoutes.put('/me/email-alerts', async (req, res) => {
  const on = optionalBoolean(asBody(req.body), 'emailAlerts');
  if (on === undefined) throw new HttpError(400, '"emailAlerts" must be true or false');
  await repo(res).setEmailAlerts(on);
  const body: EmailAlertsRequest = { emailAlerts: on };
  res.json(body);
});

function isAvatarType(value: string | undefined): value is AvatarContentType {
  return AVATAR_CONTENT_TYPES.includes(value as AvatarContentType);
}

/** Checks the file signature ("magic bytes") matches the declared image type. */
function looksLike(type: AvatarContentType, bytes: Buffer): boolean {
  switch (type) {
    case 'image/jpeg':
      return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'image/png':
      return bytes
        .subarray(0, 8)
        .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp':
      return (
        bytes.length > 12 &&
        bytes.toString('ascii', 0, 4) === 'RIFF' &&
        bytes.toString('ascii', 8, 12) === 'WEBP'
      );
  }
}
