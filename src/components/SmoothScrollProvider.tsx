import React, { useEffect } from 'react';
import Lenis from 'lenis';

export const SmoothScrollProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.09,
      smoothWheel: true,
      wheelMultiplier: 0.95,
      touchMultiplier: 1.4,
      prevent: (node) => {
        if (
          document.body?.dataset?.certDragging === 'true' ||
          document.body?.dataset?.certScrollLock === 'true'
        ) {
          return true;
        }
        if (!(node instanceof Element)) return false;
        return Boolean(
          node.closest(
            '[role="dialog"], [data-lenis-prevent], textarea, select, aside nav, .overflow-y-auto, .overflow-auto'
          )
        );
      },
    });

    return () => {
      lenis.destroy();
    };
  }, []);

  return <>{children}</>;
};
