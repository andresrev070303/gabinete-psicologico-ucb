import { useEffect } from 'react';

type Refresh = (options?: { silent?: boolean }) => Promise<void>;

export function useAutoRefresh(
  refresh: Refresh,
  enabled = true,
  intervalMs = 30_000,
) {
  useEffect(() => {
    if (!enabled) return;
    const update = () => {
      if (
        document.visibilityState !== 'hidden' &&
        !document.querySelector('dialog[open]')
      )
        void refresh({ silent: true });
    };
    const interval = window.setInterval(update, intervalMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') update();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, intervalMs, refresh]);
}
