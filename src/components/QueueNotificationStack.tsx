import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Printer, X } from 'lucide-react';
import {
  QUEUE_TOAST_DURATION_MS,
  type QueueNotificationItem,
} from '../lib/queueToastUtils';

interface QueueNotificationStackProps {
  items: QueueNotificationItem[];
  onDismiss: (id: string) => void;
  onOpenQueue: (item: QueueNotificationItem) => void;
  onPrintNow?: (item: QueueNotificationItem) => void;
}

interface SingleToastProps {
  item: QueueNotificationItem;
  onDismiss: (id: string) => void;
  onOpenQueue: (item: QueueNotificationItem) => void;
  onPrintNow?: (item: QueueNotificationItem) => void;
}

const QueueToastCard: React.FC<SingleToastProps> = ({
  item,
  onDismiss,
  onOpenQueue,
  onPrintNow,
}) => {
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(100);
  const remainingRef = useRef<number>(QUEUE_TOAST_DURATION_MS);
  const lastTickRef = useRef<number>(Date.now());

  useEffect(() => {
    remainingRef.current = QUEUE_TOAST_DURATION_MS;
    lastTickRef.current = Date.now();
    setProgress(100);
  }, [item.id]);

  useEffect(() => {
    if (paused) return;
    lastTickRef.current = Date.now();
    const interval = window.setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastTickRef.current;
      lastTickRef.current = now;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
      const pct = (remainingRef.current / QUEUE_TOAST_DURATION_MS) * 100;
      setProgress(pct);
      if (remainingRef.current <= 0) {
        window.clearInterval(interval);
        onDismiss(item.id);
      }
    }, 80);

    return () => window.clearInterval(interval);
  }, [paused, item.id, onDismiss]);

  return (
    <motion.article
      layout
      initial={{ opacity: 0, x: 48, scale: 0.94 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: 48, scale: 0.94 }}
      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      role="status"
      aria-live="polite"
      className="no-print pointer-events-auto relative overflow-hidden rounded-2xl border border-white/15 bg-[#0F1114]/95 text-white shadow-2xl shadow-black/35 backdrop-blur-md"
    >
      {/* Subtle top-left accent bar */}
      <div
        className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-emerald-400 via-[#EAB308] to-amber-500"
        aria-hidden="true"
      />

      <div className="p-4 pl-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              Permintaan Cetak Baru
            </span>
            <span className="font-mono text-[10px] text-neutral-400 tabular-nums">
              · {item.timeLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onDismiss(item.id)}
            aria-label={`Tutup notifikasi ${item.name}`}
            className="shrink-0 rounded-lg p-1 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-2.5 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAB308]/15 text-[#EAB308] ring-1 ring-[#EAB308]/30">
            <Printer className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] leading-snug text-neutral-200">
              <strong className="font-bold text-white">{item.name}</strong>{' '}
              ingin mencetak sertifikat.
            </p>
            {(item.detailLine || item.certificateCode) && (
              <div className="mt-1 space-y-0.5">
                {item.detailLine && (
                  <p className="truncate text-[11px] text-neutral-400">{item.detailLine}</p>
                )}
                {item.certificateCode && (
                  <p className="truncate font-mono text-[10px] text-[#EAB308]/90 tabular-nums">
                    {item.certificateCode}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="mt-3.5 flex items-center gap-2">
          {onPrintNow ? (
            <button
              type="button"
              onClick={() => onPrintNow(item)}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#EAB308] px-3 text-xs font-bold text-[#0F1114] transition-colors hover:bg-[#FACC15]"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Siapkan Cetak
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onOpenQueue(item)}
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
              onPrintNow
                ? 'border border-white/15 bg-white/10 text-white hover:bg-white/20'
                : 'flex-1 bg-[#EAB308] font-bold text-[#0F1114] hover:bg-[#FACC15]'
            }`}
          >
            Buka Antrian
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Auto-dismiss progress bar (pauses on hover) */}
      <div className="h-1 w-full bg-white/10" aria-hidden="true">
        <div
          className={`h-full transition-[width] duration-75 ease-linear ${
            paused ? 'bg-amber-300/60' : 'bg-gradient-to-r from-emerald-400 to-[#EAB308]'
          }`}
          style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
        />
      </div>
    </motion.article>
  );
};

export const QueueNotificationStack: React.FC<QueueNotificationStackProps> = ({
  items,
  onDismiss,
  onOpenQueue,
  onPrintNow,
}) => {
  if (items.length === 0) return null;

  return (
    <aside
      aria-label="Notifikasi antrian cetak baru"
      className="no-print pointer-events-none fixed left-4 right-4 top-4 z-[70] flex flex-col gap-3 sm:left-auto sm:right-5 sm:top-5 sm:w-[390px]"
    >
      <AnimatePresence initial={false} mode="popLayout">
        {items.map((item) => (
          <QueueToastCard
            key={item.id}
            item={item}
            onDismiss={onDismiss}
            onOpenQueue={onOpenQueue}
            onPrintNow={onPrintNow}
          />
        ))}
      </AnimatePresence>
    </aside>
  );
};
