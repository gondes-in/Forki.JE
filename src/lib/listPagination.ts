import type { ForkiMember, Participant } from '../types';

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 250, 500, 1000] as const;
export type PageSizeOption = (typeof PAGE_SIZE_OPTIONS)[number];

export interface PaginationMeta {
  currentPage: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  displayStart: number;
  displayEnd: number;
  hasPrev: boolean;
  hasNext: boolean;
}

export type PaginationWindowItem =
  | { type: 'page'; page: number }
  | { type: 'ellipsis'; key: string };

export function normalizePageSize(raw: number, fallback: PageSizeOption = 25): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(n, 10000);
}

export function computePaginationMeta(
  totalItems: number,
  requestedPage: number,
  pageSize: number
): PaginationMeta {
  const safeTotal = Math.max(0, Math.floor(Number(totalItems) || 0));
  const safeSize = normalizePageSize(pageSize, 25);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const parsedPage = Math.floor(Number(requestedPage) || 1);
  const currentPage = Math.min(Math.max(1, parsedPage), totalPages);

  if (safeTotal === 0) {
    return {
      currentPage: 1,
      pageSize: safeSize,
      totalItems: 0,
      totalPages: 1,
      startIndex: 0,
      endIndex: 0,
      displayStart: 0,
      displayEnd: 0,
      hasPrev: false,
      hasNext: false,
    };
  }

  const startIndex = (currentPage - 1) * safeSize;
  const endIndex = Math.min(safeTotal, startIndex + safeSize);

  return {
    currentPage,
    pageSize: safeSize,
    totalItems: safeTotal,
    totalPages,
    startIndex,
    endIndex,
    displayStart: startIndex + 1,
    displayEnd: endIndex,
    hasPrev: currentPage > 1,
    hasNext: currentPage < totalPages,
  };
}

export function paginateArray<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize: number
): { items: T[]; meta: PaginationMeta } {
  const meta = computePaginationMeta(items.length, requestedPage, pageSize);
  return {
    items: items.slice(meta.startIndex, meta.endIndex),
    meta,
  };
}

/**
 * Builds a compact page selector window such as:
 * [1, 'ellipsis', 4, 5, 6, 'ellipsis', 20]
 */
export function buildPaginationWindow(
  currentPage: number,
  totalPages: number,
  siblingCount = 1
): PaginationWindowItem[] {
  const safeTotal = Math.max(1, Math.floor(totalPages || 1));
  const safeCurrent = Math.min(Math.max(1, Math.floor(currentPage || 1)), safeTotal);

  // If total pages fit comfortably without truncation, return every page number
  const maxVisibleWithoutEllipsis = siblingCount * 2 + 5;
  if (safeTotal <= maxVisibleWithoutEllipsis) {
    return Array.from({ length: safeTotal }, (_, i) => ({
      type: 'page',
      page: i + 1,
    }));
  }

  const leftSibling = Math.max(safeCurrent - siblingCount, 1);
  const rightSibling = Math.min(safeCurrent + siblingCount, safeTotal);

  const showLeftEllipsis = leftSibling > 2;
  const showRightEllipsis = rightSibling < safeTotal - 1;

  const items: PaginationWindowItem[] = [];

  if (!showLeftEllipsis && showRightEllipsis) {
    const leftCount = 3 + 2 * siblingCount;
    for (let p = 1; p <= leftCount; p++) {
      items.push({ type: 'page', page: p });
    }
    items.push({ type: 'ellipsis', key: 'right' });
    items.push({ type: 'page', page: safeTotal });
    return items;
  }

  if (showLeftEllipsis && !showRightEllipsis) {
    const rightCount = 3 + 2 * siblingCount;
    items.push({ type: 'page', page: 1 });
    items.push({ type: 'ellipsis', key: 'left' });
    for (let p = safeTotal - rightCount + 1; p <= safeTotal; p++) {
      items.push({ type: 'page', page: p });
    }
    return items;
  }

  items.push({ type: 'page', page: 1 });
  items.push({ type: 'ellipsis', key: 'left' });
  for (let p = leftSibling; p <= rightSibling; p++) {
    items.push({ type: 'page', page: p });
  }
  items.push({ type: 'ellipsis', key: 'right' });
  items.push({ type: 'page', page: safeTotal });
  return items;
}

function tokenizeQuery(rawQuery: string): string[] {
  return rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Multi-token search across athlete fields:
 * memberId, name, perguruan, address, ttl, validUntil, and No. Urut ("#15" or "15").
 */
export function matchesForkiMemberSearch(
  member: Pick<
    ForkiMember,
    'noUrut' | 'memberId' | 'name' | 'perguruan' | 'address' | 'ttl' | 'validUntil'
  >,
  rawQuery: string
): boolean {
  const tokens = tokenizeQuery(rawQuery);
  if (tokens.length === 0) return true;

  const noUrutStr = member.noUrut > 0 ? String(member.noUrut) : '';
  const hay = [
    member.memberId,
    member.name,
    member.perguruan,
    member.address,
    member.ttl,
    member.validUntil,
    noUrutStr ? `#${noUrutStr}` : '',
    noUrutStr,
  ]
    .join(' ')
    .toLowerCase();

  return tokens.every((token) => {
    if (/^#\d+$/.test(token)) {
      return noUrutStr === token.slice(1);
    }
    return hay.includes(token);
  });
}

/**
 * Multi-token search across certificate/participant fields:
 * barcode, certificateNumber, name, institution, category, award, eventName, organizer.
 */
export function matchesParticipantSearch(
  participant: Pick<
    Participant,
    | 'barcode'
    | 'barcodeKey'
    | 'certificateNumber'
    | 'name'
    | 'institution'
    | 'category'
    | 'award'
    | 'eventName'
    | 'organizer'
  > &
    Partial<Pick<Participant, 'ttl'>>,
  rawQuery: string
): boolean {
  const tokens = tokenizeQuery(rawQuery);
  if (tokens.length === 0) return true;

  const hay = [
    participant.barcode,
    participant.barcodeKey,
    participant.certificateNumber,
    participant.name,
    participant.ttl || '',
    participant.institution,
    participant.category,
    participant.award,
    participant.eventName,
    participant.organizer,
  ]
    .join(' ')
    .toLowerCase();

  return tokens.every((token) => hay.includes(token));
}
