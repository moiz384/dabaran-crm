import { AlertCircle, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { DEMO_MODE } from '@/lib/config';
import styles from '@/styles/CRM.module.css';

/** Banners at the top of the content area: demo notice, last error, last success message. */
export function StatusBanners({
  error,
  message,
  onDismissError,
  onDismissMessage,
  onResetDemo,
}: {
  error: string;
  message: string;
  onDismissError: () => void;
  onDismissMessage: () => void;
  onResetDemo: () => void;
}) {
  return (
    <>
      {DEMO_MODE && (
        <div className={styles.demoBanner}>
          <span>
            <AlertCircle size={15} /> Demo workspace — illustrative data kept in the API
            server&apos;s memory until it restarts. No real payments or emails are connected.
          </span>
          <button onClick={onResetDemo}>
            <RefreshCw size={13} /> Reset demo
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className={styles.errorBanner}>
          <AlertCircle size={17} />
          {error}
          <button onClick={onDismissError}>
            <X size={15} />
          </button>
        </div>
      )}
      {message && (
        <div className={styles.successBanner}>
          <CheckCircle2 size={17} />
          {message}
          <button onClick={onDismissMessage}>
            <X size={15} />
          </button>
        </div>
      )}
    </>
  );
}
