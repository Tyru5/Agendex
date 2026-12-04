/**
 * Lets the dashboard read the machine's audio output, so the plan outline
 * waveform can follow the music that is playing. The renderer asks with
 * `getDisplayMedia`; this answers with WASAPI loopback, which Electron supports
 * only on Windows. Samples stay in the renderer's analyser and are never stored.
 */

interface DisplayMediaRequest {
  /** Null once the requesting frame has navigated away or been destroyed. */
  frame: { parent: unknown } | null;
  securityOrigin: string;
  audioRequested: boolean;
}

interface DisplayMediaStreams<Source> {
  video?: Source;
  audio?: 'loopback';
}

interface DisplayMediaSession<Source> {
  setDisplayMediaRequestHandler(
    handler: (
      request: DisplayMediaRequest,
      callback: (streams: DisplayMediaStreams<Source>) => void,
    ) => void,
  ): void;
}

interface ScreenSourceCapturer<Source> {
  getSources(options: {
    types: 'screen'[];
    thumbnailSize: { width: number; height: number };
  }): Promise<Source[]>;
}

/**
 * Grants system audio to the top frame of the app's own origin only, read on
 * every request so it follows a local API restart on another port. No prompt
 * is shown, so subframes are denied even on the same origin. `getDisplayMedia` cannot
 * return audio without a video source, so it also passes the first screen; the
 * renderer stops that video track as soon as it arrives.
 */
export function installSystemAudioCapture<Source>(
  session: DisplayMediaSession<Source>,
  capturer: ScreenSourceCapturer<Source>,
  getAppUrl: () => string,
): void {
  session.setDisplayMediaRequestHandler((request, callback) => {
    // Electron throws on every `{}` denial (it still rejects the renderer's request) and when the request was already cancelled.
    const reply = (streams: DisplayMediaStreams<Source>) => {
      try {
        callback(streams);
      } catch {}
    };
    const topFrame = request.frame !== null && request.frame.parent === null;
    if (!request.audioRequested || !topFrame || !isAppOrigin(request.securityOrigin, getAppUrl())) {
      reply({});
      return;
    }
    capturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).then(
      ([screen]) => reply(screen ? { video: screen, audio: 'loopback' } : {}),
      () => reply({}),
    );
  });
}

function isAppOrigin(origin: string, appUrl: string): boolean {
  try {
    return new URL(origin).origin === new URL(appUrl).origin;
  } catch {
    return false;
  }
}
