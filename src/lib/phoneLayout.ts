import { useEffect, useState } from 'react';

export interface PhoneViewportEnv {
  vw: number;
  vh: number;
  screenW: number;
  screenH: number;
  coarsePointer: boolean;
  anyCoarse: boolean;
  hasTouch: boolean;
}

export interface PhoneViewportMetrics {
  forceMobile: boolean;
  zoom: number;
  minHeightPx: number | null;
}

/**
 * Pure calculation for locking phone layout to mobile appearance even when
 * the mobile browser enables "Desktop site" (typically spoofing ~980px width).
 * Real tablets (>= 768px shortest screen, <= 1.44 aspect) and desktops remain unaffected.
 */
export function computePhoneViewportMetrics(env: PhoneViewportEnv): PhoneViewportMetrics {
  const { vw, vh, screenW, screenH, coarsePointer, anyCoarse, hasTouch } = env;
  const shortestScreen = Math.min(screenW || vw, screenH || vh);

  // Real phone hardware (even when browser "Desktop site" spoofs viewport to ~980px)
  const isPhoneScreen =
    shortestScreen > 0 && shortestScreen <= 540 && (coarsePointer || anyCoarse || hasTouch);

  // Fallback for Android browsers that also spoof screen.width to ~980px in portrait "Desktop site" mode
  // (tablets/iPads are <= 1.44 aspect ratio; phones are ~1.65-2.22 even with browser chrome)
  const isSpoofedPhonePortraitScreen =
    screenW > 0 && screenH >= screenW * 1.45 && vh >= vw;
  const isSpoofedPhoneDesktop =
    (coarsePointer || (anyCoarse && hasTouch)) &&
    vw >= 760 &&
    vw <= 1080 &&
    (vh >= vw * 1.45 || isSpoofedPhonePortraitScreen);

  const forceMobile = vw <= 540 || isPhoneScreen || isSpoofedPhoneDesktop;
  const isDesktopModeOnPhone = forceMobile && vw > 540 && vh >= vw;
  const zoom = isDesktopModeOnPhone ? Math.min(vw / 420, 2.5) : 1;
  const minHeightPx = isDesktopModeOnPhone ? Math.ceil(vh / zoom) : null;

  return { forceMobile, zoom, minHeightPx };
}

export function getPhoneViewportMetrics(): PhoneViewportMetrics {
  if (typeof window === 'undefined') {
    return { forceMobile: false, zoom: 1, minHeightPx: null };
  }
  return computePhoneViewportMetrics({
    vw: window.innerWidth,
    vh: window.innerHeight,
    screenW: window.screen.width || window.innerWidth,
    screenH: window.screen.height || window.innerHeight,
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    anyCoarse: window.matchMedia?.('(any-pointer: coarse)').matches ?? false,
    hasTouch: (navigator.maxTouchPoints ?? 0) > 0,
  });
}

export function usePhoneViewportMetrics(): PhoneViewportMetrics {
  const [metrics, setMetrics] = useState<PhoneViewportMetrics>(() => getPhoneViewportMetrics());

  useEffect(() => {
    const sync = () => setMetrics(getPhoneViewportMetrics());
    sync();
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, []);

  return metrics;
}
