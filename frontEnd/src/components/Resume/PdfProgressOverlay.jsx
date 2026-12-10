import React, { useEffect, useState } from 'react';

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

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 backdrop-blur-sm cursor-wait px-6"
      onClick={(e) => e.stopPropagation()}
      aria-busy="true"
    >
      <div className="w-full max-w-[22rem] rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-baseline justify-between gap-4">
          <p className="text-[16px] font-semibold text-slate-900">Preparing your PDF</p>
          <p className="text-[15px] font-semibold tabular-nums text-slate-900">{percent}%</p>
        </div>
        <div
          role="progressbar"
          aria-label="Preparing your PDF"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-200"
        >
          <div
            className="h-full rounded-full transition-[width] duration-150 ease-linear"
            style={{ width: `${shown}%`, backgroundColor: accent }}
          />
        </div>
        <p role="status" className="mt-3 text-[13px] text-slate-500">{label}</p>
      </div>
    </div>
  );
};

export default PdfProgressOverlay;
