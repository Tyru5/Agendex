// Remote UI bundle updates for the packaged desktop app.
//
// The renderer is served by the Node backend utility process from a directory
// on disk, so shipping a UI change does not require a new Electron build:
// publish a signed bundle, and installed shells download it into userData and
// serve that instead. `resources/client` stays as the immutable offline floor.
//
// Deliberately mirrors createDesktopUpdater's dependency-injected shape so the
// scheduling and prompt logic is testable without Electron. One difference:
// this does *not* opt out of Windows portable builds. They cannot replace the
// app in place, but userData is still writable, so they can take UI updates.

import type { ScheduleFn } from './desktop-updater.ts';
import { fetchSignedManifest } from './ui-bundle/manifest.ts';
import { installBundle } from './ui-bundle/install.ts';
import type { UiBundleStore } from './ui-bundle/store.ts';
import type { FetchLike, UiManifest, UiUpdateState } from './ui-bundle/types.ts';
import { satisfiesMinShellVersion } from './ui-bundle/version.ts';

const DEFAULT_CHECK_INTERVAL_MS = 1 * 60 * 60 * 1000; // 1 hour
const DEFAULT_INITIAL_DELAY_MS = 15_000;
/**
 * How long a freshly activated bundle has to report that it rendered. Generous:
 * a slow cold start on a loaded machine must not look like a broken bundle.
 */
const DEFAULT_BOOT_SENTINEL_MS = 20_000;
/** Longest launch delay spent confirming a deferred bundle is still offered. */
const DEFAULT_BOOT_FEED_TIMEOUT_MS = 4_000;

export interface UiReloadPromptResult {
  reloadNow: boolean;
}

export interface UiUpdaterOptions {
  readonly store: UiBundleStore;
  /** Directory holding bundles, normally `userData/ui`. */
  readonly rootDir: string;
  readonly feedUrl: string;
  readonly publicKeyPem: string;
  readonly shellVersion: string;
  readonly fetchImpl: FetchLike;
  readonly isPackaged: boolean;
  /** False when explicitly disabled or no signing key is baked in. */
  readonly enabled: boolean;
  readonly promptToReload: (info: {
    revision: number;
    label: string;
  }) => Promise<UiReloadPromptResult>;
  /** Reloads the main window onto whatever the store now resolves to. */
  readonly applyReload: () => void;
  readonly onStateChange?: (state: UiUpdateState) => void;
  readonly log: (message: string, error?: unknown) => void;
  readonly checkIntervalMs?: number;
  readonly initialDelayMs?: number;
  readonly bootSentinelMs?: number;
  readonly bootFeedTimeoutMs?: number;
  readonly setIntervalFn?: ScheduleFn;
  readonly setTimeoutFn?: ScheduleFn;
  readonly now?: () => number;
}

export interface UiUpdater {
  /** Background checks. No-op when unsupported. */
  start: () => void;
  /** User-initiated check. */
  checkForUpdates: () => Promise<void>;
  /** Activate the staged bundle and reload the window. */
  applyStaged: () => void;
  getState: () => UiUpdateState;
  /**
   * Called at boot, before the server starts serving. A bundle still marked
   * pending means the previous run activated it and the renderer never came up
   * — the app was killed, or the bundle threw on load. Quarantine it.
   */
  reconcilePendingVerify: () => void;
  /**
   * Called at boot after `reconcilePendingVerify`; await it before the server
   * starts serving. Activates a bundle the user deferred with "Later", but only
   * once the signed feed confirms it is still the offered revision.
   */
  activateDeferredAtBoot: () => Promise<void>;
  /** The renderer mounted successfully on the active bundle. */
  notifyRendererReady: () => void;
  /** The window failed to load; treat the active bundle as broken. */
  notifyLoadFailure: () => void;
  readonly isSupported: boolean;
}

