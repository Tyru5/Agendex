import { type RefObject, useEffect, useState } from 'react';

/** Frequencies the bars cover, bass on the first bar. Most music energy sits in this range. */
const LOW_HZ = 50;
const HIGH_HZ = 10_000;
/** Per-frame decay of each bar's loudest recent level, about 20% a second at 60 fps. */
const PEAK_DECAY = 0.996;
/** Per-frame rise of each bar's quietest recent level, about 0.18 a second at 60 fps. */
const FLOOR_RISE = 0.003;
/** Smallest peak-to-floor range a bar is scaled over, so near-silence does not swing bars to full width. */
const MIN_RANGE = 0.25;

/** Each bar's recent loudest and quietest level, which its live level is scaled between. */
export interface BandRange {
  peaks: Float32Array;
  floors: Float32Array;
}

/** Whether this desktop shell answers `getDisplayMedia` with system audio. Older shells and the web lack it. */
function systemAudioAvailable(): boolean {
  const bridge = (window as { agendexDesktop?: { systemAudioLoopback?: boolean } }).agendexDesktop;
  return bridge?.systemAudioLoopback === true && !!navigator.mediaDevices?.getDisplayMedia;
}

/**
 * Splits analyser frequency data into one level (0 to 1) per bar, over
 * log-spaced bands from LOW_HZ to HIGH_HZ, writing into `levels`. Each bar is
 * scaled between its own recent floor and peak, kept in `range`: treble bars
 * move as much as bass bars, and a sustained loud sound settles back down so
 * the bars show the beat rather than sitting at full width.
 */
export function bandLevels(
  bins: Uint8Array,
  binHz: number,
  levels: Float32Array,
  range: BandRange,
): void {
  const { peaks, floors } = range;
  const count = levels.length;
  // A low output rate, such as a 16 kHz headset, has nothing above its Nyquist frequency to show.
  const ratio = Math.min(HIGH_HZ, bins.length * binHz) / LOW_HZ;
  let to = 0;
  for (let i = 0; i < count; i++) {
    // Bass bands are narrower than one bin; start after the previous band so no two bars share a bin.
    const from = Math.max(to, Math.floor((LOW_HZ * ratio ** (i / count)) / binHz));
    to = Math.max(from + 1, Math.floor((LOW_HZ * ratio ** ((i + 1) / count)) / binHz));
    let loudest = 0;
    for (let bin = from; bin < to && bin < bins.length; bin++)
      loudest = Math.max(loudest, bins[bin] ?? 0);
    const level = loudest / 255;
    const peak = Math.max(level, (peaks[i] ?? 0) * PEAK_DECAY);
    const floor = Math.min(level, (floors[i] ?? 0) + FLOOR_RISE);
    peaks[i] = peak;
    floors[i] = floor;
    levels[i] = (level - floor) / Math.max(peak - floor, MIN_RANGE);
  }
}

/**
 * While `enabled`, follows the machine's audio output and sets `--wave-level`
 * (0 to 1) on each child of `barsRef` every frame, bypassing React. Returns true
 * while levels are flowing; false where system audio is unavailable (web,
 * macOS, older desktop shells) or capture failed, so callers keep a fallback.
 */
export function useAudioLevels(barsRef: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [live, setLive] = useState(false);
  const active = enabled && systemAudioAvailable();

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let frame = 0;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;

    navigator.mediaDevices
      .getDisplayMedia({ video: true, audio: true })
      .then((captured) => {
        stream = captured;
        // The API requires a screen source; only the audio is wanted.
        for (const track of captured.getVideoTracks()) track.stop();
        const [track] = captured.getAudioTracks();
        if (stopped || !track || track.readyState === 'ended') {
          for (const leftover of captured.getTracks()) leftover.stop();
          return;
        }
        // The device went away: release the capture now rather than when playback stops.
        track.addEventListener('ended', () => {
          cancelAnimationFrame(frame);
          for (const leftover of captured.getTracks()) leftover.stop();
          // Cleared so cleanup does not close it again; a second close() rejects.
          void context?.close();
          context = undefined;
          setLive(false);
        });

        context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.6;
        // The default -30 dB ceiling clips loud music to full scale in most bins.
        analyser.minDecibels = -90;
        analyser.maxDecibels = -15;
        context.createMediaStreamSource(captured).connect(analyser);
        const binHz = context.sampleRate / analyser.fftSize;
        const bins = new Uint8Array(analyser.frequencyBinCount);
        let levels = new Float32Array(0);
        let range: BandRange = { peaks: levels, floors: levels };

        const draw = () => {
          frame = requestAnimationFrame(draw);
          const bars = barsRef.current?.children;
          if (!bars?.length) return;
          if (levels.length !== bars.length) {
            levels = new Float32Array(bars.length);
            range = { peaks: new Float32Array(bars.length), floors: new Float32Array(bars.length) };
          }
          analyser.getByteFrequencyData(bins);
          bandLevels(bins, binHz, levels, range);
          for (let i = 0; i < bars.length; i++) {
            (bars[i] as HTMLElement).style.setProperty('--wave-level', (levels[i] ?? 0).toFixed(3));
          }
        };
        draw();
        setLive(true);
      })
      // Denied or unavailable: the caller's fallback stays.
      .catch(() => undefined);

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      for (const track of stream?.getTracks() ?? []) track.stop();
      void context?.close();
      setLive(false);
    };
  }, [active, barsRef]);

  return active && live;
}
