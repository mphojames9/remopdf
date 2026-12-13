// Rules for notifications, in one place and with no database or Express in here, so they are tested on their own
// (see lib/notifications.test.js: node --test lib/notifications.test.js).

export const TONES = ['info', 'success', 'warning'];

// Who a notification can go to besides one named person. "admin" means every admin; suspended accounts are never included.
export const GROUPS = ['all', 'premium', 'free', 'admin'];

export const LIMITS = { title: 80, message: 1000, link: 300 };

// A notification is deleted this long after it was sent. Three things enforce it, so it holds even if one of them fails:
//   1. a TTL index in the database (models/Notification.js), which MongoDB checks about once a minute,
//   2. a sweep at start-up and every few hours (lib/retention.js), and
//   3. the API itself, which never returns anything past this age (routes/notifications.js).
export const KEEP_DAYS = 30;
export const KEEP_SECONDS = KEEP_DAYS * 24 * 60 * 60;
export const KEEP_MS = KEEP_SECONDS * 1000;

/** Anything created at or before this moment is expired. `now` is a timestamp in milliseconds. */
export const expiryCutoff = (now = Date.now()) => new Date(now - KEEP_MS);

/** True once a notification created at `createdAt` is KEEP_DAYS old. */
export const isExpired = (createdAt, now = Date.now()) => new Date(createdAt).getTime() <= now - KEEP_MS;

// A single send never goes to more people than this. A safety net against a runaway query, not a product limit.
export const MAX_RECIPIENTS = 50000;

const ID_RE = /^[0-9a-f]{24}$/i;
export const isId = (value) => typeof value === 'string' && ID_RE.test(value);

// Control characters (except newline) have no place in a message and can confuse some screens.
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0009\u000B-\u001F\u007F]/g;

export const cleanTitle = (value) =>
  typeof value === 'string' ? value.replace(CONTROL_RE, ' ').trim().replace(/\s+/g, ' ').slice(0, LIMITS.title) : '';

// Keeps line breaks (at most one blank line in a row), removes everything else odd.
export const cleanMessage = (value) =>
  typeof value === 'string'
    ? value
        .replace(/\r\n?/g, '\n')
        .replace(CONTROL_RE, ' ')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
        .slice(0, LIMITS.message)
    : '';

/**
 * A link may only be a path inside RemoPDF ("/ResumeBuilder", "/#pricing") or an https address. Anything else
 * ("javascript:", "data:", "//evil.example", "http:") is refused, because the link is shown to people as a button.
 * Returns { ok: true, value } (value is '' when there is no link) or { ok: false }.
 */
export function cleanLink(value) {
  if (value === undefined || value === null || value === '') return { ok: true, value: '' };
  if (typeof value !== 'string') return { ok: false };
  const link = value.trim();
  if (link === '') return { ok: true, value: '' };
  if (link.length > LIMITS.link || /[\s\u0000-\u001F\u007F]/.test(link)) return { ok: false };

  if (link.startsWith('/')) return link.startsWith('//') || link.includes('\\') ? { ok: false } : { ok: true, value: link };

  try {
    const url = new URL(link);
    return url.protocol === 'https:' && url.hostname.includes('.') ? { ok: true, value: url.toString() } : { ok: false };
  } catch {
    return { ok: false };
  }
}

/**
 * Checks what an admin sent to POST /api/admin/notifications.
 *   { audience: { type: 'user', userId } | { type: 'group', group }, title, message, tone?, link? }
 * Returns { ok: true, value: { audience, title, message, tone, link } } or { ok: false, message }.
 */
export function parseNotificationInput(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { ok: false, message: 'Send the notification as JSON.' };

  const title = cleanTitle(body.title);
  if (!title) return { ok: false, message: 'Add a title.' };
  const message = cleanMessage(body.message);
  if (!message) return { ok: false, message: 'Write the message.' };

  const tone = body.tone === undefined || body.tone === '' ? 'info' : body.tone;
  if (!TONES.includes(tone)) return { ok: false, message: 'Tone must be info, success or warning.' };

  const link = cleanLink(body.link);
  if (!link.ok) return { ok: false, message: 'The link must start with / (a page on RemoPDF) or https://.' };

  const target = body.audience;
  if (target === null || typeof target !== 'object' || Array.isArray(target)) return { ok: false, message: 'Choose who this goes to.' };

  let audience;
  if (target.type === 'user') {
    if (!isId(target.userId)) return { ok: false, message: 'Choose the person this goes to.' };
    audience = { type: 'user', userId: target.userId };
  } else if (target.type === 'group') {
    if (!GROUPS.includes(target.group)) return { ok: false, message: 'Choose a group to send to.' };
    audience = { type: 'group', group: target.group };
  } else {
    return { ok: false, message: 'Choose who this goes to.' };
  }

  return { ok: true, value: { audience, title, message, tone, link: link.value } };
}
