import React, { useEffect, useState } from 'react';

const TOAST_MS = 5000;

const CSS = `
@keyframes pdfx-fade { from { opacity: 0 } }
@keyframes pdfx-pop { from { opacity: 0; transform: translateY(16px) scale(.94) } }
@keyframes pdfx-toast { from { opacity: 0; transform: translateY(-16px) scale(.96) } }
@keyframes pdfx-drop { 0%, 100% { transform: translateY(-3px) } 50% { transform: translateY(3px) } }
@keyframes pdfx-spin { to { transform: rotate(360deg) } }
@keyframes pdfx-draw { to { stroke-dashoffset: 0 } }
@keyframes pdfx-shine { from { transform: translateX(-100%) } to { transform: translateX(250%) } }
@keyframes pdfx-timer { to { transform: scaleX(0) } }
.pdfx-fade { animation: pdfx-fade .2s ease-out both }
.pdfx-pop { animation: pdfx-pop .35s cubic-bezier(.2,.9,.3,1.3) both }
.pdfx-toast { animation: pdfx-toast .4s cubic-bezier(.2,.9,.3,1.3) both }
.pdfx-drop { animation: pdfx-drop 1.1s ease-in-out infinite }
.pdfx-spin { animation: pdfx-spin 1.1s linear infinite }
.pdfx-check { stroke-dasharray: 24; stroke-dashoffset: 24; animation: pdfx-draw .45s .15s ease-out forwards }
.pdfx-shine { animation: pdfx-shine 1.3s ease-in-out infinite }
.pdfx-timer { transform-origin: left; animation: pdfx-timer ${TOAST_MS}ms linear forwards }
@media (prefers-reduced-motion: reduce) {
  .pdfx-fade, .pdfx-pop, .pdfx-toast, .pdfx-drop, .pdfx-spin, .pdfx-timer { animation: none }
  .pdfx-check { animation: none; stroke-dashoffset: 0 }
  .pdfx-shine { display: none }
}`;

const Check = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="pdfx-check" d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);

/* The screen shown while the resume PDF is made. `step` comes from the download code:
   done  = percent actually reached,
   limit = how far the bar may creep while that step is still working,
   label = what is happening now. */
const PdfProgressOverlay = ({ step, accent = '#1e3a8a' }) => {
  const { done = 0, limit = 0, label = '' } = step || {};
  const [shown, setShown] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setShown((v) => (v < done
        ? Math.min(done, v + Math.max(1, (done - v) * 0.4))
        : v + Math.max(0, limit - v) * 0.02)); // never moves backwards
    }, 100);
    return () => clearInterval(id);
  }, [done, limit]);

  const percent = Math.floor(shown);
  const finished = done >= 100;

  return (
    <div
      className="pdfx-fade fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-md cursor-wait px-6"
      onClick={(e) => e.stopPropagation()}
      aria-busy={!finished}
    >
      <style>{CSS}</style>
      <div className="pdfx-pop w-full max-w-[22rem] rounded-3xl bg-white p-7 text-center shadow-2xl">
        <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
          {finished ? (
            <span className="pdfx-pop flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 text-white">
              <Check className="h-10 w-10" />
            </span>
          ) : (
            <>
              <svg className="pdfx-spin absolute inset-0" viewBox="0 0 80 80" fill="none" aria-hidden="true">
                <circle cx="40" cy="40" r="37" stroke="#e2e8f0" strokeWidth="4" />
                <circle cx="40" cy="40" r="37" stroke={accent} strokeWidth="4" strokeLinecap="round" strokeDasharray="60 233" />
              </svg>
              <svg className="pdfx-drop h-8 w-8" viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 4v11m0 0l-5-5m5 5l5-5M5 20h14" />
              </svg>
            </>
          )}
        </div>
        <p className="mt-5 text-lg font-semibold text-slate-900">{finished ? 'Your PDF is ready' : 'Preparing your PDF'}</p>
        <p role="status" className="mt-1 text-[13px] text-slate-500">{label}</p>
        <div
          role="progressbar"
          aria-label="Preparing your PDF"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-5 h-2.5 overflow-hidden rounded-full bg-slate-100"
        >
          <div
            className="relative h-full overflow-hidden rounded-full transition-[width] duration-150 ease-linear"
            style={{ width: `${shown}%`, backgroundColor: finished ? '#10b981' : accent }}
          >
            {!finished && <span className="pdfx-shine absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/50 to-transparent" />}
          </div>
        </div>
        <p className="mt-2 text-right text-sm font-semibold tabular-nums text-slate-700">{percent}%</p>
      </div>
    </div>
  );
};

export const PdfSuccessToast = ({ fileName, onClose }) => {
  useEffect(() => {
    const id = setTimeout(onClose, TOAST_MS);
    return () => clearTimeout(id);
  }, [onClose]);

  return (
    <div className="fixed inset-x-4 top-4 z-[110] flex justify-center sm:left-auto sm:right-5" onClick={(e) => e.stopPropagation()}>
      <style>{CSS}</style>
      <div role="status" className="pdfx-toast relative flex w-full max-w-sm items-center gap-3 overflow-hidden rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-900/10 sm:w-80">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
          <Check className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">Your resume is ready</p>
          <p className="truncate text-xs text-slate-500">{fileName}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Dismiss" className="rounded-full px-2 text-xl leading-none text-slate-400 hover:text-slate-700">×</button>
        <span className="pdfx-timer absolute inset-x-0 bottom-0 h-1 bg-emerald-500" />
      </div>
    </div>
  );
};

export default PdfProgressOverlay;
