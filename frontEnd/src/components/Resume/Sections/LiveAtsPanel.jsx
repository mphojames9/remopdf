import { useEffect, useState } from 'react';
import { analyzeBuilder, diffAnalysis } from '../../../utils/liveAts';

/*
  Live ATS score: the checker's score out of 100, kept up to date while the person writes.

    <LiveAtsPanel data template hiddenSections step onGoToStep />

    data            the resume data. It is scored again about a third of a second after the last keystroke.
    template        the selected template id. A two-column template holds the score at 84, as the free checker does.
    hiddenSections  sections the person removed from the resume; they are left out of the text that is scored.
    step            the open builder step (0 Heading ... 5 Finalize). The panel is open on the last step, one line elsewhere.
    onGoToStep      (stepIndex) opens the step where a fix is made.

  The scoring is utils/atsChecker.js (the same rules as /ats-score-checker), reached through utils/liveAts.js. Nothing is
  uploaded. This panel is read-only: it never changes the resume.

  Under the score are the fixes still open (with the points each could add) and a feed of what the last edits did:
  "+3 One date format" when a fix lands, "-2 Numbers in your achievements" when an edit undoes one.
*/

const FINAL_STEP = 5;
const DELAY_MS = 350;
const FEED_MAX = 8;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9856b]/60';

// Which builder step fixes each area of the score.
const STEP_FOR = { contact: 0, sections: 1, dates: 1, results: 1, verbs: 1, skills: 3, keywords: 3, title: 4, wording: 4, readable: 5, length: 5 };
// The sections fix names the heading that is missing, so it opens the step that adds it.
const stepFor = (fix) => {
  if (fix.id === 'sections') return /education/i.test(fix.text) ? 2 : /skills/i.test(fix.text) ? 3 : /summary|top/i.test(fix.text) ? 4 : 1;
  return STEP_FOR[fix.id];
};
const STEP_NAME = ['Heading', 'Work history', 'Education', 'Skills', 'Summary', 'Finalize'];

