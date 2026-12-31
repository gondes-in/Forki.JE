import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { computeVirtualWindow, type VirtualWindowResult } from './virtualList';

interface UseVirtualListOptions {
  totalCount: number;
  itemHeight: number;
  overscan?: number;
  /** Threshold above which virtualization activates inside a scrollable container */
  threshold?: number;
  /** Default viewport height before ResizeObserver measures the element */
  defaultViewportHeight?: number;
}

export interface UseVirtualListReturn {
  isVirtualized: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onScroll: React.UIEventHandler<HTMLDivElement>;
  window: VirtualWindowResult;
  resetScroll: () => void;
}

/**
 * Lightweight 60fps virtual scrolling hook using rAF-throttled scroll events
 * and ResizeObserver. Automatically falls back to normal full-height layout
 * when totalCount <= threshold so short pages avoid nested scrollbars.
 */
export function useVirtualList({
  totalCount,
  itemHeight,
  overscan = 6,
  threshold = 20,
  defaultViewportHeight = 560,
}: UseVirtualListOptions): UseVirtualListReturn {
  const isVirtualized = totalCount > threshold;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(defaultViewportHeight);

  useEffect(() => {
    if (!isVirtualized) {
      setScrollTop(0);
      return;
    }
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight);
      }
    };
    measure();

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => {
        ro.disconnect();
      };
    }
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
    };
  }, [isVirtualized]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const onScroll: React.UIEventHandler<HTMLDivElement> = useCallback((e) => {
    const nextTop = e.currentTarget.scrollTop;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      setScrollTop(nextTop);
    });
  }, []);

  const resetScroll = useCallback(() => {
    setScrollTop(0);
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
  }, []);

  const virtualWindow = useMemo<VirtualWindowResult>(() => {
    if (!isVirtualized) {
      return {
        startIndex: 0,
        endIndex: totalCount,
        offsetTop: 0,
        offsetBottom: 0,
        totalHeight: totalCount * itemHeight,
        visibleCount: totalCount,
      };
    }
    return computeVirtualWindow({
      totalCount,
      scrollTop,
      viewportHeight,
      itemHeight,
      overscan,
    });
  }, [isVirtualized, totalCount, scrollTop, viewportHeight, itemHeight, overscan]);

  return {
    isVirtualized,
    containerRef,
    onScroll,
    window: virtualWindow,
    resetScroll,
  };
}
