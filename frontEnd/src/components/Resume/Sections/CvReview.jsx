import React, { useMemo, useState } from 'react';
import { COUNTRY_CHOICES, reviewCv } from './cvVerdict';

/*
  CV review: a verdict on the CV as it is written right now, with a score out of 10, what already works, what to fix in order of
  impact, and the small clean-ups. The judging is in cvVerdict.js; this is the screen.

    <CvReview data step onGoToStep ats onOpenAts />

    data        the resume data. The review is worked out again every time it changes, so it follows the person as they write.
    ats         the ATS match result for the job the person is targeting (scoreMatch), or null when there is none (no job target, or not
                Premium). With it the verdict agrees with the ATS score: it is held under the ATS band, the second line says what the ATS
                score is, and a finding sends the person to it. Without it the review is exactly as before.
    onOpenAts   () => void: opens the ATS score (the Job match panel). Without it the ATS finding has no button.
    step        the builder step that is open (0 Heading ... 4 Summary, 5 Finalize). On the last step the review is open; on the
                others it is a single line that opens when tapped, and it stays out of the way until there is enough to judge.
    onGoToStep  (stepIndex): opens the step where a finding is fixed.

  (File names: this is CvReview.jsx and the judging is cvVerdict.js, so no two names differ only by capitals. That would collide
  on Windows and macOS, which ignore case in file names.)

  Which country the job is in matters (an NQF level means something in South Africa and nothing in the UK; a date of birth is
  normal on a German CV and not on an American one). The review reads it from the job the person saved, else guesses it from
  their address, and says which. They can pick the country themselves; that choice holds for the session.

  It never changes the CV. "Ignore" hides one finding for this session (and stops it costing points); "Show hidden" brings them back.
*/

const FINAL_STEP = 5;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9856b]/60';

// Ignored for this session, across steps (the panel is remounted on each step).
const ignored = new Set();
let chosenCountry = ''; // '' = let the review work it out; otherwise a code from COUNTRY_CHOICES

const Chevron = ({ open }) => (
  <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 6l6 6-6 6" />
  </svg>
);

const Tick = () => (
  <svg viewBox="0 0 24 24" className="mt-[3px] h-4 w-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.2 4.2L19 7" />
  </svg>
);

const IMPACT = {
  high: { label: 'High impact', className: 'bg-[#a85a43] text-white' }, // a deeper terracotta than the brand one: white on #d9856b is under 3:1
  medium: { label: 'Medium impact', className: 'bg-[#fff6f2] text-[#a85a43] ring-1 ring-[#e6b8a7]' },
  low: { label: 'Small', className: 'bg-white text-slate-500 ring-1 ring-slate-300' },
};

