import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import { analyzeResume } from '../utils/atsChecker';
import { loadSpeller } from '../utils/resumeErrors';
import { ATS_PAGE, ATS_HOW_TO, ATS_FAQ, ATS_USES, ATS_ALSO } from '../data/atsSeo';

/*
  ATS score checker (/ats-score-checker).

  Upload a resume (PDF, .docx or .txt) or paste its text, optionally paste a job advert, and get a score out of 100 with what
  to fix first. The file is read in the browser (utils/resumeFileText.js, the same reader the builder's import uses) and scored
  on the device (utils/atsChecker.js). Nothing is uploaded and there is no sign-in.
*/

const FONT = { fontFamily: "'Outfit', ui-sans-serif, system-ui, sans-serif" };
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0e1726]';
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPT = '.pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';
const FIELD = 'w-full rounded-xl border border-[#0e1726]/15 bg-white px-4 py-3 text-[0.95rem] text-[#0e1726] placeholder:text-slate-400 focus:border-[#0e1726] focus:outline-none focus:ring-2 focus:ring-[#d9856b]/40';

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */

const PATHS = {
  upload: ['M12 16V4', 'm7 9 5-5 5 5', 'M5 20h14'],
  file: ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 13h4', 'M10 17h4'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  alert: ['M12 9v4', 'M12 17h.01', 'M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z'],
  x: ['M6 6l12 12M18 6 6 18'],
  arrow: ['M5 12h14', 'm13 6 6 6-6 6'],
  lock: ['M7 11V8a5 5 0 0 1 10 0v3', 'M5.5 11h13v9h-13z'],
  chevron: ['m6 9 6 6 6-6'],
  refresh: ['M21 12a9 9 0 1 1-9-9c2.5 0 4.9 1 6.7 2.7L21 8', 'M21 3v5h-5'],
};

