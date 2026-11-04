import styles from '@/styles/CRM.module.css';

/** Full-screen placeholder while the workspace loads, or when the API can't be reached. */
export function LoadingScreen({ loading, error }: { loading: boolean; error: string }) {
  return (
    <div className={styles.loading}>
      <div className={styles.brandLarge}>
        <span>D</span> dabaran
      </div>
      <p>{loading ? 'Loading workspace…' : 'Could not load the workspace.'}</p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
