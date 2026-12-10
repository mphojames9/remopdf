import React, { useEffect, useRef, useState } from 'react';
import { analyzeWriting, MIN_CHARS } from './writingAI';
import { hasJobTarget } from './atsScore';
import { usePremiumAccess, useAccessTier, requestUpgrade, setPremiumAccess, useSignedIn, requestSignIn } from '../../../hooks/premiumAccess';

// AI writing assistant. Same props and the same place in the page as the old offline panel, so
// Summary.jsx, ExperienceField.jsx, EducationField.jsx and AdditionalSections.jsx keep working.
//
//   <SpellCheckPanel text={value} onChange={setValue} field="summary" jobTitle="Site Manager" />
//
//   field     'summary' | 'experience' | 'education' | 'other'  (tells the AI what it is reading)
//   jobTitle  optional; lets the AI judge wording against the role
//   jobTarget optional; the job the person is applying for (resumeData.jobTarget). For a summary or a job's
//             achievements the three versions are then tailored to that job and say which of its keywords they add.
//
// A moment after the last keystroke the text is sent to POST /api/writing/analyze (Groq, through
// the FastAPI backend, see writingAI.js). The AI answers with 3 whole-text versions from different
// angles (achievement-led, concise & ATS-friendly, leadership-focused...). Every version already has
// the spelling and grammar fixed, and one tap on "Use this version" puts it in the text box.
// Each version also says in one line what it does better ("why"), and for a summary or a job's achievements the
// panel can ask "Make it stronger" questions about lines that state no scale or result ("How many staff did you
// supervise?"). They are only questions: nothing is added to the text until the writer types the answer.
//
// The assistant is part of Premium. Every Premium account gets the strongest AI model, thinking hardest, whichever
// length of Premium was bought (the AI service picks the model from the AI pass, see routers/ai_models.py). Signed out,
// the panel shows a sign-in note and sends nothing. Signed in on the free plan, it shows what Premium adds and a button
// that opens checkout, and sends nothing. When today's allowance is used up the panel says so (nothing is sent until the
// allowance renews at midnight in South Africa). The plan comes from the builder through hooks/premiumAccess.js.
//
// The panel can be hidden: tapping its header collapses it to a single line that still shows how
// many versions are ready. That choice is remembered and shared by every panel on the page.

const OPEN_KEY = 'resumeBuilder:writingAssistantOpen'; // same key as before, so the saved choice carries over
const TYPING_PAUSE_MS = 1400; // review this long after the last keystroke

const ERROR_TEXT = {
  busy: 'That was a lot of reviews in a minute. Give it a moment, then try again.',
  quota: 'You have used today’s AI suggestions. They start again at midnight.',
  premium: 'AI suggestions are part of Premium.',
  timeout: 'The AI took too long to answer. The server may be waking up, so try again in a few seconds.',
  offline: 'Couldn’t reach the AI service. Check your connection and try again.',
  unavailable: 'AI review is unavailable right now. You can keep writing and try again later.',
  signin: 'Your session has expired. Sign in again to use AI suggestions.',
};

/* -------------------------------------------------------------------------- */
/*                     Hide / show, shared by every panel                      */
/* -------------------------------------------------------------------------- */

