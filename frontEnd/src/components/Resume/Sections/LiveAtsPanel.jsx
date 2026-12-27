import { useEffect, useState } from 'react';
import { analyzeBuilder, diffAnalysis } from '../../../utils/liveAts';
import { loadSpeller } from '../../../utils/resumeErrors';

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


const Tick = ({ ok }) =>
  ok >= 1 ? (
    <svg viewBox="0 0 24 24" className="mt-[3px] h-4 w-4 shrink-0 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-label="Passed" role="img"><path d="M5 12.5l4.2 4.2L19 7" /></svg>
  ) : (
    <svg viewBox="0 0 24 24" className={`mt-[3px] h-4 w-4 shrink-0 ${ok > 0 ? 'text-amber-600' : 'text-[#a85a43]'}`} fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-label={ok > 0 ? 'Partly' : 'Needs work'} role="img"><path d="M6 6l12 12M18 6L6 18" /></svg>
  );

const SectionTitle = ({ children, note }) => (
  <div className="px-4 sm:px-5">
    <h3 className="text-[13px] font-semibold text-slate-900">{children}</h3>
    {note && <p className="mt-0.5 text-[12px] leading-snug text-slate-500">{note}</p>}
  </div>
);

// One area of the score (Contact details, Dates ...): points earned of its weight, and every check inside it.
function Area({ part, jumpTo, step, onGoToStep }) {
  const earned = Math.round(part.value * part.weight * 10) / 10;
  const pct = Math.round(Math.max(0, Math.min(1, part.value)) * 100);
  const target = STEP_FOR[part.id];
  const open = part.value < 0.85; // the areas that cost points start open
  return (
    <details className="group border-t border-slate-100 first:border-t-0" open={open}>
      <summary className={`flex cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-5 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
        <span className="transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none"><Chevron open={false} /></span>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[13.5px] font-semibold leading-snug text-slate-900">{part.label}</span>
          <span className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <span className={`block h-full rounded-full ${pct >= 85 ? 'bg-emerald-500' : pct >= 50 ? 'bg-amber-500' : 'bg-[#d9856b]'}`} style={{ width: `${pct}%` }} />
          </span>
        </span>
        <span className="shrink-0 text-[12.5px] font-semibold tabular-nums text-slate-700">{part.penalty ? `−${part.penalty}` : <>{earned} <span className="font-normal text-slate-400">of {part.weight}</span></>}</span>
      </summary>
      <ul className="space-y-3 px-4 pb-4 pl-[3.1rem] pr-4 sm:pr-5">
        {part.checks.map((c) => (
          <li key={c.id} className="flex gap-2.5">
            <Tick ok={c.ok} />
            <div className="min-w-0 flex-1">
              <p className="break-words text-[13px] font-medium leading-snug text-slate-900">{c.label}</p>
              <p className="mt-0.5 break-words text-[12.5px] leading-snug text-slate-600">{c.detail}</p>
              {c.ok < 1 && <p className="mt-1 break-words text-[12.5px] leading-relaxed text-slate-800"><span className="font-semibold">What to do: </span>{c.fix}</p>}
            </div>
          </li>
        ))}
        {part.value < 1 && onGoToStep && target !== undefined && target !== step && (
          <li><button type="button" onClick={() => jumpTo(target)} className={`rounded-[5px] bg-white px-3 py-2 text-[13px] font-semibold text-slate-700 ring-1 ring-slate-300 transition-colors hover:bg-slate-50 ${FOCUS}`}>Open {STEP_NAME[target]}</button></li>
        )}
      </ul>
    </details>
  );
}

const STATUS = {
  met: { label: 'Met', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  short: { label: 'Short', cls: 'bg-[#fff6f2] text-[#a85a43] ring-1 ring-[#e6b8a7]' },
  unknown: { label: 'Not clear', cls: 'bg-slate-50 text-slate-600 ring-1 ring-slate-300' },
};

function Stat({ value, label }) {
  return (
    <div className="min-w-0 rounded-[6px] bg-slate-50 px-3 py-2.5">
      <p className="text-[17px] font-bold tabular-nums leading-none text-slate-900">{value}</p>
      <p className="mt-1 break-words text-[11.5px] leading-snug text-slate-500">{label}</p>
    </div>
  );
}

// Before and after, then the person's own lines that need the same treatment. It never writes a result for them.
function Writing({ help }) {
  const { example, lines } = help;
  return (
    <div className="mt-3 space-y-3 rounded-[6px] bg-slate-50 px-3 py-3">
      <div>
        <p className="text-[12px] font-semibold text-slate-700">An example</p>
        <p className="mt-1.5 break-words text-[12.5px] leading-snug text-slate-500"><span className="font-semibold text-[#a85a43]">Before: </span>{example.before}</p>
        <p className="mt-1 break-words text-[12.5px] leading-snug text-slate-800"><span className="font-semibold text-emerald-700">After: </span>{example.after}</p>
        <p className="mt-1 break-words text-[12px] leading-snug text-slate-500">{example.why}</p>
      </div>
      {lines.length > 0 && (
        <div>
          <p className="text-[12px] font-semibold text-slate-700">Lines on your resume to look at</p>
          <ul className="mt-1.5 space-y-2">
            {lines.map((l) => (
              <li key={l.line} className="text-[12.5px] leading-snug text-slate-600">
                <span className="break-words text-slate-800">“{l.line}”</span>
                <span className="mt-0.5 block text-slate-500">{l.ask}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const SECTION_NAMES = { summary: 'Summary', experience: 'Experience', education: 'Education', skills: 'Skills', projects: 'Projects', certificates: 'Certificates', languages: 'Languages', interests: 'Interests', references: 'References' };

const run = (data, template, hiddenSections, speller = null) => {
  try {
    return { result: analyzeBuilder({ data, template, hiddenSections, speller }), data, template, hiddenSections };
  } catch {
    return null; // a scoring problem must never break writing: the last result stays on screen
  }
};

export default function LiveAtsPanel({ data, template, hiddenSections, step, onGoToStep }) {
  // One state object: the latest scored run (and what it was scored from) and the feed of what edits did, newest first.
  const [state, setState] = useState(() => ({ shown: run(data, template, hiddenSections), feed: [] }));
  const [open, setOpen] = useState(null); // null = open on the last step, one line elsewhere

  const [speller, setSpeller] = useState(null);
  useEffect(() => { loadSpeller().then((s) => setSpeller(() => s)); }, []);

  // Score again a moment after the last change, so scoring never gets in the way of the keyboard.
  useEffect(() => {
    const t = setTimeout(() => {
      const next = run(data, template, hiddenSections, speller);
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
  }, [data, template, hiddenSections, speller]);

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
              This template uses two columns, so the score is held at 84. That is a precaution, not a rule: many modern systems read columns correctly, and a person reading it directly will not mind. For an online application form or a large company’s portal, a one-column template is the safer choice.
            </p>
          )}

          {result.fixFirst.length > 0 && (
            <div className="pt-4">
              <h3 className="px-4 text-[13px] font-semibold text-slate-900 sm:px-5">Fix these first</h3>
              <p className="mt-0.5 px-4 text-[12px] leading-snug text-slate-500 sm:px-5">The points are an estimate of the improvement if the issue is genuinely resolved. Real results depend on what your resume says and what the job asks for. They are not guaranteed.</p>
              <ol className="mt-1 divide-y divide-slate-100">
                {result.fixFirst.map((f, i) => {
                  const target = stepFor(f);
                  return (
                    <li key={f.id} className="flex gap-3 px-4 py-3 sm:px-5">
                      <span className="mt-0.5 w-5 shrink-0 text-right text-[13px] font-bold tabular-nums text-slate-400" aria-hidden="true">{i + 1}.</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="break-words text-[14px] font-semibold leading-snug text-slate-900">{f.label}</p>
                          <span title="Estimated improvement if this is genuinely resolved. Not guaranteed." className="rounded-[4px] bg-[#fff6f2] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#a85a43] ring-1 ring-[#e6b8a7]">up to +{f.gain} (estimate)</span>
                        </div>
                        <p className="mt-1 break-words text-[13px] leading-relaxed text-slate-600">{f.text}</p>
                        {f.id === (result.fixFirst.find((x) => x.id === 'results' || x.id === 'verbs') || {}).id && result.help && <Writing help={result.help} />}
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


          <div className="border-t border-slate-100 px-4 py-4 sm:px-5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat value={result.stats.words} label={result.stats.words > 900 ? 'Words (long, aim for 300 to 900)' : result.stats.words < 300 ? 'Words (short, aim for 300 to 900)' : 'Words (a good length)'} />
              <Stat value={`${result.stats.bulletsWithFigures} of ${result.stats.bullets}`} label="Achievements with a number" />
              <Stat value={result.stats.years} label="Years counted from your dates" />
              <Stat value={result.stats.skills} label="Skills an ATS can list" />
            </div>
            {result.stats.sections.length > 0 && (
              <p className="mt-3 text-[12.5px] leading-relaxed text-slate-600">
                <span className="font-semibold text-slate-800">Sections an ATS found: </span>
                {result.stats.sections.map((k) => SECTION_NAMES[k] || k).join(', ')}.
              </p>
            )}
          </div>

          {result.mode === 'job' && (
            <div className="border-t border-slate-100 pt-4">
              <SectionTitle note="Checked against the job you are targeting.">Match with the job{result.title ? `: ${result.title}` : ''}</SectionTitle>
              {result.keywords && result.keywordStatus && (() => {
                const by = (st) => result.keywordStatus.filter((k) => k.status === st);
                const found = by('found');
                const verify = by('verify');
                const absent = by('absent');
                const tag = (k) => `${k.term}${k.must ? ' (required)' : ''}`;
                return (
                  <div className="px-4 pt-3 sm:px-5">
                    <p className="text-[13px] leading-relaxed text-slate-800">
                      Your resume contains <span className="font-semibold tabular-nums">{result.keywords.pct}%</span> of the skills and requirements identified in this job advert. This measures keyword coverage, not your likelihood of being shortlisted.
                    </p>
                    <span className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${result.keywords.pct}%` }} /></span>
                    <p className="mt-1.5 text-[12px] tabular-nums text-slate-500">{result.keywordStatus.length} identified: {found.length} found, {verify.length} need verification, {absent.length} not demonstrated. The percentage counts required skills three times and counts any mention, including your Skills list; the groups below show where each one is actually backed up.</p>

                    <dl className="mt-3 space-y-3">
                      <div>
                        <dt className="flex items-center gap-2 text-[12.5px] font-semibold text-slate-900"><span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />Found <span className="font-normal text-slate-500">(shown in your work, projects or summary)</span></dt>
                        <dd className="mt-1 break-words pl-4 text-[12.5px] leading-relaxed text-slate-600">{found.length ? `${found.map((k) => k.term).join(', ')}.` : 'None of them is shown in your work yet.'}</dd>
                      </div>
                      <div>
                        <dt className="flex items-center gap-2 text-[12.5px] font-semibold text-slate-900"><span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />Needs verification <span className="font-normal text-slate-500">(mentioned, but not shown in use)</span></dt>
                        <dd className="mt-1 pl-4 text-[12.5px] leading-relaxed text-slate-600">
                          {verify.length === 0 ? 'None.' : (
                            <ul className="space-y-1">
                              {verify.map((k) => (<li key={k.term} className="break-words"><span className="text-slate-800">{tag(k)}</span><span className="text-slate-500">: {k.why}</span></li>))}
                            </ul>
                          )}
                          {verify.length > 0 && <span className="mt-1.5 block text-slate-500">If you have used it, add a line under the job or project that shows how.</span>}
                        </dd>
                      </div>
                      <div>
                        <dt className="flex items-center gap-2 text-[12.5px] font-semibold text-slate-900"><span className="h-2 w-2 rounded-full bg-[#d9856b]" aria-hidden="true" />Not demonstrated <span className="font-normal text-slate-500">(nothing on the resume mentions it)</span></dt>
                        <dd className="mt-1 break-words pl-4 text-[12.5px] leading-relaxed text-slate-600">
                          {absent.length ? `${absent.map(tag).join(', ')}.` : 'None.'}
                          {absent.length > 0 && <span className="mt-1.5 block text-slate-500">Not on your resume is not the same as not in your experience. Add one only if you have really used it, with a line that shows where; skip the rest. A keyword you cannot talk about in an interview costs more than it earns.</span>}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              })()}
              {result.keywordGroups && result.keywordGroups.notScored.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <SectionTitle note="In the job advert, but not scored as keywords, because words alone should not decide them.">Check these yourself</SectionTitle>
                  <ul className="mt-2 divide-y divide-slate-100">
                    {result.keywordGroups.notScored.map((k) => (
                      <li key={k.term} className="px-4 py-2.5 sm:px-5">
                        <p className="break-words text-[13px] font-semibold text-slate-900">{k.term}</p>
                        <p className="mt-0.5 break-words text-[12.5px] leading-relaxed text-slate-600">{k.note}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result.qualifications && result.qualifications.length > 0 && (
                <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                  {result.qualifications.map((q) => (
                    <li key={q.kind} className="px-4 py-3 sm:px-5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="break-words text-[13px] font-semibold text-slate-900">{q.kind === 'experience' ? 'Years of experience' : 'Education level'}: asks for {q.required}</p>
                        <span className={`rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold ${(STATUS[q.status] || STATUS.unknown).cls}`}>{(STATUS[q.status] || STATUS.unknown).label}</span>
                      </div>
                      <p className="mt-1 break-words text-[12.5px] leading-snug text-slate-500">You have: {q.have}</p>
                      <p className="mt-1 break-words text-[12.5px] leading-relaxed text-slate-700">{q.note}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <details className="group border-t border-slate-100">
            <summary className={`flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
              <span className="transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none"><Chevron open={false} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-slate-900">How an ATS reads your resume</span>
                <span className="mt-0.5 block text-[12px] leading-snug text-slate-500">{result.reading.filter((b) => b.key !== 'header').length} {result.reading.filter((b) => b.key !== 'header').length === 1 ? 'section' : 'sections'} found, in the order we read them</span>
              </span>
            </summary>
            <div className="px-4 pb-4 sm:px-5">
              {result.columns ? (
                <p className="rounded-[6px] bg-[#fff6f2] px-3 py-2.5 text-[12.5px] leading-relaxed text-[#8a4632]">
                  Your resume uses two columns. We found the sections below, reading each one top to bottom. Some ATS platforms may read the columns in a different order, for example the side column first, or across both columns line by line. If an application form fills in your details wrongly, this is the likely cause.
                </p>
              ) : (
                <p className="rounded-[6px] bg-slate-50 px-3 py-2.5 text-[12.5px] leading-relaxed text-slate-600">Your resume is a single column, so it reads from top to bottom in this order.</p>
              )}
              <ol className="mt-3 space-y-3">
                {result.reading.map((b, i) => (
                  <li key={b.key} className="flex gap-3">
                    <span className="mt-0.5 w-5 shrink-0 text-right text-[12.5px] font-bold tabular-nums text-slate-400" aria-hidden="true">{i + 1}.</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-slate-900">{b.heading === 'Header' ? 'Header (name and contact)' : b.heading.charAt(0) + b.heading.slice(1).toLowerCase()} <span className="font-normal tabular-nums text-slate-500">· {b.words} words</span></p>
                      {b.preview.map((l, n) => (<p key={n} className="mt-0.5 break-words text-[12px] leading-snug text-slate-500">{l}</p>))}
                      {b.lines > b.preview.length && <p className="mt-0.5 text-[12px] text-slate-400">and {b.lines - b.preview.length} more {b.lines - b.preview.length === 1 ? 'line' : 'lines'}</p>}
                    </div>
                  </li>
                ))}
              </ol>
              {['experience', 'education', 'skills'].filter((k) => !result.reading.some((b) => b.key === k)).map((k) => (
                <p key={k} className="mt-3 text-[12.5px] leading-relaxed text-[#a85a43]">Not found: {SECTION_NAMES[k]}. An ATS would not see this section.</p>
              ))}
              <p className="mt-3 text-[12px] leading-snug text-slate-500">This is the text we read from what you have entered. Your downloaded PDF’s own layout decides the final reading order in each ATS.</p>
            </div>
          </details>

          <div className="border-t border-slate-100 pt-4">
            <SectionTitle note="Every area of the score, with the points it earns. Open one to see each check.">Full breakdown</SectionTitle>
            <div className="mt-2 border-t border-slate-100">
              {result.parts.map((part) => (
                <Area key={part.id} part={part} step={step} onGoToStep={onGoToStep} jumpTo={onGoToStep} />
              ))}
            </div>
          </div>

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
