import { describe, expect, test } from 'bun:test';
import { bandLevels } from './useAudioLevels.ts';

/** 48 kHz with a 1024-point FFT: 512 bins of 46.875 Hz. */
const BIN_HZ = 46.875;

function spectrumWithTone(hz: number, value = 200): Uint8Array {
  const bins = new Uint8Array(512);
  bins[Math.floor(hz / BIN_HZ)] = value;
  return bins;
}

function freshRange(bars = 12) {
  return { peaks: new Float32Array(bars), floors: new Float32Array(bars) };
}

function levelsFor(bins: Uint8Array, bars = 12): Float32Array {
  const levels = new Float32Array(bars);
  bandLevels(bins, BIN_HZ, levels, freshRange(bars));
  return levels;
}

describe('bandLevels', () => {
  test('puts bass on the first bar and treble on the last', () => {
    const bass = levelsFor(spectrumWithTone(60));
    const treble = levelsFor(spectrumWithTone(9_000));
    expect(bass[0]).toBe(1);
    expect(bass.slice(1).every((level) => level === 0)).toBe(true);
    expect(treble[11]).toBe(1);
    expect(treble.slice(0, 11).every((level) => level === 0)).toBe(true);
  });

  test('spreads mid frequencies across distinct middle bars', () => {
    const low = levelsFor(spectrumWithTone(300)).findIndex((level) => level > 0);
    const high = levelsFor(spectrumWithTone(2_000)).findIndex((level) => level > 0);
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low);
    expect(high).toBeLessThan(11);
  });

  test('fits the bands under a low output rate, so the top bar still moves', () => {
    // 16 kHz with a 1024-point FFT: 512 bins of 15.625 Hz, nothing above 8 kHz.
    const bins = new Uint8Array(512);
    bins[Math.floor(7_900 / 15.625)] = 200;
    const levels = new Float32Array(24);
    bandLevels(bins, 15.625, levels, freshRange(24));
    expect(levels[23]).toBe(1);
  });

  test('scales each bar against its own recent peak, not full volume', () => {
    const levels = new Float32Array(12);
    const range = freshRange();
    bandLevels(spectrumWithTone(60, 240), BIN_HZ, levels, range);
    bandLevels(spectrumWithTone(60, 120), BIN_HZ, levels, range);
    // Half its recent peak, give or take one frame of decay.
    expect(levels[0]).toBeCloseTo(0.5, 2);
    // A quiet bar never reaches full height on noise alone.
    bandLevels(spectrumWithTone(9_000, 20), BIN_HZ, levels, freshRange());
    expect(levels[11]).toBeLessThan(0.5);
  });

  test('settles under a sustained loud sound, then jumps on the next hit', () => {
    const levels = new Float32Array(12);
    const range = freshRange();
    // Five seconds of a steady loud bass note.
    for (let frame = 0; frame < 300; frame++) {
      bandLevels(spectrumWithTone(60, 200), BIN_HZ, levels, range);
    }
    expect(levels[0]).toBeLessThan(0.1);
    // A kick louder than the note stands out against it.
    bandLevels(spectrumWithTone(60, 255), BIN_HZ, levels, range);
    expect(levels[0]).toBeGreaterThan(0.7);
  });
});
