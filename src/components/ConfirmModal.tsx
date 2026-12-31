import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import type { ConfirmDialogState } from '../types';
import { matchesConfirmationKeyword } from '../lib/selectionUtils';

interface ConfirmModalProps {
  state: ConfirmDialogState;
  onClose: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({ state, onClose }) => {
  const [isBusy, setIsBusy] = useState(false);
  const [typedText, setTypedText] = useState('');

  useEffect(() => {
    setTypedText('');
  }, [state.isOpen, state.title, state.requireText]);

  useEffect(() => {
    if (!state.isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.isOpen, isBusy, onClose]);

  if (!state.isOpen) return null;

  const isDanger = state.tone === 'danger';
  const requiredKeyword = state.requireText?.trim() || '';
  const isKeywordSatisfied = matchesConfirmationKeyword(typedText, requiredKeyword);

  const handleConfirm = async () => {
    if (!isKeywordSatisfied) return;
    setIsBusy(true);
    try {
      await state.onConfirm();
      onClose();
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px] no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                isDanger ? 'bg-red-50 text-red-700' : 'bg-[#1E3A5F]/10 text-[#1E3A5F]'
              }`}
            >
              {isDanger ? (
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2
                id="confirm-modal-title"
                className="text-base font-semibold leading-snug text-slate-900"
              >
                {state.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{state.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
            aria-label="Tutup dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {state.details && state.details.length > 0 && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
            <ul className="space-y-1">
              {state.details.map((line, i) => (
                <li key={i} className="leading-relaxed">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        )}

        {requiredKeyword && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50/70 p-3">
            <label
              htmlFor="confirm-modal-keyword"
              className="block text-xs font-semibold text-red-900"
            >
              {state.requireTextLabel ||
                `Ketik "${requiredKeyword.toUpperCase()}" untuk mengonfirmasi:`}
            </label>
            <input
              id="confirm-modal-keyword"
              type="text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              disabled={isBusy}
              autoFocus
              placeholder={requiredKeyword.toUpperCase()}
              autoComplete="off"
              className="mt-2 h-10 w-full rounded-lg border border-red-300 bg-white px-3 font-mono text-sm font-semibold uppercase tracking-wide text-slate-900 placeholder:text-red-300 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-200 disabled:opacity-60"
            />
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {state.cancelLabel || 'Batal'}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isBusy || !isKeywordSatisfied}
            className={`inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 ${
              isDanger
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-[#1E3A5F] hover:bg-[#162C49]'
            }`}
          >
            {isBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
