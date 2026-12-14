// Run with:  node --test reviewFairness.test.js   (from this folder; needs nothing installed)
// Cases where the review was unfair to a real developer resume.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasResultFigure, needsFigure, titleMatch, titleOptions } from './atsScore.js';
import { scoreMatch } from './scoreMatch.js';
import { reviewCv } from './cvVerdict.js';

const NOW = new Date(2026, 11, 14);
const job = (title, employer, startMonth, startYear, endMonth, endYear, achievements = '', current = false) => ({ id: employer + title, title, employer, startMonth, startYear, endMonth, endYear, current, achievements });
const certificate = (name, date = '') => ({ id: name, name, issuer: 'ALX', date, description: '' });
const resume = (over = {}) => ({
  personal: { profession: 'Full-Stack Software Engineer', email: 'a@gmail.com', phone: '0821234567' },
  summary: 'Software engineer who designs, builds and ships web products, and tests them carefully before release.',
  experiences: [
    job('Senior Production Manager', 'Beekman', '', '2017', '', '2022', 'Managed daily manufacturing to meet production targets'),
    job('Web Developer Intern', 'Sandtech', '10', '2024', '11', '2024', 'Built responsive web interfaces using HTML, CSS and JavaScript'),
    job('Founder and Full-Stack Developer', 'RemoPDF', '12', '2025', '', '', 'Wrote 400 automated tests', true),
  ],
  education: [{ id: 'e1', degree: 'Diploma in Management', institution: 'INTEC College', gradYear: '2018' }],
  certificates: { enabled: true, items: [certificate('12-month Software Engineering Certificate', '2024')] },
  skills: ['React', 'Git', 'HTML', 'CSS', 'JavaScript'].map((text) => ({ id: text, text })),
  ...over,
});
const target = (terms) => ({ title: 'Junior Software Developer / Full-Stack Developer Intern', requirements: [], keywords: terms.map((term) => ({ term, kind: 'credential' })) });
const missing = (terms, data = resume()) => scoreMatch(target(terms), data).keywords.missing.map((k) => k.term);

test('a subject qualification is met by a certificate or education entry in that subject', () => {
  assert.deepEqual(missing(['IT qualifications', 'software development certificates']), []);
});

test('it is not met when nothing in that subject is listed, or a named certificate is asked for', () => {
  const none = resume({ certificates: { enabled: true, items: [] } });
  assert.deepEqual(missing(['IT qualifications', 'software development certificates'], none), ['IT qualifications', 'software development certificates']);
  assert.deepEqual(missing(['AWS certification', 'IT degree']), ['AWS certification', 'IT degree']);
  const hidden = resume({ certificates: { enabled: false, items: [certificate('Software Engineering Certificate')] } });
  assert.equal(scoreMatch(target(['software certificate']), hidden).requirements.outcomes.size, 0);
});

test('a gap with a certificate inside it is a small point, and a typed year is never turned into a month', () => {
  const data = resume({ experiences: resume().experiences.slice(0, 2) });
  data.experiences[1] = { ...data.experiences[1], current: true };
  const f = [...reviewCv(data, { now: NOW }).fixes, ...reviewCv(data, { now: NOW }).cleanups].find((x) => x.id === 'timeline');
  assert.equal(f.impact, 'low');
  assert.match(f.body, /Beekman ends in 2022 and Sandtech starts in Oct 2024, at least 21 months/);
  assert.match(f.body, /“12-month Software Engineering Certificate” \(2024\).*under Certificates/);
});

test('technical design lines are not asked for a figure; management and outcome lines still are', () => {
  assert.equal(needsFigure('Built responsive web interfaces using HTML and CSS', 'Web Developer Intern'), false);
  assert.equal(needsFigure('Reduced API response time', 'Developer'), true);
  assert.equal(needsFigure('Led the server team', 'Restaurant Manager'), true);
  assert.equal(hasResultFigure('Led three Assistant Managers and their teams'), true);
  assert.equal(hasResultFigure('Added two-factor sign-in'), false);
});

test('a title with two alternatives is met by either, without the word intern or junior', () => {
  const t = 'Junior Software Developer / Full-Stack Developer Intern';
  assert.deepEqual(titleOptions(t), ['Software Developer', 'Full-Stack Developer']);
  assert.equal(titleMatch({ title: t }, resume()).value, 1);
  assert.equal(titleMatch({ title: 'Software Developer' }, { personal: { profession: 'Software Engineer' } }).value, 1);
  assert.deepEqual(titleOptions('UI / UX Designer'), ['UI']);
});
