import { expect, test } from 'bun:test';
import { classifyProbeResult } from './now-playing.ts';

test('a missing probe binary is unsupported, not merely silent', () => {
  expect(classifyProbeResult({ code: 'ENOENT' }, '', '')).toEqual({
    supported: false,
    playing: false,
  });
});

test('any playing player counts, whatever its position or line ending', () => {
  // playerctl lists every MPRIS player; Windows prints one line per session with CRLF.
  expect(classifyProbeResult(null, 'Paused\nPlaying\n', '')?.playing).toBe(true);
  expect(classifyProbeResult(null, 'Stopped\r\nPlaying\r\n', '')?.playing).toBe(true);
  // macOS reports lowercase states, with an empty line for apps that are not running.
  expect(classifyProbeResult(null, '\nplaying', '')?.playing).toBe(true);
  // playerctl exits 1 when a player errors, after printing the players listed before it.
  expect(classifyProbeResult({ code: 1 }, 'Playing\n', 'player vanished')?.playing).toBe(true);
});

test('paused players and an empty player list mean nothing is playing', () => {
  expect(classifyProbeResult(null, 'Paused\nStopped', '')).toEqual({
    supported: true,
    playing: false,
  });
  expect(classifyProbeResult(null, '', '')).toEqual({ supported: true, playing: false });
  // playerctl exits 1 with "No players found" when no player is open.
  expect(classifyProbeResult({ code: 1 }, '', 'No players found\n')).toEqual({
    supported: true,
    playing: false,
  });
  // An open player that reports no PlaybackStatus.
  expect(classifyProbeResult({ code: 1 }, '', 'No player could handle this command\n')).toEqual({
    supported: true,
    playing: false,
  });
});

test('a probe that fails without output is reported as failed, not as silence', () => {
  // playerctl with no D-Bus session, and a probe killed by the timeout.
  expect(classifyProbeResult({ code: 1 }, '', 'Could not connect to players: no bus')).toBeNull();
  expect(classifyProbeResult({ code: null }, '', '')).toBeNull();
});
