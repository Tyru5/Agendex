import { useEffect, useState } from 'react';
import { api, hasToken } from '../lib/api.ts';

const POLL_MS = 3_000;
/** After a failed request (server restarting, no local server, or one without the route). */
const RETRY_MS = 30_000;
/** After the server says it cannot tell, which may be several probe timeouts in a row. */
const UNSUPPORTED_RETRY_MS = 5 * 60_000;

/**
 * Whether the local machine is playing music, polled from the local API while
 * `enabled` and the tab is visible. Backs off to one request every 5 minutes
 * while the API says this platform cannot tell, and every 30 seconds while
 * requests fail, so a recovered probe or restarted server brings it back. It
 * also asks once each time the tab becomes visible again.
 */
export function useNowPlaying(enabled: boolean): boolean {
  const [playing, setPlaying] = useState(false);
  const active = enabled && hasToken();

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: number | undefined;
    let pending = false;

    const poll = () => {
      window.clearTimeout(timer);
      if (stopped || pending) return;
      // A hidden tab stops polling, so drop the last answer rather than show it stale on return.
      if (document.visibilityState === 'hidden') {
        setPlaying(false);
        return;
      }
      pending = true;
      api
        .getNowPlaying()
        .finally(() => {
          pending = false;
        })
        .then((status) => {
          if (stopped) return;
          setPlaying(status.playing);
          timer = window.setTimeout(poll, status.supported ? POLL_MS : UNSUPPORTED_RETRY_MS);
        })
        .catch(() => {
          if (stopped) return;
          setPlaying(false);
          timer = window.setTimeout(poll, RETRY_MS);
        });
    };

    poll();
    document.addEventListener('visibilitychange', poll);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', poll);
      setPlaying(false);
    };
  }, [active]);

  return active && playing;
}
