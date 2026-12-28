import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import {
  buildPaginationWindow,
  computePaginationMeta,
  PAGE_SIZE_OPTIONS,
} from '../lib/listPagination';

interface PaginationBarProps {
  currentPage: number;
  pageSize: number;
  totalItems: number;
  itemLabel?: string;
  accent?: 'crimson' | 'navy';
  isLoading?: boolean;
  /** Set false for cursor-only server pagination where unvisited pages cannot be jumped directly */
  supportsDirectPageJump?: boolean;
  /** Fallback flag when totalItems is approximate or cursor-driven */
  hasMoreOverride?: boolean;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({
  currentPage,
  pageSize,
  totalItems,
  itemLabel = 'data',
  accent = 'navy',
  isLoading = false,
  supportsDirectPageJump = true,
  hasMoreOverride,
  onPageChange,
  onPageSizeChange,
}) => {
  const meta = computePaginationMeta(totalItems, currentPage, pageSize);
  const effectiveHasNext =
    typeof hasMoreOverride === 'boolean' ? hasMoreOverride : meta.hasNext;
  const pageWindow = buildPaginationWindow(meta.currentPage, meta.totalPages, 1);

  const [jumpInput, setJumpInput] = useState(String(meta.currentPage));
  useEffect(() => {
    setJumpInput(String(meta.currentPage));
  }, [meta.currentPage]);

  if (totalItems === 0 && !hasMoreOverride) {
    return null;
  }

  const activeBtnClass =
    accent === 'crimson'
      ? 'border-[#7D0606] bg-[#7D0606] text-white shadow-xs'
      : 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-xs';

  const hoverBtnClass =
    accent === 'crimson'
      ? 'hover:border-[#7D0606] hover:bg-[#7D0606]/10 hover:text-[#7D0606]'
      : 'hover:border-[#1E3A5F] hover:bg-[#1E3A5F]/10 hover:text-[#1E3A5F]';

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = parseInt(jumpInput, 10);
    if (!Number.isFinite(target)) return;
    const clamped = Math.min(Math.max(1, target), meta.totalPages);
    setJumpInput(String(clamped));
    if (clamped !== meta.currentPage) {
      onPageChange(clamped);
    }
  };

  return (
    <nav
      aria-label={`Navigasi halaman ${itemLabel}`}
      className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/90 px-3.5 py-3 text-xs text-slate-600 sm:px-4 md:flex-row md:flex-wrap md:items-center md:justify-between"
    >
      {/* Left: Range summary + page size selector */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-start">
        <p className="text-xs text-slate-600">
          Menampilkan{' '}
          <strong className="font-mono text-slate-900 tabular-nums">
            {meta.displayStart.toLocaleString('id-ID')}–{meta.displayEnd.toLocaleString('id-ID')}
          </strong>{' '}
          dari{' '}
          <strong className="font-mono text-slate-900 tabular-nums">
            {meta.totalItems.toLocaleString('id-ID')}
          </strong>{' '}
          {itemLabel}
        </p>

        <div className="flex items-center gap-1.5">
          <label
            htmlFor={`page-size-${itemLabel}`}
            className="text-[11px] font-medium text-slate-500 whitespace-nowrap"
          >
            Per halaman:
          </label>
          <select
            id={`page-size-${itemLabel}`}
            value={meta.pageSize}
            disabled={isLoading}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            aria-label={`Jumlah ${itemLabel} per halaman`}
            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700 focus:border-[#1E3A5F] focus:outline-none disabled:opacity-50"
          >
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Right: Page buttons + optional quick jump */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
        <div className="flex flex-wrap items-center gap-1">
          {supportsDirectPageJump && meta.totalPages > 2 && (
            <button
              type="button"
              onClick={() => onPageChange(1)}
              disabled={!meta.hasPrev || isLoading}
              aria-label="Halaman pertama"
              title="Halaman pertama"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors disabled:pointer-events-none disabled:opacity-40 ${hoverBtnClass}`}
            >
              <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onPageChange(meta.currentPage - 1)}
            disabled={!meta.hasPrev || isLoading}
            aria-label="Halaman sebelumnya"
            className={`inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 transition-colors disabled:pointer-events-none disabled:opacity-40 ${hoverBtnClass}`}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </button>

          {supportsDirectPageJump ? (
            <div className="flex items-center gap-1">
              {pageWindow.map((entry) =>
                entry.type === 'ellipsis' ? (
                  <span
                    key={entry.key}
                    className="px-1 font-mono text-xs text-slate-400 select-none"
                    aria-hidden="true"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={entry.page}
                    type="button"
                    onClick={() => onPageChange(entry.page)}
                    disabled={isLoading}
                    aria-label={`Halaman ${entry.page}`}
                    aria-current={entry.page === meta.currentPage ? 'page' : undefined}
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-md border px-2 font-mono text-xs font-semibold tabular-nums transition-colors disabled:opacity-60 ${
                      entry.page === meta.currentPage
                        ? activeBtnClass
                        : `border-slate-300 bg-white text-slate-700 ${hoverBtnClass}`
                    }`}
                  >
                    {entry.page}
                  </button>
                )
              )}
            </div>
          ) : (
            <span className="px-2 font-mono text-xs font-semibold text-slate-700 tabular-nums">
              Hal {meta.currentPage} / {meta.totalPages}
            </span>
          )}

          <button
            type="button"
            onClick={() => onPageChange(meta.currentPage + 1)}
            disabled={!effectiveHasNext || isLoading}
            aria-label="Halaman berikutnya"
            className={`inline-flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-semibold text-slate-700 transition-colors disabled:pointer-events-none disabled:opacity-40 ${hoverBtnClass}`}
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {supportsDirectPageJump && meta.totalPages > 2 && (
            <button
              type="button"
              onClick={() => onPageChange(meta.totalPages)}
              disabled={!meta.hasNext || isLoading}
              aria-label="Halaman terakhir"
              title="Halaman terakhir"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors disabled:pointer-events-none disabled:opacity-40 ${hoverBtnClass}`}
            >
              <ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {supportsDirectPageJump && meta.totalPages > 5 && (
          <form onSubmit={handleJumpSubmit} className="hidden items-center gap-1.5 sm:inline-flex">
            <label htmlFor={`jump-page-${itemLabel}`} className="text-[11px] text-slate-500">
              Ke hal
            </label>
            <input
              id={`jump-page-${itemLabel}`}
              type="number"
              min={1}
              max={meta.totalPages}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              disabled={isLoading}
              className="h-8 w-14 rounded-md border border-slate-300 bg-white px-2 text-center font-mono text-xs text-slate-800 tabular-nums focus:border-[#1E3A5F] focus:outline-none"
              aria-label={`Lompat ke halaman ${itemLabel}`}
            />
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex h-8 items-center rounded-md border border-slate-300 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              Buka
            </button>
          </form>
        )}
      </div>
    </nav>
  );
};