function Icon({ name, className = 'h-5 w-5', stroke = 1.7 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Reading the file                                                   */
/* ------------------------------------------------------------------ */

async function readResumeFile(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (file.size > MAX_BYTES) throw new Error('That file is over 10 MB. Choose a smaller one, or paste the text.');
  if (ext === 'txt' || ext === 'md' || file.type === 'text/plain') return { text: await file.text(), blocks: null, layout: null };
  if (ext === 'doc') throw new Error('Old .doc files cannot be read here. Save the resume as a PDF or .docx, or paste the text.');
  if (ext !== 'pdf' && ext !== 'docx') throw new Error('Choose a PDF, .docx or .txt file, or paste the text.');
  // The readers are only fetched when someone picks a file.
  const [{ fileToBlocks, docxLayout }, { blocksToText }] = await Promise.all([import('../utils/resumeFileText'), import('../utils/resumeTextParser')]);
  const blocks = await fileToBlocks(file);
  // A Word file shows its layout in its tables and text boxes; a PDF shows it in where each line sits (kept on the blocks).
  let layout = null;
  if (ext === 'docx') {
    try {
      layout = await docxLayout(await file.arrayBuffer());
    } catch {
      layout = null; // the text was read, so the check just does not run
    }
  }
  return { text: blocksToText(blocks), blocks, layout };
}

const friendlyReadError = (err) => {
  const message = String((err && (err.message || err.name)) || '');
  if (/password/i.test(message)) return 'This PDF is password protected. Remove the password and try again, or paste the text.';
  if (/over 10 MB|cannot be read here|Choose a PDF/.test(message)) return message;
  return 'We could not read that file. Try another PDF or .docx, or paste the text instead.';
};

/* ------------------------------------------------------------------ */
/*  Small pieces                                                       */
/* ------------------------------------------------------------------ */

const calm = () => typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function useCountUp(target, ms = 1000) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (calm()) {
      setN(target);
      return undefined;
    }
    let raf;
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      setN(Math.round(target * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return n;
}

const toneFor = (score) => (score >= 70 ? '#0f9d6e' : score >= 45 ? '#d9856b' : '#a85a43');

function ScoreRing({ score }) {
  const shown = useCountUp(score);
  const R = 68;
  const C = 2 * Math.PI * R;
  return (
    <div className="relative h-44 w-44 shrink-0" role="img" aria-label={`ATS score ${score} out of 100`}>
      <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
        <circle cx="80" cy="80" r={R} fill="none" stroke="#0e1726" strokeOpacity="0.08" strokeWidth="10" />
        <circle cx="80" cy="80" r={R} fill="none" stroke={toneFor(score)} strokeWidth="10" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - shown / 100)} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[3.25rem] font-light leading-none tracking-[-0.04em] tabular-nums text-[#0e1726]">{shown}</span>
        <span className="mt-1 text-sm text-slate-500">out of 100</span>
      </div>
    </div>
  );
}

const VERDICT = {
  Excellent: 'Your resume reads cleanly. A few small changes could still lift it.',
  Strong: 'A solid base. Work through the list below to be safe.',
  'Getting there': 'An ATS will find some of your details but may miss others.',
  'Just starting': 'An ATS is likely to struggle with this resume. The list below shows where to start.',
};

const statusOf = (ok) => (ok >= 0.85 ? 'good' : ok >= 0.4 ? 'warn' : 'bad');

function StatusIcon({ status }) {
  if (status === 'good') return <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-[#0f9d6e]" stroke={2.6} />;
  if (status === 'warn') return <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-[#d9856b]" stroke={2.2} />;
  return <Icon name="x" className="mt-0.5 h-4 w-4 shrink-0 text-[#a85a43]" stroke={2.6} />;
}

function Card({ children, className = '' }) {
  return <div className={`rounded-3xl border border-[#0e1726]/10 bg-white ${className}`}>{children}</div>;
}

function Chip({ kind, children }) {
  const style =
    kind === 'found'
      ? 'bg-emerald-50 text-emerald-900 ring-emerald-200'
      : 'bg-[#fff6f2] text-[#8a4631] ring-[#e6b8a7]';
  return (
    <li className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[0.875rem] ring-1 ${style}`}>
      <Icon name={kind === 'found' ? 'check' : 'x'} className="h-3.5 w-3.5" stroke={2.6} />
      {children}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/*  Results                                                            */
/* ------------------------------------------------------------------ */

function Unreadable({ onReset }) {
  return (
    <Card className="p-6 sm:p-10">
      <div className="flex items-start gap-4">
        <span className="mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#fff6f2] text-[#a85a43]">
          <Icon name="alert" />
        </span>
        <div>
          <h2 id="result-heading" className="text-2xl font-light tracking-[-0.02em] sm:text-3xl">We could not find enough text to read</h2>
          <p className="mt-3 max-w-2xl text-slate-600">
            If we cannot read it, an ATS cannot either. This usually means the resume is a scan or a picture saved as a PDF, or the file is empty.
          </p>
          <ul className="mt-5 max-w-2xl list-disc space-y-2 pl-5 text-slate-600">
            <li>Export the resume again from Word or Google Docs with “Save as PDF”, so the text stays as text.</li>
            <li>Check that you can select a line of text in the PDF with your mouse. If you cannot, it is a picture.</li>
            <li>Or paste the text of your resume into the box and check that.</li>
          </ul>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <button type="button" onClick={onReset} className={`inline-flex items-center justify-center gap-2 rounded-full bg-[#0e1726] px-6 py-3 text-[0.95rem] font-medium text-white transition-colors hover:bg-[#1b2a42] ${FOCUS}`}>
              <Icon name="refresh" className="h-4 w-4" /> Try another file
            </button>
            <Link to="/ResumeBuilder" className={`inline-flex items-center justify-center gap-2 rounded-full border border-[#0e1726]/20 bg-white px-6 py-3 text-[0.95rem] font-medium text-[#0e1726] transition-colors hover:border-[#0e1726] ${FOCUS}`}>
              Build a clean resume instead
            </Link>
          </div>
        </div>
      </div>
    </Card>
  );
}

function Part({ part }) {
  const earned = Math.round(part.weight * part.value);
  const bar = Math.round(part.value * 100);
  const status = statusOf(part.value);
  return (
    <details open={part.value < 0.85} className="group border-t border-[#0e1726]/10 first:border-t-0">
      <summary className={`flex cursor-pointer list-none items-center gap-4 px-5 py-4 sm:px-6 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
        <StatusIcon status={status} />
        <span className="min-w-0 flex-1">
          <span className="block text-[1rem] text-[#0e1726]">{part.label}</span>
          <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[#0e1726]/[0.07]" aria-hidden="true">
            <span className="block h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${bar}%`, background: toneFor(bar) }} />
          </span>
        </span>
        <span className="shrink-0 text-sm tabular-nums text-slate-500">
          {part.penalty ? `−${part.penalty}` : <>{earned} <span className="text-slate-400">of {part.weight}</span></>}
        </span>
        <Icon name="chevron" className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
      </summary>
      <ul className="space-y-3 px-5 pb-5 pl-[3.25rem] pr-5 sm:pl-[3.75rem] sm:pr-6">
        {part.checks.map((c) => (
          <li key={c.id} className="flex gap-3">
            <StatusIcon status={statusOf(c.ok)} />
            <div className="min-w-0">
              <p className="text-[0.95rem] text-[#0e1726]">{c.label}</p>
              <p className="break-words text-[0.875rem] text-slate-500">{c.detail}</p>
              {c.ok < 0.85 && c.fix && <p className="mt-1 break-words text-[0.875rem] text-[#8a4631]">{c.fix}</p>}
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

const STATUS_BADGE = {
  met: { text: 'Met', cls: 'bg-emerald-50 text-emerald-900 ring-emerald-200' },
  short: { text: 'Short', cls: 'bg-[#fff6f2] text-[#8a4631] ring-[#e6b8a7]' },
  unknown: { text: 'Check', cls: 'bg-slate-50 text-slate-700 ring-slate-200' },
};

function Results({ result, onReset }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
    el.focus({ preventScroll: true });
  }, [result]);

  if (!result.readable) {
    return (
      <section ref={ref} tabIndex={-1} aria-labelledby="result-heading" className="scroll-mt-24 outline-none">
        <Unreadable onReset={onReset} />
      </section>
    );
  }

  const { keywords, qualifications } = result;
  const jobMode = result.mode === 'job';

  return (
    <section ref={ref} tabIndex={-1} aria-labelledby="result-heading" className="scroll-mt-24 space-y-5 outline-none">
      <Card className="p-6 sm:p-9">
        <div className="flex flex-col items-center gap-7 sm:flex-row sm:items-center sm:gap-10">
          <ScoreRing score={result.score} />
          <div className="min-w-0 text-center sm:text-left">
            <p className="text-sm uppercase tracking-[0.14em] text-[#b5563a]">{jobMode ? `Your score for ${result.title || 'this job'}` : 'Your ATS score'}</p>
            <h2 id="result-heading" className="mt-2 text-4xl font-light tracking-[-0.03em] sm:text-5xl">{result.label}</h2>
            <p className="mt-3 max-w-xl text-slate-600">{VERDICT[result.label]}</p>
            {result.capped === 'blanks' && <p className="mt-2 max-w-xl text-[0.95rem] text-[#8a4631]">Held below Strong until the blanks such as [X] are filled in or removed.</p>}
            {result.capped === 'columns' && <p className="mt-2 max-w-xl text-[0.95rem] text-[#8a4631]">Held at Strong until the text is in a single column. That is the layout many ATS read least reliably.</p>}
            <dl className="mt-6 flex flex-wrap justify-center gap-x-8 gap-y-3 sm:justify-start">
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Words</dt>
                <dd className="text-lg font-light tabular-nums">{result.stats.words}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Sections found</dt>
                <dd className="text-lg font-light tabular-nums">{result.stats.sections.length}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Years on your dates</dt>
                <dd className="text-lg font-light tabular-nums">{result.stats.years || '–'}</dd>
              </div>
              {jobMode && keywords && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-slate-400">Keywords found</dt>
                  <dd className="text-lg font-light tabular-nums">{keywords.covered.length} of {keywords.covered.length + keywords.missing.length}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      </Card>

      {result.fixFirst.length > 0 ? (
        <Card className="p-6 sm:p-9">
          <h3 className="text-2xl font-light tracking-[-0.02em]">Fix these first</h3>
          <p className="mt-1 text-slate-500">Most important first. The points are what each fix could add to your score.</p>
          <ol className="mt-6 divide-y divide-[#0e1726]/10 border-y border-[#0e1726]/10">
            {result.fixFirst.map((f, i) => (
              <li key={f.id} className="flex gap-4 py-4">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0e1726] text-sm text-white" aria-hidden="true">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-[1.0625rem] text-[#0e1726]">{f.label}</p>
                  <p className="mt-0.5 break-words text-slate-600">{f.text}</p>
                </div>
                {f.gain > 0 && <span className="h-fit shrink-0 rounded-full bg-[#fff6f2] px-3 py-1 text-sm text-[#8a4631] ring-1 ring-[#e6b8a7]">up to +{f.gain}</span>}
              </li>
            ))}
          </ol>
        </Card>
      ) : (
        <Card className="flex items-start gap-4 p-6 sm:p-9">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-[#0f9d6e]"><Icon name="check" stroke={2.4} /></span>
          <div>
            <h3 className="text-2xl font-light tracking-[-0.02em]">Nothing big to fix</h3>
            <p className="mt-1 text-slate-600">Every area scored well. Open the full breakdown below to see the small details.</p>
          </div>
        </Card>
      )}

      {jobMode && keywords && (
        <Card className="p-6 sm:p-9">
          <h3 className="text-2xl font-light tracking-[-0.02em]">Keywords from the job</h3>
          {keywords.covered.length + keywords.missing.length === 0 ? (
            <p className="mt-3 max-w-2xl text-slate-600">We could not find clear skills or tools in that advert. Paste the full text, including the requirements, and check again.</p>
          ) : (
            <>
              <p className="mt-1 max-w-2xl text-slate-500">Words an ATS is likely to look for. Only add the ones you genuinely have, in the place they belong: your skills, summary or a job.</p>
              <div className="mt-6 grid gap-8 md:grid-cols-2">
                <div>
                  <h4 className="text-sm uppercase tracking-[0.12em] text-slate-400">On your resume ({keywords.covered.length})</h4>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {keywords.covered.length ? keywords.covered.map((k) => <Chip key={k.term} kind="found">{k.term}</Chip>) : <li className="text-slate-500">None yet.</li>}
                  </ul>
                </div>
                <div>
                  <h4 className="text-sm uppercase tracking-[0.12em] text-slate-400">Missing ({keywords.missing.length})</h4>
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {keywords.missing.length ? (
                      keywords.missing.map((k) => (
                        <Chip key={k.term} kind="missing">
                          {k.term}
                          {k.must && <span className="text-[0.75rem] text-[#a85a43]">required</span>}
                          {k.partial && <span className="text-[0.75rem] text-slate-500">only as “Microsoft Office”</span>}
                        </Chip>
                      ))
                    ) : (
                      <li className="text-slate-500">Nothing missing.</li>
                    )}
                  </ul>
                </div>
              </div>
            </>
          )}
        </Card>
      )}

      {jobMode && qualifications && qualifications.length > 0 && (
        <Card className="p-6 sm:p-9">
          <h3 className="text-2xl font-light tracking-[-0.02em]">What the job asks for</h3>
          <ul className="mt-5 grid gap-4 md:grid-cols-2">
            {qualifications.map((q) => {
              const badge = STATUS_BADGE[q.status];
              return (
                <li key={q.kind} className="rounded-2xl border border-[#0e1726]/10 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm uppercase tracking-[0.12em] text-slate-400">{q.kind === 'experience' ? 'Experience' : 'Education'}</p>
                    <span className={`rounded-full px-3 py-1 text-sm ring-1 ${badge.cls}`}>{badge.text}</span>
                  </div>
                  <p className="mt-3 text-[1.0625rem] text-[#0e1726]">{q.required}</p>
                  <p className="text-slate-500">Your resume: {q.have}</p>
                  <p className="mt-3 break-words text-[0.95rem] text-slate-600">{q.note}</p>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Card className="overflow-hidden">
        <div className="px-5 pb-1 pt-6 sm:px-9 sm:pt-8">
          <h3 className="text-2xl font-light tracking-[-0.02em]">Full breakdown</h3>
          <p className="mt-1 text-slate-500">Open any area to see what we checked.</p>
        </div>
        <div className="mt-4 border-t border-[#0e1726]/10">
          {result.parts.map((p) => (
            <Part key={p.id} part={p} />
          ))}
        </div>
      </Card>

      <div className="rounded-3xl bg-[#0e1726] p-7 text-white sm:p-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <h3 className="text-3xl font-light tracking-[-0.02em] [text-wrap:balance]">Fix it with a template that scans cleanly</h3>
            <p className="mt-3 text-slate-300">Import this resume into the builder, correct what the list above found, and download a clean A4 PDF. The builder checks it against the job as you write.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row lg:shrink-0">
            <Link to="/ResumeBuilder" className={`inline-flex items-center justify-center gap-2 rounded-full bg-[#d9856b] px-7 py-3.5 text-[1rem] font-medium text-[#0e1726] transition-colors hover:bg-[#e29a83] ${FOCUS} focus-visible:outline-white`}>
              Open the resume builder <Icon name="arrow" className="h-4 w-4" />
            </Link>
            <button type="button" onClick={onReset} className={`inline-flex items-center justify-center gap-2 rounded-full border border-white/25 px-7 py-3.5 text-[1rem] text-white transition-colors hover:border-white ${FOCUS} focus-visible:outline-white`}>
              <Icon name="refresh" className="h-4 w-4" /> Check another
            </button>
          </div>
        </div>
      </div>

      <p className="px-1 text-sm text-slate-500">
        This is an estimate of how ATS software usually behaves. Every employer’s system is different, so treat the score as a guide to what to fix, not a promise.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

const WHAT_WE_CHECK = [
  { t: 'Contact details', d: 'Your name, email and phone are where an ATS expects them, at the top.' },
  { t: 'Sections', d: 'Work experience, education and skills sit under headings the software knows.' },
  { t: 'Readable text', d: 'No scans, icons, odd characters or columns that scramble the reading order.' },
  { t: 'Dates', d: 'Every job has a start and end date in one clear format, so your years can be counted.' },
  { t: 'Results and verbs', d: 'Achievements start with a verb and carry numbers.' },
  { t: 'Length and wording', d: 'A sensible length, without filler phrases.' },
  { t: 'Keywords', d: 'With a job advert: the skills and tools it asks for, found on your resume.' },
  { t: 'Summary', d: 'Grammar, first person, length, and sentences copied from your work history.' },
  { t: 'Spelling and blanks', d: 'Misspelt words and unfinished text such as [X].' },
  { t: 'Work and education details', d: 'A location for each job and school, newest entries first, and a postal or ZIP code where your country uses one.' },
  { t: 'Years and education', d: 'With a job advert: whether your dates and qualifications meet what it asks.' },
];

const FAQ = ATS_FAQ;

export default function AtsChecker() {
  const [mode, setMode] = useState('upload'); // 'upload' | 'paste'
  const [file, setFile] = useState(null);
  const [text, setText] = useState('');
  const [blocks, setBlocks] = useState(null);
  const [layout, setLayout] = useState(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [jobTitle, setJobTitle] = useState('');
  const [jobText, setJobText] = useState('');
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);
  const readId = useRef(0);

  const onFile = useCallback(async (picked) => {
    if (!picked) return;
    const id = (readId.current += 1);
    setError('');
    setResult(null);
    setReading(true);
    setFile(picked);
    try {
      const out = await readResumeFile(picked);
      if (id !== readId.current) return;
      setText(out.text);
      setBlocks(out.blocks);
      setLayout(out.layout);
    } catch (err) {
      if (id !== readId.current) return;
      setFile(null);
      setText('');
      setBlocks(null);
      setLayout(null);
      setError(friendlyReadError(err));
    } finally {
      if (id === readId.current) setReading(false);
    }
  }, []);

  const clearFile = () => {
    readId.current += 1;
    setFile(null);
    setText('');
    setBlocks(null);
    setLayout(null);
    setReading(false);
    setError('');
    setResult(null);
  };

  const reset = () => {
    clearFile();
    setJobText('');
    setJobTitle('');
    setMode('upload');
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
  };

  // A file with no text still gets checked, so the person is told it cannot be read instead of nothing happening.
  const hasResume = !reading && (Boolean(file) || text.trim().length > 0);

  const run = () => {
    if (!hasResume || checking) return;
    setChecking(true);
    // Let the button show its busy state before the (quick) work starts.
    setTimeout(() => {
      try {
        loadSpeller().then((speller) => setResult(analyzeResume({ text, jobText, jobTitle, blocks, layout, speller })));
      } catch {
        setError('Something went wrong while checking. Please try again, or paste the text instead.');
      } finally {
        setChecking(false);
      }
    }, 60);
  };

  const onDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (dropped) {
      setMode('upload');
      onFile(dropped);
    }
  };

  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  return (
    <div className="min-h-screen bg-white text-[#0e1726]" style={FONT}>
      <Navbar />
      <main>
        <section className="bg-[radial-gradient(60%_60%_at_85%_0%,rgba(217,133,107,.16),transparent)]">
          <div className="mx-auto max-w-4xl px-4 pb-10 pt-12 text-center sm:px-6 sm:pb-14 sm:pt-16">
            <p className="text-sm font-medium uppercase tracking-[0.14em] text-[#b5563a]">{ATS_PAGE.eyebrow}</p>
            <h1 className="mt-4 text-[2.4rem] font-light leading-[1.08] tracking-[-0.03em] [text-wrap:balance] sm:text-6xl">{ATS_PAGE.h1}</h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg font-light leading-relaxed text-slate-600 sm:text-xl">
              {ATS_PAGE.intro}
            </p>
            <p className="mx-auto mt-5 inline-flex items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-sm text-slate-600 ring-1 ring-[#0e1726]/10">
              <Icon name="lock" className="h-4 w-4 text-[#0f9d6e]" />
              {ATS_PAGE.trust}
            </p>
            <p className="mt-3 text-sm text-slate-500">No login. No sign-up. No email. Works on phone and desktop.</p>
          </div>
        </section>

        <section aria-label="Check your resume" className="pb-14 sm:pb-20">
          <div className="mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
            <div className="grid gap-5 lg:grid-cols-2">
              {/* 1. The resume */}
              <Card className="p-6 sm:p-8">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-2xl font-light tracking-[-0.02em]"><span className="mr-2 text-[#b5563a]">1</span>Your resume</h2>
                  <div className="inline-flex rounded-full bg-[#0e1726]/[0.06] p-1 text-sm" role="group" aria-label="How to add your resume">
                    {[
                      ['upload', 'Upload'],
                      ['paste', 'Paste text'],
                    ].map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={mode === id}
                        onClick={() => setMode(id)}
                        className={`rounded-full px-4 py-1.5 transition-colors ${FOCUS} ${mode === id ? 'bg-white text-[#0e1726] shadow-sm' : 'text-slate-600 hover:text-[#0e1726]'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {mode === 'upload' ? (
                  <div className="mt-6">
                    {file ? (
                      <div className="flex items-center gap-4 rounded-2xl border border-[#0e1726]/10 bg-[#fbf6f2] p-4">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-[#0e1726] ring-1 ring-[#0e1726]/10"><Icon name="file" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[1rem]">{file.name}</p>
                          <p className="text-sm text-slate-500" role="status">
                            {reading ? 'Reading your resume…' : `${words} words read`}
                          </p>
                        </div>
                        <button type="button" onClick={clearFile} className={`rounded-full px-3 py-1.5 text-sm text-slate-600 hover:bg-white hover:text-[#0e1726] ${FOCUS}`}>
                          Remove
                        </button>
                      </div>
                    ) : (
                      <label
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragging(true);
                        }}
                        onDragLeave={() => setDragging(false)}
                        onDrop={onDrop}
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#0e1726] ${dragging ? 'border-[#d9856b] bg-[#fff6f2]' : 'border-[#0e1726]/20 bg-[#fbf6f2]/60 hover:border-[#0e1726]/40'}`}
                      >
                        <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => { onFile(e.target.files && e.target.files[0]); e.target.value = ''; }} />
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0e1726] text-[#d9856b]"><Icon name="upload" /></span>
                        <span className="mt-4 text-[1.0625rem]">Drop your resume here, or <span className="text-[#b5563a] underline underline-offset-4">browse</span></span>
                        <span className="mt-1 text-sm text-slate-500">PDF, Word (.docx) or text, up to 10 MB</span>
                      </label>
                    )}
                  </div>
                ) : (
                  <div className="mt-6">
                    <label htmlFor="resume-text" className="sr-only">Paste your resume text</label>
                    <textarea
                      id="resume-text"
                      value={text}
                      onChange={(e) => {
                        setText(e.target.value);
                        setBlocks(null);
                        setLayout(null);
                        setFile(null);
                        setResult(null);
                      }}
                      rows={12}
                      placeholder="Paste the text of your resume here, headings and all."
                      className={`${FIELD} resize-y leading-relaxed`}
                    />
                    <p className="mt-2 text-sm text-slate-500">{words ? `${words} words` : 'Copy it from Word, Google Docs or your PDF.'}</p>
                  </div>
                )}

                {error && (
                  <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-[#fff6f2] px-4 py-3 text-[0.95rem] text-[#8a4631] ring-1 ring-[#e6b8a7]">
                    <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
                    {error}
                  </p>
                )}
              </Card>

              {/* 2. The job (optional) */}
              <Card className="p-6 sm:p-8">
                <h2 className="text-2xl font-light tracking-[-0.02em]">
                  <span className="mr-2 text-[#b5563a]">2</span>The job <span className="text-base text-slate-400">(optional)</span>
                </h2>
                <p className="mt-2 text-slate-500">Paste the advert to check keywords, years of experience and education against it.</p>
                <div className="mt-5 space-y-4">
                  <div>
                    <label htmlFor="job-title" className="mb-1.5 block text-sm text-slate-600">Job title</label>
                    <input id="job-title" type="text" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="We will use the advert’s first line if you leave this empty" className={FIELD} />
                  </div>
                  <div>
                    <label htmlFor="job-text" className="mb-1.5 block text-sm text-slate-600">Job advert</label>
                    <textarea id="job-text" value={jobText} onChange={(e) => setJobText(e.target.value)} rows={mode === 'paste' ? 8 : 9} placeholder="Paste the full advert, including the requirements." className={`${FIELD} resize-y leading-relaxed`} />
                  </div>
                </div>
              </Card>
            </div>

            <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={run}
                disabled={!hasResume || checking}
                className={`inline-flex min-w-[15rem] items-center justify-center gap-2 rounded-full bg-[#d9856b] px-8 py-4 text-[1.0625rem] font-medium text-[#0e1726] shadow-[0_14px_30px_-12px_rgba(217,133,107,.9)] transition-colors hover:bg-[#e29a83] disabled:cursor-not-allowed disabled:bg-[#0e1726]/10 disabled:text-slate-400 disabled:shadow-none ${FOCUS}`}
              >
                {checking ? 'Checking…' : result ? 'Check again' : 'Check my score'}
                {!checking && <Icon name="arrow" className="h-4 w-4" />}
              </button>
              {!hasResume && <p className="text-sm text-slate-500">Add your resume to start.</p>}
            </div>

            {result && <Results result={result} onReset={reset} />}
          </div>
        </section>

        <section aria-labelledby="how-to" className="border-t border-[#0e1726]/10">
          <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
            <h2 id="how-to" className="text-3xl font-light tracking-[-0.02em] sm:text-4xl">How to check your resume for ATS, free</h2>
            <ol className="mt-8 grid gap-4 sm:grid-cols-3">
              {ATS_HOW_TO.map((s, i) => (
                <li key={s.t} className="rounded-2xl border border-[#0e1726]/10 p-6">
                  <span className="text-sm font-medium text-[#b5563a]">Step {i + 1}</span>
                  <h3 className="mt-2 text-xl font-light tracking-tight">{s.t}</h3>
                  <p className="mt-2 text-slate-600">{s.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="what-we-check" className="bg-[#fbf6f2]">
          <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
            <h2 id="what-we-check" className="text-3xl font-light tracking-[-0.02em] sm:text-4xl">What the checker looks at</h2>
            <p className="mt-3 max-w-2xl text-slate-600">The same things most applicant tracking systems care about, scored out of 100.</p>
            <ul className="mt-8 grid gap-x-10 gap-y-7 sm:grid-cols-2">
              {WHAT_WE_CHECK.map((w) => (
                <li key={w.t}>
                  <h3 className="text-xl font-light tracking-tight">{w.t}</h3>
                  <p className="mt-1.5 text-slate-600">{w.d}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="uses" className="border-t border-[#0e1726]/10">
          <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
            <h2 id="uses" className="text-3xl font-light tracking-[-0.02em] sm:text-4xl">One free tool, many ways to use it</h2>
            <ul className="mt-8 grid gap-x-10 gap-y-7 sm:grid-cols-2">
              {ATS_USES.map((u) => (
                <li key={u.t}>
                  <h3 className="text-xl font-light tracking-tight">{u.t}</h3>
                  <p className="mt-1.5 text-slate-600">{u.d}</p>
                </li>
              ))}
            </ul>
            <p className="mt-10 text-sm text-slate-500">Also searched as:</p>
            <ul className="mt-2 flex flex-wrap gap-2 text-sm text-slate-600">
              {ATS_ALSO.map((k) => (
                <li key={k} className="rounded-full bg-[#fbf6f2] px-3 py-1 ring-1 ring-[#0e1726]/10">{k}</li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="faq">
          <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 sm:py-20">
            <h2 id="faq" className="text-3xl font-light tracking-[-0.02em] sm:text-4xl">ATS resume checker questions</h2>
            <div className="mt-8 divide-y divide-[#0e1726]/10 border-y border-[#0e1726]/10">
              {FAQ.map((f) => (
                <details key={f.q} className="group py-5">
                  <summary className={`flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-light [&::-webkit-details-marker]:hidden ${FOCUS}`}>
                    {f.q}
                    <Icon name="chevron" className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <p className="mt-3 text-slate-600">{f.a}</p>
                </details>
              ))}
            </div>
            <div className="mt-12 rounded-2xl bg-[#fbf6f2] p-6 text-center">
              <p className="text-lg font-light">Want a resume that already scans cleanly?</p>
              <p className="mt-1 text-slate-600">Start from one of our ATS-friendly templates, or read how to <Link to="/ats-cv-template" className="text-[#b5563a] underline underline-offset-4">make a CV an ATS can read</Link>.</p>
              <Link to="/ResumeBuilder" className={`mt-4 inline-flex items-center justify-center rounded-full bg-[#d9856b] px-6 py-3 font-medium text-[#0e1726] hover:bg-[#e29a83] ${FOCUS}`}>Build my resume</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#0e1726]/10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-8 text-sm text-slate-500 sm:flex-row sm:px-6">
          <p>© {new Date().getFullYear()} RemoPDF</p>
          <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            <Link to="/" className="hover:text-[#0e1726]">Home</Link>
            <Link to="/ResumeBuilder" className="hover:text-[#0e1726]">Resume builder</Link>
            <Link to="/ats-cv-template" className="hover:text-[#0e1726]">ATS-friendly CV templates</Link>
            <Link to="/cv-maker-south-africa" className="hover:text-[#0e1726]">CV maker for South Africa</Link>
            <Link to="/PrivacyPolicy" className="hover:text-[#0e1726]">Privacy policy</Link>
            <Link to="/terms-of-use" className="hover:text-[#0e1726]">Terms of use</Link>
            <Link to="/Contact" className="hover:text-[#0e1726]">Contact</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
