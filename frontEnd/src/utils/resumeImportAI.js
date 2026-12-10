/*
  Client for the AI reader of uploaded resumes (the FastAPI backend, routers/resume_import_ai.py). Premium only.

    readResumeWithAI({ text, signal }) -> { personal, summary, experiences, educations, skills, projects,
                                            certificates, languages, hobbies, references }

  The answer has the shape of resumeTextParser.parseResumeBlocks, and the server has already thrown away anything
  that is not in the text it was sent. resumeParser.js merges it with the browser's own reading (resumeReconcile.js).

  Same rules as jobMatchAI.js: the Groq key lives on the server, the request carries the short-lived "AI pass" from
  the accounts server (getAiPass), never the sign-in token, and the codes match the other AI features:
    'signin' | 'premium' | 'quota' | 'busy' | 'timeout' | 'offline' | 'unavailable' | 'unreadable'
  The import never fails because of these: it falls back to the browser's reading and tells the person why.
*/

import { getToken } from '../api/auth';
import { getAiPass, forgetAiPass, readQuota, PaymentApiError } from '../api/payments';

const API_ORIGIN = (import.meta.env?.VITE_API_URL || 'https://remopdf-backend.onrender.com').replace(/\/$/, '');
const URL_IMPORT = `${API_ORIGIN}/api/resume-import/ai`;

// The server tries the model twice at most, 30 s each; the first request can also wake a sleeping Render service.
const TIMEOUT_MS = 75000;

export class ResumeImportAIError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ResumeImportAIError';
    this.code = code;
  }
}

async function passOrThrow() {
  try {
    return await getAiPass();
  } catch (err) {
    if (err instanceof PaymentApiError) {
      if (err.status === 401) throw new ResumeImportAIError('signin', 'Sign in to let the AI check your import.');
      if (err.status === 403) throw new ResumeImportAIError('premium', 'The AI check is a Premium feature.');
      if (err.status === 0) throw new ResumeImportAIError('offline', 'Could not reach the accounts server.');
    }
    throw new ResumeImportAIError('unavailable', 'The AI check is unavailable right now.');
  }
}

// Developer hint only: the server answers {"detail": "..."} or {"detail": {"code", "message"}}.
async function readDetail(res) {
  let raw = '';
  try {
    raw = await res.text();
  } catch {
    return { code: '', message: '' };
  }
  try {
    const detail = JSON.parse(raw).detail;
    if (detail && typeof detail === 'object') return { code: String(detail.code || ''), message: String(detail.message || '') };
    return { code: '', message: String(detail || raw).slice(0, 200) };
  } catch {
    return { code: '', message: raw.slice(0, 200) };
  }
}

export async function readResumeWithAI({ text, signal } = {}) {
  const body = typeof text === 'string' ? text.trim() : '';
  if (body.length < 80) throw new ResumeImportAIError('unreadable', 'There is not enough text in that file for the AI to read.');
  if (!getToken()) throw new ResumeImportAIError('signin', 'Sign in to let the AI check your import.');

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const send = (pass) =>
      fetch(URL_IMPORT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pass}` },
        body: JSON.stringify({ text: body }),
        signal: controller.signal,
      });

    let res;
    try {
      res = await send(await passOrThrow());
      if (res.status === 401) {
        forgetAiPass(); // the pass ran out between two requests: get a fresh one and try once more
        res = await send(await passOrThrow());
      }
    } catch (err) {
      if (err instanceof ResumeImportAIError) throw err;
      if (err && err.name === 'AbortError') {
        if (timedOut) throw new ResumeImportAIError('timeout', 'The AI check took too long.');
        throw err; // the person cancelled the import: let the caller ignore this
      }
      throw new ResumeImportAIError('offline', 'Could not reach the AI service.');
    }

    if (res.status === 401) throw new ResumeImportAIError('signin', 'Sign in to let the AI check your import.');
    if (res.status === 403) throw new ResumeImportAIError('premium', 'The AI check is a Premium feature.');
    if (res.status === 429) {
      const quota = await readQuota(res);
      if (quota) throw new ResumeImportAIError('quota', quota.message || 'You have used today’s AI actions.');
      throw new ResumeImportAIError('busy', 'Too many requests in a short time.');
    }
    if (!res.ok) {
      const { code, message } = await readDetail(res);
      if ((res.status === 400 || res.status === 502) && code === 'unreadable') {
        throw new ResumeImportAIError('unreadable', message || 'The AI could not read details from that resume.');
      }
      console.warn(`[resume import] ${res.status} from ${URL_IMPORT}${message ? `: ${message}` : ''}`);
      throw new ResumeImportAIError('unavailable', 'The AI check is unavailable right now.');
    }

    let json;
    try {
      json = await res.json();
    } catch {
      throw new ResumeImportAIError('unavailable', 'The AI check sent back something unreadable.');
    }
    return json && typeof json === 'object' ? json : {};
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** One short line a person can read when the AI check was skipped. */
export const aiSkippedNote = (code) =>
  ({
    signin: 'Sign in to let the AI check your import.',
    premium: 'The AI check is part of Premium.',
    quota: 'Today’s AI actions are used up, so this was read without the AI check.',
    busy: 'The AI check was busy, so this was read without it.',
    timeout: 'The AI check took too long, so this was read without it.',
    offline: 'The AI check could not be reached, so this was read without it.',
    unreadable: 'The AI could not make sense of this file, so it was read without the AI check.',
  })[code] || 'The AI check is unavailable right now, so this was read without it.';