const ScoreBadge = ({ score }) => (
  <span
    className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-[6px] leading-none ${
      score >= 8 ? 'bg-slate-900 text-white' : score >= 6 ? 'bg-[#a85a43] text-white' : 'bg-[#fff6f2] text-[#a85a43] ring-1 ring-[#e6b8a7]'
    }`}
    aria-hidden="true"
  >
    <span className="text-[19px] font-bold tabular-nums">{score}</span>
    <span className="mt-0.5 text-[10px] font-semibold opacity-80">/ 10</span>
  </span>
);

// Which country the advice was judged for, why, and a way to change it.
function CountryLine({ country, chosen, onChoose }) {
  const sentence =
    country.source === 'chosen'
      ? `Judged for ${country.label}, as you chose.`
      : country.source === 'job'
        ? `Judged for ${country.label}, where your target job is.`
        : country.source === 'cv'
          ? `Judged for ${country.label}, guessed from your address. Applying somewhere else? Choose the country.`
          : 'The country of the job is not known, so advice that depends on it is left out or kept general.';
  const guess = country.source === 'cv' || country.source === 'none';
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 sm:px-5">
      <p className={`min-w-0 flex-1 basis-56 text-[12.5px] leading-snug ${guess ? 'font-medium text-[#a85a43]' : 'text-slate-600'}`}>{sentence}</p>
      <label className="flex items-center gap-2 text-[12.5px] font-medium text-slate-600">
        Job country
        <select
          value={chosen}
          onChange={(e) => onChoose(e.target.value)}
          className={`rounded-[5px] bg-white px-2.5 py-2 text-[13px] text-slate-800 ring-1 ring-slate-300 transition-colors hover:bg-slate-50 ${FOCUS}`}
        >
          <option value="">Automatic</option>
          {COUNTRY_CHOICES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Finding({ item, number, step, onGoToStep, onIgnore, onOpenAts }) {
  const impact = IMPACT[item.impact];
  return (
    <li className="px-4 py-4 sm:px-5">
      <div className="flex gap-3">
        {number !== null && <span className="mt-0.5 w-5 shrink-0 text-right text-[13px] font-bold tabular-nums text-slate-400" aria-hidden="true">{number}.</span>}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="break-words text-[14px] font-semibold leading-snug text-slate-900">{item.title}</p>
            <span className={`rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold ${impact.className}`}>{impact.label}</span>
          </div>
          <p className="mt-1.5 break-words text-[13px] leading-relaxed text-slate-600">{item.body}</p>
          <p className="mt-2 break-words text-[13px] leading-relaxed text-slate-800">
            <span className="font-semibold">What to do: </span>
            {item.fix}
          </p>

          {item.examples && item.examples.length > 0 && (
            <ul className="mt-3 space-y-2 rounded-[6px] bg-slate-50 px-3 py-2.5">
              {item.examples.map((example) => (
                <li key={example.line} className="text-[12.5px] leading-snug text-slate-600">
                  <span className="break-words text-slate-800">“{example.line}”</span>
                  <span className="mt-0.5 block text-slate-500">{example.ask}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {item.action === 'ats' && onOpenAts && (
              <button
                type="button"
                onClick={onOpenAts}
                className={`rounded-[5px] bg-slate-900 px-3 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-slate-700 ${FOCUS}`}
              >
                Open ATS score
              </button>
            )}
            {item.action !== 'ats' && onGoToStep && item.step !== step && (
              <button
                type="button"
                onClick={() => onGoToStep(item.step)}
                className={`rounded-[5px] bg-white px-3 py-2 text-[13px] font-semibold text-slate-700 ring-1 ring-slate-300 transition-colors hover:bg-slate-50 ${FOCUS}`}
              >
                Open {item.where.replace(' step', '')}
              </button>
            )}
            {item.action !== 'ats' && item.step === step && <span className="text-[12px] font-medium text-slate-500">You are on the right step.</span>}
            {!item.noIgnore && (
              <button type="button" onClick={() => onIgnore(item.id)} className={`rounded-[5px] px-2.5 py-2 text-[13px] font-medium text-slate-500 transition-colors hover:text-slate-800 ${FOCUS}`}>
                Ignore
              </button>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

export default function CvReview({ data, step, onGoToStep, ats = null, onOpenAts }) {
  const [version, setVersion] = useState(0); // re-render after an ignore
  const [open, setOpen] = useState(null); // null = open on the last step, closed elsewhere
  const onFinal = step === FINAL_STEP;

  const review = useMemo(() => reviewCv(data, { ignore: [...ignored], country: chosenCountry || undefined, ats }), [data, ats, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const hidden = ignored.size;

  const ignore = (id) => {
    ignored.add(id);
    setVersion((n) => n + 1);
  };
  const restore = () => {
    ignored.clear();
    setVersion((n) => n + 1);
  };
  const chooseCountry = (code) => {
    chosenCountry = code;
    setVersion((n) => n + 1);
  };

  // Not enough written to judge: say nothing while the person is still on the first steps, and say what to add on the last.
  if (!review.ready) {
    if (!onFinal) return null;
    return (
      <section className="mb-4 rounded-2xl border border-slate-200 bg-white px-4 py-4 sm:px-5" aria-label="CV review">
        <p className="text-[14.5px] font-semibold text-slate-900">{review.headline}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-600">Write a little more and the review starts. It needs at least two of these:</p>
        <ul className="mt-2 space-y-1.5">
          {review.missing.map((line) => (
            <li key={line} className="flex gap-2.5 text-[13px] text-slate-700">
              <span className="mt-[7px] inline-block h-[7px] w-[7px] shrink-0 border border-slate-400" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const expanded = open === null ? onFinal : open;
  // The ATS finding is counted apart: "nothing to fix" is about the writing, and the ATS score has its own sentence.
  const toFix = review.fixes.filter((f) => f.action !== 'ats').length;
  const writing = toFix === 0 ? 'Nothing important to fix' : `${toFix} ${toFix === 1 ? 'thing' : 'things'} to fix${review.cleanups.length ? `, ${review.cleanups.length} small` : ''}`;
  const summary = review.advice ? `${writing}${toFix === 0 ? ' in the writing' : ''}. ${review.advice}` : toFix === 0 ? `${writing}.` : writing;

  return (
    <section className={`mb-4 overflow-hidden rounded-2xl border ${review.fixes.some((f) => f.impact === 'high') ? 'border-[#e6b8a7] bg-[#fff6f2]' : 'border-slate-200 bg-white'}`} aria-label="CV review">
      <button type="button" onClick={() => setOpen(!expanded)} aria-expanded={expanded} className={`flex w-full items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left sm:px-5 ${FOCUS}`}>
        <ScoreBadge score={review.score} />
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[14.5px] font-semibold leading-snug text-slate-900">{review.headline}</span>
          <span className="mt-0.5 block text-[12.5px] leading-snug text-slate-600">{summary}</span>
        </span>
        <Chevron open={expanded} />
      </button>

      {expanded && (
        <div className="border-t border-[#f0d3c7]/70 bg-white">
          <p className="px-4 pt-3 text-[12px] leading-snug text-slate-500 sm:px-5">{review.note}</p>
          <CountryLine country={review.country} chosen={chosenCountry} onChoose={chooseCountry} />

          {review.works.length > 0 && (
            <div className="px-4 pb-1 pt-4 sm:px-5">
              <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">What works</h3>
              <ul className="mt-2.5 space-y-2">
                {review.works.map((line) => (
                  <li key={line} className="flex gap-2.5 text-[13px] leading-relaxed text-slate-700">
                    <Tick />
                    <span className="min-w-0 break-words">{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {review.fixes.length > 0 && (
            <div className="pt-4">
              <h3 className="px-4 text-[11px] font-bold uppercase tracking-wide text-slate-500 sm:px-5">What to fix, in order of impact</h3>
              <ol className="mt-1 divide-y divide-slate-100">
                {review.fixes.map((item, i) => (
                  <Finding key={item.id} item={item} number={i + 1} step={step} onGoToStep={onGoToStep} onIgnore={ignore} onOpenAts={onOpenAts} />
                ))}
              </ol>
            </div>
          )}

          {review.cleanups.length > 0 && (
            <div className="border-t border-slate-100 pt-4">
              <h3 className="px-4 text-[11px] font-bold uppercase tracking-wide text-slate-500 sm:px-5">Small clean-ups</h3>
              <ul className="mt-1 divide-y divide-slate-100">
                {review.cleanups.map((item) => (
                  <Finding key={item.id} item={item} number={null} step={step} onGoToStep={onGoToStep} onIgnore={ignore} onOpenAts={onOpenAts} />
                ))}
              </ul>
            </div>
          )}

          {hidden > 0 && (
            <div className="border-t border-slate-100 px-4 py-3 sm:px-5">
              <button type="button" onClick={restore} className={`rounded-[5px] text-[13px] font-medium text-slate-500 underline-offset-2 transition-colors hover:text-slate-800 hover:underline ${FOCUS}`}>
                Show {hidden} hidden {hidden === 1 ? 'item' : 'items'}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
