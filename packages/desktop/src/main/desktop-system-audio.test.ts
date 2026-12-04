import { describe, expect, test } from 'bun:test';
import { installSystemAudioCapture } from './desktop-system-audio.ts';

type Handler = Parameters<
  Parameters<typeof installSystemAudioCapture>[0]['setDisplayMediaRequestHandler']
>[0];

function setup(appUrl: string, sources: unknown[] | Error = ['screen-1']) {
  let handler: Handler | undefined;
  installSystemAudioCapture(
    { setDisplayMediaRequestHandler: (next) => (handler = next) },
    {
      getSources: () =>
        sources instanceof Error ? Promise.reject(sources) : Promise.resolve(sources),
    },
    () => appUrl,
  );
  return (
    securityOrigin: string,
    { audioRequested = true, frame = { parent: null } as { parent: unknown } | null } = {},
  ) =>
    new Promise<unknown>((resolve) =>
      handler?.({ frame, securityOrigin, audioRequested }, resolve),
    );
}

describe('installSystemAudioCapture', () => {
  test('grants loopback audio with a screen source to the app origin', async () => {
    const request = setup('http://127.0.0.1:4890/dashboard');
    expect(await request('http://127.0.0.1:4890/')).toEqual({
      video: 'screen-1',
      audio: 'loopback',
    });
  });

  test('denies other origins, including the same host on another port', async () => {
    const request = setup('http://127.0.0.1:4890/dashboard');
    expect(await request('http://127.0.0.1:4891/')).toEqual({});
    expect(await request('https://evil.example/')).toEqual({});
  });

  test('denies subframes, gone frames, and requests without audio', async () => {
    const request = setup('http://127.0.0.1:4890/dashboard');
    const origin = 'http://127.0.0.1:4890/';
    expect(await request(origin, { frame: { parent: { parent: null } } })).toEqual({});
    expect(await request(origin, { frame: null })).toEqual({});
    expect(await request(origin, { audioRequested: false })).toEqual({});
  });

  test('denies when no screen source can be listed', async () => {
    expect(await setup('http://127.0.0.1:4890/', [])('http://127.0.0.1:4890/')).toEqual({});
    expect(
      await setup('http://127.0.0.1:4890/', new Error('denied'))('http://127.0.0.1:4890/'),
    ).toEqual({});
  });
});
