import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseUiBundleStamp, type UiBundleStamp } from './types.ts';
import { satisfiesMinShellVersion } from './version.ts';

export const STAMP_FILENAME = 'ui-bundle.json';
const STATE_FILENAME = 'current.json';
export const STAGING_PREFIX = '.staging-';

export interface UiStoreState {
  /** Revision of the activated bundle; null means "serve the shipped floor". */
  readonly revision: number | null;
  /**
   * True between activating a bundle and the renderer confirming it booted.
   * A bundle still pending when the next check runs never got to signal ready,
   * so it is quarantined rather than retried forever.
   */
  readonly pendingVerify: boolean;
  /** Revisions that failed to boot and must never be activated again. */
  readonly quarantined: readonly number[];
  /**
   * A downloaded bundle the user chose to apply "Later": activated at the next
   * launch, before the server serves anything. Not activated in-session, since
   * the running UI would start fetching its lazy chunks from a new build.
   */
  readonly deferredRevision: number | null;
}

const EMPTY_STATE: UiStoreState = {
  revision: null,
  pendingVerify: false,
  quarantined: [],
  deferredRevision: null,
};

export interface UiBundleStoreOptions {
  /** Directory holding bundles and state, normally `userData/ui`. */
  readonly rootDir: string;
  /**
   * The UI the app shipped with (`resources/client`). Immutable: on macOS it
   * lives inside the signed, notarized .app, so writing there breaks the
   * signature. It is the offline floor and is never quarantined.
   */
  readonly shippedDir: string;
  /** `app.getVersion()`, for the minShellVersion gate. */
  readonly shellVersion: string;
  readonly log: (message: string, error?: unknown) => void;
}

export interface UiBundleStore {
  /** Cheap enough to call per HTTP request; the result is memoised. */
  resolveActiveDir: () => string;
  /**
   * The stamp actually on screen, after every gate in `computeActiveDir`.
   * Not the same as the activated revision: an activation the gates reject
   * reads back as the shipped floor, because that is what is being served.
   */
  servedStamp: () => UiBundleStamp;
  servedRevision: () => number;
  shippedStamp: () => UiBundleStamp;
  readState: () => UiStoreState;
  bundleDir: (revision: number) => string;
  stagingDir: (revision: number) => string;
  /** Points the store at a freshly extracted bundle, pending boot confirmation. */
  activate: (revision: number) => void;
  /** Whether `revision` is extracted with a readable stamp. */
  hasBundle: (revision: number) => boolean;
  /** Remembers an installed bundle to activate at the next launch. */
  defer: (revision: number) => void;
  /** Forgets the deferred bundle, e.g. once the feed no longer offers it. */
  discardDeferred: () => void;
  /**
   * Boot only: activates the deferred bundle if it is still installed, not
   * quarantined and would actually be served. Returns the activated revision.
   */
  activateDeferred: () => number | null;
  /** Renderer booted successfully on the active bundle. */
  confirmActive: () => void;
  /** Bundle failed to boot: blocklist it and fall back to the shipped floor. */
  quarantine: (revision: number) => void;
  /**
   * Drop the active bundle and serve the shipped floor. The kill switch also
   * passes `discardDeferred` so a "Later" bundle cannot come back next launch.
   */
  revertToShipped: (options?: { discardDeferred?: boolean }) => void;
  /** Deletes staging leftovers and all but the active + previous bundle. */
  prune: () => void;
}

