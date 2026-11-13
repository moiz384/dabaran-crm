'use client';
import { useState } from 'react';
import { initials } from '@/lib/format';
import styles from '@/styles/CRM.module.css';

type AvatarSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASS: Record<AvatarSize, string> = {
  sm: styles.avatarSm,
  md: '',
  lg: styles.avatarLg,
  xl: styles.avatarXl,
};

/**
 * Round profile badge: the member's photo when they have one, otherwise their initials.
 * Falls back to initials if the photo fails to load (deleted, offline, blocked).
 */
export function Avatar({
  name,
  src,
  size = 'md',
}: {
  name: string;
  src?: string | null;
  size?: AvatarSize;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showPhoto = Boolean(src) && src !== failedSrc;

  return (
    <span aria-hidden className={`${styles.avatar} ${SIZE_CLASS[size]}`}>
      {showPhoto ? (
        // Plain <img>: photos come from Supabase Storage, Google, or demo data URLs.
        <img
          src={src!}
          alt=""
          className={styles.avatarImg}
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src!)}
        />
      ) : (
        initials(name)
      )}
    </span>
  );
}
