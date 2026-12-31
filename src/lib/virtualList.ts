export interface VirtualWindowInput {
  totalCount: number;
  scrollTop: number;
  viewportHeight: number;
  itemHeight: number;
  overscan?: number;
}

export interface VirtualWindowResult {
  startIndex: number;
  endIndex: number; // exclusive
  offsetTop: number;
  offsetBottom: number;
  totalHeight: number;
  visibleCount: number;
}

/**
 * Pure virtualization window calculator for large tables/lists (10,000+ rows).
 * Produces exact start/end slice indices and spacer heights so DOM node count
 * remains constant regardless of dataset size.
 */
export function computeVirtualWindow({
  totalCount,
  scrollTop,
  viewportHeight,
  itemHeight,
  overscan = 6,
}: VirtualWindowInput): VirtualWindowResult {
  const safeTotal = Math.max(0, Math.floor(Number(totalCount) || 0));
  const safeItemHeight = Math.max(1, Number(itemHeight) || 1);
  const safeViewport = Math.max(safeItemHeight, Number(viewportHeight) || safeItemHeight * 10);
  const safeScrollTop = Math.max(0, Number(scrollTop) || 0);
  const safeOverscan = Math.max(0, Math.floor(Number(overscan) || 0));

  if (safeTotal === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      offsetTop: 0,
      offsetBottom: 0,
      totalHeight: 0,
      visibleCount: 0,
    };
  }

  const totalHeight = safeTotal * safeItemHeight;
  const maxScrollTop = Math.max(0, totalHeight - safeViewport);
  const clampedScrollTop = Math.min(safeScrollTop, maxScrollTop);

  const rawStart = Math.floor(clampedScrollTop / safeItemHeight);
  const visibleRows = Math.ceil(safeViewport / safeItemHeight);
  const rawEnd = rawStart + visibleRows;

  const startIndex = Math.max(0, rawStart - safeOverscan);
  const endIndex = Math.min(safeTotal, rawEnd + safeOverscan);

  const offsetTop = startIndex * safeItemHeight;
  const offsetBottom = Math.max(0, (safeTotal - endIndex) * safeItemHeight);

  return {
    startIndex,
    endIndex,
    offsetTop,
    offsetBottom,
    totalHeight,
    visibleCount: Math.max(0, endIndex - startIndex),
  };
}