function readJsonFile(path: string): unknown {
  try {
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function parseRevision(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function parseState(value: unknown): UiStoreState {
  if (typeof value !== 'object' || value === null) return EMPTY_STATE;
  const raw = value as Record<string, unknown>;
  const revision = parseRevision(raw.revision);
  const quarantined = Array.isArray(raw.quarantined)
    ? raw.quarantined.filter(
        (entry): entry is number => typeof entry === 'number' && Number.isSafeInteger(entry),
      )
    : [];
  return {
    revision,
    pendingVerify: raw.pendingVerify === true,
    quarantined,
    deferredRevision: parseRevision(raw.deferredRevision),
  };
}

export function createUiBundleStore(options: UiBundleStoreOptions): UiBundleStore {
  const { rootDir, shippedDir, shellVersion, log } = options;

  const statePath = join(rootDir, STATE_FILENAME);
  let cachedActiveDir: string | null = null;
  let cachedShippedStamp: UiBundleStamp | null = null;

  function bundleDir(revision: number): string {
    return join(rootDir, String(revision));
  }

  function stagingDir(revision: number): string {
    return join(rootDir, `${STAGING_PREFIX}${revision}`);
  }

  function readStamp(dir: string): UiBundleStamp | null {
    return parseUiBundleStamp(readJsonFile(join(dir, STAMP_FILENAME)));
  }

  function shippedStamp(): UiBundleStamp {
    if (cachedShippedStamp) return cachedShippedStamp;
    // A missing stamp means a build that predates this feature, or a local dev
    // build. Treat it as revision 0 so any published bundle outranks it.
    cachedShippedStamp = readStamp(shippedDir) ?? {
      revision: 0,
      label: 'shipped',
      minShellVersion: '0.0.0',
    };
    return cachedShippedStamp;
  }

  function readState(): UiStoreState {
    return parseState(readJsonFile(statePath));
  }

  function writeState(next: UiStoreState): void {
    try {
      if (!existsSync(rootDir)) mkdirSync(rootDir, { recursive: true });
      writeFileSync(statePath, JSON.stringify(next), 'utf8');
    } catch (error) {
      log('ui-update: failed to persist bundle state', error);
    }
    cachedActiveDir = null;
  }

  /**
   * Decides which directory the local server should serve. Every rejection path
   * lands on the shipped floor, so a broken or untrusted bundle degrades to the
   * UI the app was built with rather than to a blank window.
   */
  function computeActiveDir(): string {
    const state = readState();
    if (state.revision === null) return shippedDir;
    if (state.quarantined.includes(state.revision)) return shippedDir;

    const dir = bundleDir(state.revision);
    const stamp = readStamp(dir);
    if (!stamp) {
      log(`ui-update: bundle ${state.revision} is missing its stamp; using shipped UI`);
      return shippedDir;
    }
    if (!satisfiesMinShellVersion(shellVersion, stamp.minShellVersion)) {
      log(
        `ui-update: bundle ${stamp.revision} needs shell >= ${stamp.minShellVersion} (have ${shellVersion}); using shipped UI`,
      );
      return shippedDir;
    }
    // After an app upgrade the shipped UI can be newer than what was downloaded
    // before it. The floor wins ties so a fresh install never regresses.
    if (stamp.revision <= shippedStamp().revision) return shippedDir;

    return dir;
  }

  function resolveActiveDir(): string {
    if (cachedActiveDir === null) cachedActiveDir = computeActiveDir();
    return cachedActiveDir;
  }

  function servedStamp(): UiBundleStamp {
    const dir = resolveActiveDir();
    if (dir === shippedDir) return shippedStamp();
    return readStamp(dir) ?? shippedStamp();
  }

  return {
    resolveActiveDir,
    servedStamp,

    servedRevision() {
      return servedStamp().revision;
    },

    shippedStamp,
    readState,
    bundleDir,
    stagingDir,

    activate(revision) {
      const state = readState();
      writeState({
        revision,
        pendingVerify: true,
        quarantined: state.quarantined,
        deferredRevision: null,
      });
    },

    hasBundle(revision) {
      return readStamp(bundleDir(revision))?.revision === revision;
    },

    defer(revision) {
      const state = readState();
      if (state.deferredRevision === revision) return;
      writeState({ ...state, deferredRevision: revision });
    },

    discardDeferred() {
      const state = readState();
      if (state.deferredRevision === null) return;
      writeState({ ...state, deferredRevision: null });
    },

    activateDeferred() {
      const state = readState();
      const revision = state.deferredRevision;
      if (revision === null) return null;
      const stamp = readStamp(bundleDir(revision));
      const usable =
        stamp?.revision === revision &&
        !state.quarantined.includes(revision) &&
        satisfiesMinShellVersion(shellVersion, stamp.minShellVersion) &&
        revision > shippedStamp().revision;
      if (!usable) {
        log(`ui-update: deferred bundle ${revision} is no longer usable; discarding`);
        writeState({ ...state, deferredRevision: null });
        return null;
      }
      writeState({
        revision,
        pendingVerify: true,
        quarantined: state.quarantined,
        deferredRevision: null,
      });
      return revision;
    },

    confirmActive() {
      const state = readState();
      if (!state.pendingVerify) return;
      writeState({ ...state, pendingVerify: false });
    },

    quarantine(revision) {
      const state = readState();
      const quarantined = state.quarantined.includes(revision)
        ? state.quarantined
        : [...state.quarantined, revision];
      log(`ui-update: quarantining bundle ${revision}; reverting to shipped UI`);
      writeState({
        revision: null,
        pendingVerify: false,
        quarantined,
        deferredRevision: state.deferredRevision === revision ? null : state.deferredRevision,
      });
    },

    revertToShipped(options = {}) {
      const state = readState();
      const deferredRevision = options.discardDeferred ? null : state.deferredRevision;
      if (
        state.revision === null &&
        !state.pendingVerify &&
        state.deferredRevision === deferredRevision
      ) {
        return;
      }
      writeState({
        revision: null,
        pendingVerify: false,
        quarantined: state.quarantined,
        deferredRevision,
      });
    },

    prune() {
      try {
        if (!existsSync(rootDir)) return;
        const { revision: active, deferredRevision } = readState();
        const revisions = readdirSync(rootDir, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name);

        const numeric = revisions
          .filter((name) => /^\d+$/.test(name))
          .map(Number)
          .sort((a, b) => b - a);

        // Keep the active bundle plus the newest other one, so a quarantine has
        // something recent to fall back to without re-downloading.
        const keep = new Set<number>();
        if (active !== null) keep.add(active);
        if (deferredRevision !== null) keep.add(deferredRevision);
        for (const revision of numeric) {
          if (keep.size >= 2) break;
          keep.add(revision);
        }

        for (const name of revisions) {
          const isStaging = name.startsWith(STAGING_PREFIX);
          const isKept = /^\d+$/.test(name) && keep.has(Number(name));
          if (isStaging || (!isKept && /^\d+$/.test(name))) {
            rmSync(join(rootDir, name), { recursive: true, force: true });
          }
        }
      } catch (error) {
        log('ui-update: prune failed', error);
      }
    },
  };
}
