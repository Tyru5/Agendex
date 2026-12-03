/**
 * Reports whether the machine is playing media, so the plan outline can show a
 * waveform while the user listens to music. Each platform asks the OS media
 * session for playback state only; no audio is captured and no track details
 * leave this module.
 */
import { execFile } from 'node:child_process';
import { Hono } from 'hono';

export interface NowPlayingStatus {
  /** False when this platform has no way to ask, such as Linux without `playerctl`, or after repeated probe failures. */
  supported: boolean;
  playing: boolean;
}

/**
 * Prints "playing" when anything on the Mac's Now Playing service is playing:
 * Safari, Chrome, Firefox, Spotify, Music, and other apps that answer media keys.
 * It reads MediaRemote, the private framework behind Control Center's Now
 * Playing, which needs no permission prompt. Where that class is missing, it
 * falls back to asking Spotify and Music, without launching either; that sends
 * Apple Events, which macOS asks the user to allow and which the desktop app's
 * hardened runtime does not request, so there it reads as not playing.
 */
const MAC_SCRIPT = `ObjC.import('Foundation');
function run() {
  $.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/MediaRemote.framework/').load;
  var request = $.NSClassFromString('MRNowPlayingRequest');
  if (request && !request.isNil()) return request.localIsPlaying ? 'playing' : '';
  return ['Spotify', 'Music'].map(function (name) {
    try {
      var app = Application(name);
      return app.running() ? app.playerState() : '';
    } catch (error) {
      return '';
    }
  }).join('\\n');
}`;

/** Prints the playback status of each Windows media session (Spotify, browsers, Media Player). */
const WINDOWS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  '$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]',
  "$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1",
  '$operation = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()',
  '$manager = $asTask.MakeGenericMethod([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]).Invoke($null, @($operation)).GetAwaiter().GetResult()',
  '$manager.GetSessions() | ForEach-Object { $_.GetPlaybackInfo().PlaybackStatus.ToString() }',
].join('\n');

function probeCommand(platform: NodeJS.Platform): [string, string[]] | null {
  switch (platform) {
    case 'darwin':
      return ['osascript', ['-l', 'JavaScript', '-e', MAC_SCRIPT]];
    case 'linux':
      // MPRIS: covers Spotify, browsers, VLC, Rhythmbox, and other desktop players.
      // playerctl stops at the first player it cannot reach, so a hung player hides the ones after it.
      return ['playerctl', ['--all-players', 'status']];
    case 'win32':
      return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_SCRIPT]];
    default:
      return null;
  }
}

/**
 * playerctl exits 1 with one of these when nothing is open, or when no open
 * player reports a playback status. A stale D-Bus address also prints "No
 * players found", so that case keeps polling as "not playing".
 */
const NO_PLAYERS = /no players found|no player could handle this command/i;

/**
 * Reads a probe's outcome. A missing probe binary means unsupported. A probe
 * that failed without printing anything (timed out, no D-Bus session, no
 * Windows media API) returns null, except `playerctl` reporting no players,
 * which only means nothing is playing.
 */
export function classifyProbeResult(
  error: { code?: string | number | null } | null,
  stdout: string,
  stderr: string,
): NowPlayingStatus | null {
  if (error?.code === 'ENOENT') return { supported: false, playing: false };
  if (error && !stdout.trim() && !NO_PLAYERS.test(stderr)) return null;
  const playing = stdout.split(/\r?\n/).some((line) => line.trim().toLowerCase() === 'playing');
  return { supported: true, playing };
}

const PROBE_TIMEOUT_MS = 4_000;
/** Back-to-back probe failures after which the platform reports unsupported, so clients back off. */
const MAX_PROBE_FAILURES = 3;

let probeFailures = 0;

function detectNowPlaying(): Promise<NowPlayingStatus> {
  const probe = probeCommand(process.platform);
  if (!probe) return Promise.resolve({ supported: false, playing: false });
  const [command, args] = probe;
  return new Promise((resolve) => {
    execFile(
      command,
      args,
      // SIGKILL: the default SIGTERM can be ignored, leaving every later request waiting on this probe.
      { timeout: PROBE_TIMEOUT_MS, killSignal: 'SIGKILL', windowsHide: true },
      (error, stdout, stderr) => {
        const status = classifyProbeResult(error, String(stdout), String(stderr));
        probeFailures = status ? 0 : probeFailures + 1;
        resolve(status ?? { supported: probeFailures < MAX_PROBE_FAILURES, playing: false });
      },
    );
  });
}

/** Several open tabs poll this; spawn one probe per window at most. */
const STATUS_TTL_MS = 2_000;

let cached: { at: number; status: NowPlayingStatus } | null = null;
let inflight: Promise<NowPlayingStatus> | null = null;

const nowPlaying = new Hono();

nowPlaying.get('/now-playing', async (c) => {
  if (cached && Date.now() - cached.at < STATUS_TTL_MS) return c.json(cached.status);
  inflight ??= detectNowPlaying()
    .then((status) => {
      cached = { at: Date.now(), status };
      return status;
    })
    .finally(() => {
      inflight = null;
    });
  return c.json(await inflight);
});

export { nowPlaying };
