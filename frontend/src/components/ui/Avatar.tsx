import { initials } from '@/lib/format';
import styles from '@/styles/CRM.module.css';

type AvatarSize = 'sm' | 'md' | 'lg';

const SIZE_CLASS: Record<AvatarSize, string> = {
  sm: styles.avatarSm,
  md: '',
  lg: styles.avatarLg,
};

/** Round badge showing a person's initials. */
export function Avatar({ name, size = 'md' }: { name: string; size?: AvatarSize }) {
  return (
    <span aria-hidden className={`${styles.avatar} ${SIZE_CLASS[size]}`}>
      {initials(name)}
    </span>
  );
}
