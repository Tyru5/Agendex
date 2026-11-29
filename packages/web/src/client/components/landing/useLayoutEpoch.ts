import { useEffect, useState } from 'react';

export interface LayoutEpoch {
  /** Bumps whenever line breaks may have moved: the display face loaded or the width changed. */
  epoch: number;
  /** The real display face is loaded, so measured line breaks are the final ones. */
  fontsOk: boolean;
}

const FACE = /Bricolage/;

function faceLoaded(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return false;
  for (const face of document.fonts) {
    if (FACE.test(face.family) && face.status === 'loaded') return true;
  }
  return false;
}

export function useLayoutEpoch(): LayoutEpoch {
  const [state, setState] = useState<LayoutEpoch>(() => ({ epoch: 0, fontsOk: faceLoaded() }));

  useEffect(() => {
    let disposed = false;
    const bump = () => {
      if (disposed) return;
      setState((s) => ({ epoch: s.epoch + 1, fontsOk: faceLoaded() }));
    };
    const fonts = document.fonts;
    void fonts?.ready.then(bump);
    fonts?.addEventListener('loadingdone', bump);

    let timer = 0;
    let lastWidth = window.innerWidth;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (window.innerWidth === lastWidth) return;
        lastWidth = window.innerWidth;
        bump();
      }, 120);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      fonts?.removeEventListener('loadingdone', bump);
      window.removeEventListener('resize', onResize);
      window.clearTimeout(timer);
    };
  }, []);

  return state;
}