const Chevron = ({ open }) => (
  <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function Badge({ score }) {
  const tone = score >= 85 ? 'bg-slate-900 text-white' : score >= 65 ? 'bg-[#a85a43] text-white' : 'bg-[#fff6f2] text-[#a85a43] ring-1 ring-[#e6b8a7]';
  return (
    <span className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-[6px] leading-none ${tone}`} aria-hidden="true">
      <span className="text-[19px] font-bold tabular-nums">{score}</span>
      <span className="mt-0.5 text-[10px] font-semibold opacity-80">/ 100</span>
    </span>
  );
}

const run = (data, template, hiddenSections) => {
  try {
    return { result: analyzeBuilder({ data, template, hiddenSections }), data, template, hiddenSections };
  } catch {
    return null; // a scoring problem must never break writing: the last result stays on screen
  }
};

export default function LiveAtsPanel({ data, template, hiddenSections, step, onGoToStep }) {
  // One state object: the latest scored run (and what it was scored from) and the feed of what edits did, newest first.
  const [state, setState] = useState(() => ({ shown: run(data, template, hiddenSections), feed: [] }));
  const [open, setOpen] = useState(null); // null = open on the last step, one line elsewhere

  // Score again a moment after the last change, so scoring never gets in the way of the keyboard.
  useEffect(() => {
    const t = setTimeout(() => {
      const next = run(data, template, hiddenSections);
      if (!next) return;
      setState((cur) => {
        const before = cur.shown && cur.shown.result;
        const after = next.result;
        if (!before || !before.readable || !after.readable || (before.score === after.score && before.text === after.text)) return { shown: next, feed: cur.feed };
        const items = diffAnalysis(before, after);
        if (!items.length && before.score === after.score) return { shown: next, feed: cur.feed };
        const entry = { key: `${Date.now()}-${cur.feed.length}`, at: Date.now(), from: before.score, to: after.score, items };
        return { shown: next, feed: [entry, ...cur.feed].slice(0, FEED_MAX) };
      });
    }, DELAY_MS);
    return () => clearTimeout(t);
  }, [data, template, hiddenSections]);

  const result = state.shown && state.shown.result;
  const feed = state.feed;
  // Busy while what is on screen was scored from older data than what the person has now.
  const busy = !state.shown || state.shown.data !== data || state.shown.template !== template || state.shown.hiddenSections !== hiddenSections;
  const onFinal = step === FINAL_STEP;
  const expanded = open === null ? onFinal : open;
  const latest = feed[0];
  const move = latest ? latest.to - latest.from : 0;
  const headline = result && result.readable ? `ATS score: ${result.label}` : '';

  if (!result) return null;

  if (!result.readable) {
    if (!onFinal) return null;
    return (
      <section className="mb-4 rounded-2xl border border-slate-200 bg-white px-4 py-4 sm:px-5" aria-label="Live ATS score">
        <p className="text-[14.5px] font-semibold text-slate-900">Live ATS score</p>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-600">It starts as soon as there is something to read: your name and contact details, a job and a few lines about it.</p>
      </section>
    );
  }

  const gainable = result.fixFirst.reduce((n, f) => n + f.gain, 0);
  const summary = result.fixFirst.length === 0 ? 'Nothing important left to fix.' : `${result.fixFirst.length} ${result.fixFirst.length === 1 ? 'fix' : 'fixes'} to go, up to +${gainable} points.`;

  return (
    <section className="mb-4 overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Live ATS score">
      <button type="button" onClick={() => setOpen(!expanded)} aria-expanded={expanded} className={`flex w-full items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left sm:px-5 ${FOCUS}`}>
        <Badge score={result.score} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="break-words text-[14.5px] font-semibold leading-snug text-slate-900">{headline}</span>
            {move !== 0 && (
              <span className={`rounded-[4px] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${move > 0 ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-[#fff6f2] text-[#a85a43] ring-1 ring-[#e6b8a7]'}`}>{signed(move)} since your last edit</span>
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] leading-snug text-slate-600">
            <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${busy ? 'bg-[#d9856b]' : 'bg-emerald-500'}`} aria-hidden="true" />
            {busy ? 'Checking…' : summary}
          </span>
        </span>
        <Chevron open={expanded} />
      </button>
      <span className="sr-only" role="status" aria-live="polite">{busy ? '' : `ATS score ${result.score} out of 100${move ? `, ${move > 0 ? 'up' : 'down'} ${Math.abs(move)}` : ''}`}</span>

      {expanded && (
        <div className="border-t border-slate-100">
          <p className="px-4 pt-3 text-[12px] leading-snug text-slate-500 sm:px-5">
            {result.mode === 'job' ? 'Scored against the job you are targeting, on this device.' : 'Scored on its own, on this device. Add a job target to check keywords too.'} Every employer’s system is different, so treat it as a guide.
          </p>

          {result.capped === 'columns' && (
            <p className="mx-4 mt-3 rounded-[6px] bg-[#fff6f2] px-3 py-2.5 text-[13px] leading-relaxed text-[#8a4632] sm:mx-5">
              This template uses two columns, which holds the score at 84. Many ATS read across a row or skip a column. A one-column template lifts it.
            </p>
          )}

          {result.fixFirst.length > 0 && (
            <div className="pt-4">
              <h3 className="px-4 text-[13px] font-semibold text-slate-900 sm:px-5">Fix these first</h3>
              <ol className="mt-1 divide-y divide-slate-100">
                {result.fixFirst.map((f, i) => {
                  const target = stepFor(f);
                  return (
                    <li key={f.id} className="flex gap-3 px-4 py-3 sm:px-5">
                      <span className="mt-0.5 w-5 shrink-0 text-right text-[13px] font-bold tabular-nums text-slate-400" aria-hidden="true">{i + 1}.</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="break-words text-[14px] font-semibold leading-snug text-slate-900">{f.label}</p>
                          <span className="rounded-[4px] bg-[#fff6f2] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#a85a43] ring-1 ring-[#e6b8a7]">up to +{f.gain}</span>
                        </div>
                        <p className="mt-1 break-words text-[13px] leading-relaxed text-slate-600">{f.text}</p>
                        {onGoToStep && target !== undefined && target !== step && (
                          <button type="button" onClick={() => onGoToStep(target)} className={`mt-2 rounded-[5px] bg-white px-3 py-2 text-[13px] font-semibold text-slate-700 ring-1 ring-slate-300 transition-colors hover:bg-slate-50 ${FOCUS}`}>
                            Open {STEP_NAME[target]}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {result.mode === 'job' && result.keywords && result.keywords.missing.length > 0 && (
            <p className="border-t border-slate-100 px-4 py-3 text-[13px] leading-relaxed text-slate-600 sm:px-5">
              <span className="font-semibold text-slate-800">Job keywords not on your resume yet: </span>
              {result.keywords.missing.slice(0, 6).map((k) => k.term).join(', ')}. Add the ones you genuinely have.
            </p>
          )}

          <div className="border-t border-slate-100 pt-4">
            <h3 className="px-4 text-[13px] font-semibold text-slate-900 sm:px-5">What your edits did</h3>
            {feed.length === 0 ? (
              <p className="px-4 pb-4 pt-1.5 text-[13px] leading-relaxed text-slate-500 sm:px-5">Change something and the effect shows here, a moment after you stop typing.</p>
            ) : (
              <ul className="mt-1 divide-y divide-slate-100">
                {feed.map((entry) => (
                  <li key={entry.key} className="px-4 py-2.5 sm:px-5">
                    <p className="flex items-baseline justify-between gap-3 text-[13px] text-slate-800">
                      <span className="font-semibold tabular-nums">{entry.from} → {entry.to}{entry.to !== entry.from && <span className={entry.to > entry.from ? ' text-emerald-700' : ' text-[#a85a43]'}> ({signed(entry.to - entry.from)})</span>}</span>
                      <span className="text-[11.5px] tabular-nums text-slate-400">{clock(entry.at)}</span>
                    </p>
                    {entry.items.map((item) => (
                      <p key={item.id} className="mt-1 break-words text-[12.5px] leading-snug text-slate-600">
                        <span className={`font-semibold tabular-nums ${item.kind === 'fixed' ? 'text-emerald-700' : 'text-[#a85a43]'}`}>{signed(item.delta)}</span> {item.label}
                        <span className="text-slate-500">: {item.text}</span>
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {result.strengths.length > 0 && (
            <p className="border-t border-slate-100 px-4 py-3 text-[12.5px] leading-relaxed text-slate-500 sm:px-5">
              <span className="font-semibold text-slate-700">Already solid: </span>
              {result.strengths.join(', ')}.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