export function createUiUpdater(options: UiUpdaterOptions): UiUpdater {
  const {
    store,
    rootDir,
    feedUrl,
    publicKeyPem,
    shellVersion,
    fetchImpl,
    isPackaged,
    enabled,
    promptToReload,
    applyReload,
    onStateChange,
    log,
    checkIntervalMs = DEFAULT_CHECK_INTERVAL_MS,
    initialDelayMs = DEFAULT_INITIAL_DELAY_MS,
    bootSentinelMs = DEFAULT_BOOT_SENTINEL_MS,
    bootFeedTimeoutMs = DEFAULT_BOOT_FEED_TIMEOUT_MS,
    setIntervalFn = setInterval,
    setTimeoutFn = setTimeout,
    now = Date.now,
  } = options;

  const supported = isPackaged && enabled;

  let started = false;
  let checkPending = false;
  let promptShown = false;
  let staged: UiManifest | null = null;
  let awaitingBootConfirmation = false;
  /** A renderer already reported in; activating a bundle now would switch it underneath. */
  let rendererStarted = false;
  let state: UiUpdateState = supported ? { status: 'idle' } : { status: 'unsupported' };

  function setState(next: UiUpdateState) {
    state = next;
    onStateChange?.(next);
  }

  function shouldInstall(manifest: UiManifest): boolean {
    if (store.readState().quarantined.includes(manifest.revision)) {
      log(`ui-update: bundle ${manifest.revision} is quarantined; ignoring`);
      return false;
    }
    if (!satisfiesMinShellVersion(shellVersion, manifest.minShellVersion)) {
      log(
        `ui-update: bundle ${manifest.revision} needs shell >= ${manifest.minShellVersion} (have ${shellVersion})`,
      );
      return false;
    }
    // The manifest is desired state, not "newer only": republishing an older
    // revision is the rollback path. Only skip when it matches what we serve.
    return manifest.revision !== store.servedRevision();
  }

  async function runCheck(): Promise<void> {
    if (!supported) return;
    setState({ status: 'checking' });

    const manifest = await fetchSignedManifest({
      feedUrl,
      publicKeyPem,
      fetchImpl,
      log,
      now,
    });

    if (!manifest) {
      setState({ status: 'error', error: 'Could not verify the update feed.' });
      return;
    }

    if (manifest.pinToShipped) {
      // Emergency lever: the published UI is broken and everyone should fall
      // back to what they shipped with. Do not wait for a prompt — the floor is
      // known-good, so reloading onto it is a rescue, not an interruption.
      log('ui-update: feed is pinned to the shipped UI; reverting');
      const wasOverridden = store.readState().revision !== null;
      store.revertToShipped({ discardDeferred: true });
      store.prune();
      staged = null;
      setState({ status: 'no-update' });
      if (wasOverridden) applyReload();
      return;
    }

    // A "Later" bundle applies only while the feed still offers it: when the
    // signed feed moves to another revision (newer, or a rollback), the
    // deferred one must not activate at the next launch.
    const { deferredRevision } = store.readState();
    if (deferredRevision !== null && deferredRevision !== manifest.revision) {
      log(`ui-update: feed moved off deferred bundle ${deferredRevision}; discarding it`);
      store.discardDeferred();
      if (staged?.revision === deferredRevision) staged = null;
    }

    // The shipped UI already outranks the feed — the normal state right after an
    // app update, whose bundled client is newer than the last UI publish. The
    // store refuses to serve a bundle that does not beat the shipped floor (see
    // computeActiveDir), so treating this as an update would download it, prompt,
    // activate it, and reload onto the very same UI — on every check, forever.
    const shipped = store.shippedStamp().revision;
    if (manifest.revision <= shipped) {
      log(
        `ui-update: feed revision ${manifest.revision} does not beat the shipped UI (${shipped}); staying on shipped`,
      );
      // Clear only activations the floor gate already rejects (stale leftovers
      // after an app update). A still-valid newer activation must survive a
      // rolling feed that drops to/below shipped — that is not a kill switch.
      if (store.servedRevision() === shipped) {
        const wasOverridden = store.readState().revision !== null;
        store.revertToShipped();
        if (wasOverridden) applyReload();
      }
      staged = null;
      setState({ status: 'no-update' });
      return;
    }

    if (!shouldInstall(manifest)) {
      setState({ status: 'no-update' });
      return;
    }

    // Already downloaded and the user picked "Later": it applies on the next
    // launch (or from Settings). Do not download it again or re-prompt.
    if (
      store.readState().deferredRevision === manifest.revision &&
      store.hasBundle(manifest.revision)
    ) {
      staged = manifest;
      setState({ status: 'ready', revision: manifest.revision, label: manifest.label });
      return;
    }

    setState({ status: 'downloading', revision: manifest.revision, label: manifest.label });

    try {
      await installBundle({
        manifest,
        store,
        rootDir,
        fetchImpl,
        log,
        onProgress: (progress) =>
          setState({
            status: 'downloading',
            revision: manifest.revision,
            label: manifest.label,
            progress,
          }),
      });
    } catch (error) {
      log('ui-update: install failed', error);
      setState({
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    staged = manifest;
    setState({ status: 'ready', revision: manifest.revision, label: manifest.label });

    if (promptShown) return;
    promptShown = true;
    try {
      const result = await promptToReload({ revision: manifest.revision, label: manifest.label });
      if (result.reloadNow) applyStaged();
      else {
        // The prompt promises "applied the next time you open Agendex".
        store.defer(manifest.revision);
        promptShown = false;
      }
    } catch (error) {
      promptShown = false;
      log('ui-update: reload prompt failed', error);
    }
  }

  /**
   * If a freshly activated bundle never reports that it rendered, assume it is
   * broken and fall back. Without this a bad publish would leave every user
   * staring at a blank window with no way back.
   */
  function armBootSentinel(revision: number): void {
    awaitingBootConfirmation = true;
    const sentinel = setTimeoutFn(() => {
      if (!awaitingBootConfirmation) return;
      awaitingBootConfirmation = false;
      store.quarantine(revision);
      setState({ status: 'error', error: 'The updated UI failed to start; reverted.' });
      applyReload();
    }, bootSentinelMs);
    sentinel.unref?.();
  }

  function applyStaged(): void {
    if (!staged) return;
    const { revision } = staged;
    store.activate(revision);
    staged = null;
    promptShown = false;
    armBootSentinel(revision);

    setState({ status: 'idle' });
    applyReload();
  }

  return {
    isSupported: supported,

    start() {
      if (!supported || started) return;
      started = true;
      store.prune();

      const initial = setTimeoutFn(() => {
        void runCheck();
      }, initialDelayMs);
      initial.unref?.();

      const interval = setIntervalFn(() => {
        void runCheck();
      }, checkIntervalMs);
      interval.unref?.();
    },

    async checkForUpdates() {
      if (!supported || checkPending) return;
      checkPending = true;
      try {
        await runCheck();
      } finally {
        checkPending = false;
      }
    },

    applyStaged,

    getState() {
      return state;
    },

    reconcilePendingVerify() {
      const { revision, pendingVerify } = store.readState();
      if (!pendingVerify || revision === null) return;
      log(`ui-update: bundle ${revision} never confirmed a successful boot`);
      store.quarantine(revision);
    },

    async activateDeferredAtBoot() {
      if (!supported) return;
      const { deferredRevision, quarantined } = store.readState();
      if (deferredRevision === null) return;
      // Nothing to wait for if the bundle is already unusable locally.
      if (!store.hasBundle(deferredRevision) || quarantined.includes(deferredRevision)) {
        log(`ui-update: deferred bundle ${deferredRevision} is no longer usable; discarding`);
        store.discardDeferred();
        return;
      }

      // The feed may have moved (rollback, kill switch) while the app was
      // closed. Bounded wait: an unreachable feed keeps the bundle deferred for
      // a later launch rather than activating something possibly withdrawn.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const manifest = await Promise.race([
        fetchSignedManifest({ feedUrl, publicKeyPem, fetchImpl, log, now }),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), bootFeedTimeoutMs);
        }),
      ]).finally(() => clearTimeout(timer));
      if (!manifest) {
        log(
          `ui-update: could not confirm deferred bundle ${deferredRevision}; keeping it deferred`,
        );
        return;
      }
      if (manifest.pinToShipped || manifest.revision !== deferredRevision) {
        log(`ui-update: feed no longer offers deferred bundle ${deferredRevision}; discarding it`);
        store.discardDeferred();
        return;
      }

      if (rendererStarted) {
        log(
          `ui-update: a window loaded before deferred bundle ${deferredRevision} was confirmed; keeping it deferred`,
        );
        return;
      }
      const revision = store.activateDeferred();
      if (revision === null) return;
      log(`ui-update: applying bundle ${revision} deferred from the previous session`);
      // No sentinel timer here: boot still has to start the backend, and a slow
      // cold start must not quarantine a good bundle. A load failure still
      // rolls back now, and `pendingVerify` catches a bundle that never
      // confirms at the next launch.
      awaitingBootConfirmation = true;
    },

    notifyRendererReady() {
      rendererStarted = true;
      awaitingBootConfirmation = false;
      store.confirmActive();
    },

    notifyLoadFailure() {
      rendererStarted = true;
      if (!awaitingBootConfirmation) return;
      const { revision } = store.readState();
      if (revision === null) return;
      awaitingBootConfirmation = false;
      store.quarantine(revision);
      setState({ status: 'error', error: 'The updated UI failed to load; reverted.' });
      applyReload();
    },
  };
}
