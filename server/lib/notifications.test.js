import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLink, cleanMessage, cleanTitle, parseNotificationInput, expiryCutoff, isExpired, KEEP_DAYS, KEEP_MS, KEEP_SECONDS, LIMITS } from './notifications.js';

const ID = '64b7f0c2a1b2c3d4e5f60718';
const valid = { audience: { type: 'group', group: 'premium' }, title: 'Hello', message: 'World' };

test('cleanLink accepts RemoPDF paths and https addresses', () => {
  assert.deepEqual(cleanLink('/ResumeBuilder'), { ok: true, value: '/ResumeBuilder' });
  assert.deepEqual(cleanLink('/#pricing'), { ok: true, value: '/#pricing' });
  assert.deepEqual(cleanLink('https://remopdf.site/about'), { ok: true, value: 'https://remopdf.site/about' });
  assert.deepEqual(cleanLink(''), { ok: true, value: '' });
  assert.deepEqual(cleanLink(undefined), { ok: true, value: '' });
});

test('cleanLink refuses anything that could run code or leave the site sideways', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,hi', '//evil.example', 'http://remopdf.site', 'ftp://x.y', 'https://localhost', '/a b', '/\\evil', 'remopdf.site', 42, {}]) {
    assert.equal(cleanLink(bad).ok, false, String(bad));
  }
  assert.equal(cleanLink(`/${'a'.repeat(LIMITS.link)}`).ok, false);
});

test('cleanTitle and cleanMessage tidy and trim', () => {
  assert.equal(cleanTitle('  Big \n  news  '), 'Big news');
  assert.equal(cleanTitle('x'.repeat(200)).length, LIMITS.title);
  assert.equal(cleanTitle(5), '');
  assert.equal(cleanMessage('a\r\n\r\n\r\n\r\nb  \nc'), 'a\n\nb\nc');
  assert.equal(cleanMessage('x'.repeat(5000)).length, LIMITS.message);
  assert.equal(cleanMessage(null), '');
});

test('parseNotificationInput accepts a group and a single person', () => {
  const group = parseNotificationInput(valid);
  assert.equal(group.ok, true);
  assert.deepEqual(group.value, { audience: { type: 'group', group: 'premium' }, title: 'Hello', message: 'World', tone: 'info', link: '' });

  const one = parseNotificationInput({ ...valid, audience: { type: 'user', userId: ID }, tone: 'warning', link: '/ResumeBuilder' });
  assert.equal(one.ok, true);
  assert.equal(one.value.audience.userId, ID);
  assert.equal(one.value.tone, 'warning');
});

test('parseNotificationInput refuses bad input with a readable message', () => {
  const cases = [
    [null, /JSON/],
    [{ ...valid, title: '   ' }, /title/i],
    [{ ...valid, message: '' }, /message/i],
    [{ ...valid, tone: 'loud' }, /tone/i],
    [{ ...valid, link: 'javascript:alert(1)' }, /link/i],
    [{ ...valid, audience: undefined }, /who/i],
    [{ ...valid, audience: { type: 'group', group: 'everyone-ever' } }, /group/i],
    [{ ...valid, audience: { type: 'user', userId: 'not-an-id' } }, /person/i],
    [{ ...valid, audience: { type: 'user', userId: { $ne: null } } }, /person/i],
  ];
  for (const [input, pattern] of cases) {
    const result = parseNotificationInput(input);
    assert.equal(result.ok, false);
    assert.match(result.message, pattern);
  }
});

test('notifications are kept for exactly 30 days', () => {
  assert.equal(KEEP_DAYS, 30);
  assert.equal(KEEP_SECONDS, 30 * 24 * 60 * 60);
  assert.equal(KEEP_MS, KEEP_SECONDS * 1000);
});

test('expiryCutoff is 30 days before now', () => {
  const now = Date.UTC(2026, 11, 13, 12, 0, 0);
  assert.equal(expiryCutoff(now).toISOString(), '2026-11-13T12:00:00.000Z');
});

test('isExpired: fresh is kept, 30 days old (to the millisecond) and older is gone', () => {
  const now = Date.UTC(2026, 11, 13, 12, 0, 0);
  const ago = (ms) => new Date(now - ms);
  const day = 24 * 60 * 60 * 1000;
  assert.equal(isExpired(ago(0), now), false);
  assert.equal(isExpired(ago(29 * day), now), false);
  assert.equal(isExpired(ago(30 * day - 1), now), false);
  assert.equal(isExpired(ago(30 * day), now), true);
  assert.equal(isExpired(ago(31 * day), now), true);
  assert.equal(isExpired(ago(90 * day), now), true); // the old 90-day limit would still have kept this one
});