const readOpen = () => {
  try {
    const saved = localStorage.getItem(OPEN_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    /* storage unavailable: fall through to the screen-size default */
  }
  // Nothing saved yet: open on larger screens, collapsed on phones so it does not crowd the form.
  try {
    return window.matchMedia('(min-width: 640px)').matches;
  } catch {
    return true;
  }
};

const saveOpen = (open) => {
  try {
    localStorage.setItem(OPEN_KEY, open ? '1' : '0');
  } catch {
    /* storage unavailable: the choice still holds for this session */
  }
};

// A tiny shared store, so hiding one panel hides them all straight away.
const createStore = (initial, persist) => {
  let value = initial;
  const listeners = new Set();
  return {
    get: () => value,
    set: (next) => {
      value = next;
      persist(next);
      listeners.forEach((listener) => listener(next));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

const openStore = createStore(readOpen(), saveOpen);

const useStore = (store) => {
  const [value, setValue] = useState(() => store.get());
  useEffect(() => {
    setValue(store.get());
    return store.subscribe(setValue);
  }, [store]);
  return value;
};

let panelCount = 0;

/* -------------------------------------------------------------------------- */
/*                                 Small pieces                               */
/* -------------------------------------------------------------------------- */

const FOCUS = 'focus:outline-none focus-visible:ring-1 focus-visible:ring-[#d9856b]';
// 36px tall on phones so a thumb can hit it; compact again from the sm breakpoint up.
const PRIMARY_BUTTON = `min-h-[36px] sm:min-h-[28px] px-3 text-xs font-semibold rounded bg-[#d9856b] text-white hover:bg-[#c97558] active:bg-[#bd6b4f] transition-colors ${FOCUS}`;

const Chevron = ({ open }) => (
  <svg
    className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
    fill="none"
    stroke="currentColor"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
  </svg>
);

const Spinner = () => (
  <svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
  </svg>
);

const Lock = () => (
  <svg
    className="w-3.5 h-3.5"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

const Sparkle = () => (
  <svg className="w-3.5 h-3.5 text-[#d9856b]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zm7 11l.9 2.6 2.6.9-2.6.9L19 20l-.9-2.6-2.6-.9 2.6-.9L19 13z" />
  </svg>
);

// Three placeholder cards while the first review is on its way.
const Skeleton = () => (
  <div className="px-1.5 py-3 sm:px-3 flex flex-col gap-2.5 animate-pulse" aria-hidden="true">
    {[0, 1, 2].map((i) => (
      <div key={i} className="flex flex-col gap-2 rounded-md border border-slate-100 px-2.5 py-2.5 sm:px-3">
        <div className="h-3 w-1/3 rounded bg-slate-200" />
        <div className="h-3 w-full rounded bg-slate-100" />
        <div className="h-3 w-4/5 rounded bg-slate-100" />
      </div>
    ))}
  </div>
);

/* -------------------------------------------------------------------------- */
/*                                   Panel                                    */
/* -------------------------------------------------------------------------- */

// The assistant runs only when the person taps the small AI button in its header, so no AI action is spent on text they
// are still typing. Set this to true to bring back the old behaviour: a review a moment after typing stops.
const AUTO_RUN = false;

const AI_BUTTON =
  'shrink-0 inline-flex items-center gap-1 h-8 sm:h-7 px-2.5 rounded-full bg-[#d9856b] text-white text-xs font-bold hover:bg-[#c97558] active:bg-[#bd6b4f] disabled:opacity-45 disabled:cursor-not-allowed transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#d9856b]/50';

const SparkleWhite = () => (
  <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zm7 11l.9 2.6 2.6.9-2.6.9L19 20l-.9-2.6-2.6-.9 2.6-.9L19 13z" />
  </svg>
);

const QUOTA_PAUSE_MS = 10 * 60 * 1000; // after "allowance used up", do not ask again for this long (unless the plan changes)

const SpellCheckPanel = ({ text, onChange, field = 'other', jobTitle = '', jobTarget: askedTarget = null }) => {
  const value = typeof text === 'string' ? text : '';
  const premium = usePremiumAccess();
  const tier = useAccessTier();
  // Tailoring to a job is part of Premium (and so is the whole assistant: the free plan sends nothing, see `locked`).
  const jobTarget = premium === true ? askedTarget : null;
  const tailored = hasJobTarget(jobTarget) && (field === 'summary' || field === 'experience');
  const targetKey = tailored ? `${jobTarget.title}|${jobTarget.keywords.map((k) => k.term).join(',')}` : '';
  const open = useStore(openStore);
  const signedOut = useSignedIn() === false;
  const needsPremium = !signedOut && premium === false; // signed in on the free plan: no AI suggestions
  const locked = signedOut || needsPremium; // nothing is sent to the AI
  const quotaHitRef = useRef(0); // when today's allowance was found used up (0 = not)
  const [state, setState] = useState({ status: 'idle', result: null, error: null });
  const [applied, setApplied] = useState(false); // a version was just chosen and nothing has changed since
  const [recheck, setRecheck] = useState(0);
  const analyzedRef = useRef(null); // the exact text the current result was made for
  const abortRef = useRef(null);
  const immediateRef = useRef(false); // true right after "Try again": no typing pause
  const runRequestedRef = useRef(false); // true after the AI button (or "Try again") is tapped, until that review starts
  const bodyId = useRef(null);
  if (bodyId.current === null) {
    panelCount += 1;
    bodyId.current = `writing-assistant-${panelCount}`;
  }

  // A review starts when the AI button is tapped (or, with AUTO_RUN, a moment after the last keystroke). Typing while one
  // is in flight cancels it.
  useEffect(() => {
    if (locked) {
      // Signed out, or on the free plan: no review, and nothing from an earlier one stays on screen. Signing in or
      // paying flips `locked` and this runs again.
      runRequestedRef.current = false;
      analyzedRef.current = null;
      setApplied(false);
      setState((s) => (s.status === 'idle' && !s.result && !s.error ? s : { status: 'idle', result: null, error: null }));
      return undefined;
    }
    if (value.trim().length < MIN_CHARS) {
      runRequestedRef.current = false;
      analyzedRef.current = null;
      setApplied(false);
      setState((s) => (s.status === 'idle' && !s.result && !s.error ? s : { status: 'idle', result: null, error: null }));
      return undefined;
    }
    if (Date.now() - quotaHitRef.current < QUOTA_PAUSE_MS) {
      runRequestedRef.current = false;
      return undefined; // allowance used up: the notice stays, nothing is sent
    }
    if (analyzedRef.current === value) {
      // Nothing new to review (a version was just chosen). Clear a stale "reviewing" state.
      setState((s) => (s.status === 'loading' ? { ...s, status: s.result ? 'ready' : 'idle' } : s));
      return undefined;
    }

    setApplied(false);
    if (!AUTO_RUN && !runRequestedRef.current) {
      // Nothing was asked for: typing only hides versions that no longer fit the text. A review the typing cut off
      // must not leave "Reviewing" on screen.
      setState((s) => (s.status === 'loading' ? { ...s, status: s.result ? 'ready' : 'idle' } : s));
      return undefined;
    }
    runRequestedRef.current = false;
    const delay = immediateRef.current ? 0 : TYPING_PAUSE_MS;
    const timer = setTimeout(() => {
      immediateRef.current = false;
      const controller = new AbortController();
      abortRef.current = controller;
      setState((s) => ({ ...s, status: 'loading', error: null }));
      analyzeWriting({ text: value, field, jobTitle, jobTarget, signal: controller.signal })
        .then((result) => {
          analyzedRef.current = value;
          setState({ status: 'ready', result: { ...result, forText: value }, error: null });
        })
        .catch((err) => {
          if (err && err.name === 'AbortError') return; // the text changed again: a newer review follows
          if (err && err.code === 'quota') quotaHitRef.current = Date.now();
          if (err && err.code === 'premium') setPremiumAccess(false); // the server says this plan cannot use that: the builder checks the plan again
          setState((s) => ({ status: 'error', result: s.result, error: err }));
        });
    }, delay);

    return () => {
      clearTimeout(timer);
      if (abortRef.current) abortRef.current.abort();
    };
    // field and jobTitle are read when the review starts; changing them alone does not re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, recheck, locked]);

  // A new plan (a payment just went through) lifts the daily limit: ask again.
  useEffect(() => {
    if (!quotaHitRef.current) return;
    quotaHitRef.current = 0;
    analyzedRef.current = null;
    if (!AUTO_RUN) {
      // The limit is lifted: clear the notice and let the person tap the AI button when they want a review.
      setState((s) => (s.status === 'error' ? { status: s.result ? 'ready' : 'idle', result: s.result, error: null } : s));
      return;
    }
    immediateRef.current = true;
    setRecheck((n) => n + 1);
  }, [tier]);

  // A different job target means the versions already shown are for the old one: review again.
  const targetSeenRef = useRef(targetKey);
  useEffect(() => {
    if (targetSeenRef.current === targetKey) return;
    targetSeenRef.current = targetKey;
    analyzedRef.current = null;
    if (!AUTO_RUN) {
      // The versions shown were written for the old job: drop them. The AI button makes new ones.
      setState((s) => (s.result ? { status: 'idle', result: null, error: null } : s));
      return;
    }
    immediateRef.current = true;
    setRecheck((n) => n + 1);
  }, [targetKey]);

  const checkAgain = () => {
    analyzedRef.current = null;
    immediateRef.current = true;
    runRequestedRef.current = true;
    setRecheck((n) => n + 1);
  };

  const toggleOpen = () => openStore.set(!openStore.get());

  const takeRewrite = (rewrite) => {
    if (!onChange) return;
    // A chosen version goes in as bullets, one per line. The summary stays as written.
    const bulleted = field === 'summary' ? rewrite : String(rewrite)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `- ${line.replace(/^[-•*]\s+/, '')}`)
      .join('\n');
    analyzedRef.current = bulleted; // the chosen text is final: no new review until it is edited
    setApplied(true);
    onChange(bulleted);
  };

  const result = state.result;
  const hasText = value.trim().length >= MIN_CHARS;
  const loading = state.status === 'loading';

  // The small AI button: review this text now, and open the panel so the versions are in view.
  const runNow = () => {
    if (locked || !hasText || loading) return;
    analyzedRef.current = null;
    immediateRef.current = true;
    runRequestedRef.current = true;
    if (!openStore.get()) openStore.set(true);
    setRecheck((n) => n + 1);
  };

  // The versions describe the text as it was reviewed: once it changes they are hidden until the next review.
  const rewrites = !locked && result && result.forText === value
    ? (result.rewrites || []).filter((r) => r.text.trim() !== value.trim())
    : [];

  // Questions about lines with no scale or result. Like the versions, they describe the text as it was reviewed.
  const needs = !locked && result && result.forText === value && Array.isArray(result.needs) ? result.needs : [];

  const reviewedThisText = state.status === 'ready' && result && result.forText === value;
  let message = null;
  if (!hasText) message = tailored
    ? 'Write a sentence or two, then tap AI for three versions tailored to this job.'
    : 'Write a sentence or two, then tap AI for three polished versions to choose from.';
  else if (applied) message = AUTO_RUN ? 'Version applied. Edit the text any time and new versions will appear.' : 'Version applied. Edit the text, then tap AI for new versions.';
  else if (reviewedThisText && rewrites.length === 0) message = 'Nicely written. No changes needed.';
  else if (!AUTO_RUN && !loading && state.status !== 'error' && rewrites.length === 0) {
    message = result ? 'You changed the text. Tap AI for new versions.' : 'Tap AI to get three polished versions of this text.';
  }
  if (locked) message = null; // the upgrade note below takes its place

  return (
    <div role="region" aria-label="Writing assistant" className="border border-slate-200 rounded-md bg-white overflow-hidden">
      {/* The header is the hide/show button (an easy target on a phone) with the small AI button beside it. */}
      <div className={`flex items-stretch bg-slate-50 ${open ? 'border-b border-slate-200' : ''}`}>
      <button
        type="button"
        onClick={toggleOpen}
        aria-expanded={open}
        aria-controls={bodyId.current}
        className={`min-w-0 flex-1 min-h-[44px] px-3 py-2 flex items-center gap-2.5 text-left hover:bg-slate-100 transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#d9856b]`}
      >
        <Sparkle />
        <span className="truncate text-xs font-semibold text-slate-700 uppercase tracking-wide">Writing assistant</span>
        {tailored && !locked && (
          <span className="hidden sm:inline-flex shrink-0 items-center rounded-full bg-[#d9856b]/15 px-2 py-0.5 text-[11px] font-semibold text-[#8f4631]">
            Tailored to job
          </span>
        )}
        {/* Phones get icons only (a count badge, a spinner, a chevron); the words come back from the sm
            breakpoint up and stay in the page for screen readers. */}
        <span aria-live="polite" className="shrink-0">
          {loading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 whitespace-nowrap">
              <Spinner />
              <span className="sr-only sm:not-sr-only">Reviewing…</span>
            </span>
          )}
          {!loading && rewrites.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap">
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#d9856b]/15 text-[#8f4631] text-[11px] font-bold">
                {rewrites.length}
              </span>
              <span className="sr-only sm:not-sr-only">{rewrites.length === 1 ? 'version ready' : 'versions ready'}</span>
            </span>
          )}
          {locked && (
            <span className="inline-flex items-center gap-1.5 text-xs text-[#8f4631] whitespace-nowrap">
              <Lock />
              <span className="sr-only sm:not-sr-only">{signedOut ? 'Sign in' : 'Premium'}</span>
            </span>
          )}
          {!locked && !loading && state.status === 'error' && (
            <span className="text-xs text-amber-700 whitespace-nowrap">
              <span className="sr-only sm:not-sr-only">Unavailable</span>
              <span className="sm:hidden" aria-hidden="true">!</span>
            </span>
          )}
        </span>
        <span className="ml-auto shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
          <span className="sr-only sm:not-sr-only">{open ? 'Hide' : 'Show'}</span>
          <Chevron open={open} />
        </span>
      </button>
        {!locked && (
          <div className="flex items-center pl-1 pr-2 sm:pr-3">
            <button
              type="button"
              onClick={runNow}
              disabled={!hasText || loading}
              aria-label="Improve this text with AI"
              title={hasText ? 'Improve this text with AI' : 'Write a sentence or two first'}
              className={AI_BUTTON}
            >
              <SparkleWhite />
              AI
            </button>
          </div>
        )}
      </div>

      {open && (
        <div id={bodyId.current}>
          {signedOut && (
            <div className="px-2.5 py-3 sm:px-3 flex flex-col gap-2">
              <p className="text-xs leading-relaxed text-slate-600">
                Sign in to get started. AI suggestions are part of Premium: three polished versions of your text to choose from.
              </p>
              <div>
                <button type="button" onClick={requestSignIn} className={PRIMARY_BUTTON}>
                  Sign in
                </button>
              </div>
            </div>
          )}

          {needsPremium && (
            <div className="px-2.5 py-3 sm:px-3 flex flex-col gap-2">
              <p className="text-xs leading-relaxed text-slate-600">
                AI suggestions are part of Premium: three polished versions of what you wrote, tailored to the job you are applying for,
                on our strongest AI. Pay once for 7, 14 or 30 days. Nothing renews on its own.
              </p>
              <div>
                <button type="button" onClick={requestUpgrade} className={PRIMARY_BUTTON}>
                  Get Premium
                </button>
              </div>
            </div>
          )}

          {message && <p className="px-2.5 py-2.5 sm:px-3 text-xs text-slate-500">{message}</p>}

          {hasText && loading && rewrites.length === 0 && <Skeleton />}

          {state.status === 'error' && !locked && (
            <div className="px-2.5 py-3 sm:px-3 flex flex-col gap-2 border-b border-slate-100">
              <p className="text-xs leading-relaxed text-amber-700">
                {state.error && state.error.code === 'quota'
                  ? state.error.message || ERROR_TEXT.quota
                  : ERROR_TEXT[state.error && state.error.code] || ERROR_TEXT.unavailable}
              </p>
              {/* A used-up allowance is fixed by waiting until midnight, not by retrying. */}
              {state.error && state.error.code === 'quota' ? null : (
                /* An expired sign-in cannot be fixed by retrying: the message says to sign in again. */
                !(state.error && state.error.code === 'signin') && (
                  <div>
                    <button type="button" onClick={checkAgain} className={PRIMARY_BUTTON}>
                      Try again
                    </button>
                  </div>
                )
              )}
            </div>
          )}

          {rewrites.length > 0 && (
            <div className={`px-1.5 py-3 sm:px-3 bg-[#d9856b]/5 flex flex-col gap-2.5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
              {rewrites.map((r, i) => (
                <div key={r.id} className="flex flex-col gap-2 bg-white border border-[#d9856b]/25 rounded-md px-2.5 py-2.5 sm:px-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 min-w-0 text-xs font-semibold text-[#8f4631]">
                      <span className="inline-flex items-center justify-center h-5 w-5 rounded-full bg-[#d9856b]/15 text-[11px] shrink-0">
                        {i + 1}
                      </span>
                      <span className="truncate">{r.label}</span>
                    </span>
                    <button type="button" onClick={() => takeRewrite(r.text)} className={`shrink-0 ${PRIMARY_BUTTON}`}>
                      Use this version
                    </button>
                  </div>
                  <p className="text-sm leading-snug text-slate-700 whitespace-pre-wrap break-words">{r.text}</p>
                  {r.why && <p className="text-xs leading-snug text-slate-500">{r.why}</p>}
                  {Array.isArray(r.adds) && r.adds.length > 0 && (
                    <p className="text-xs text-slate-500">
                      Adds from the job: <span className="font-medium text-[#8f4631]">{r.adds.join(', ')}</span>
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {needs.length > 0 && (
            <div className={`px-1.5 py-3 sm:px-3 border-t border-slate-100 transition-opacity ${loading ? 'opacity-60' : ''}`}>
              <p className="text-xs font-semibold text-slate-700">Make it stronger</p>
              <p className="mt-0.5 text-xs leading-snug text-slate-500">
                Employers notice real numbers. If you know the answer to one of these, add it to that line yourself.
              </p>
              <ul className="mt-2 flex flex-col gap-2">
                {needs.map((n) => (
                  <li key={n.line} className="rounded-md border border-slate-100 bg-slate-50 px-2.5 py-2 sm:px-3">
                    <p className="text-xs italic leading-snug text-slate-500 break-words">“{n.line}”</p>
                    <p className="mt-0.5 text-sm leading-snug text-slate-700">{n.ask}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}

        </div>
      )}
    </div>
  );
};

export default SpellCheckPanel;
