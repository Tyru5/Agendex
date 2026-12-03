import { ConvexReactClient } from 'convex/react';
import { getDesktopConvexCloudUrl } from './desktop.ts';

// Desktop derives the deployment URL from the Convex site URL captured at login,
// so no build-time env is required there.
const configuredUrl =
  getDesktopConvexCloudUrl() || (import.meta.env.VITE_CONVEX_URL as string | undefined);

/**
 * Stands in for the WebSocket when no Convex deployment is configured, as in a
 * local-only build served by the local API. It never connects, so the local app
 * makes no network calls to Convex and its queries simply stay unresolved.
 */
class OfflineWebSocket {
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send() {}
  close() {}
}

// The client needs a well-formed URL to be constructable; without a configured
// deployment it is never dialed.
export const convex = configuredUrl
  ? new ConvexReactClient(configuredUrl)
  : new ConvexReactClient('https://offline.convex.cloud', {
      webSocketConstructor: OfflineWebSocket as unknown as typeof WebSocket,
      logger: false,
      unsavedChangesWarning: false,
    });
