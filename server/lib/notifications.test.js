import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLink, cleanMessage, cleanTitle, parseNotificationInput, LIMITS } from './notifications.js';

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
