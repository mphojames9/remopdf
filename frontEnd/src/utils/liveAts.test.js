// Run with:  node --test liveAts.test.js   (from this folder; needs nothing installed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeBuilder, diffAnalysis, resumeToCheckerText, columnLayoutFor, jobTextFromTarget } from './liveAts.js';

const NOW = new Date('2026-12-12T00:00:00Z');
const base = () => ({
  personal: { firstName: 'Mpho', lastName: 'Matli', city: 'Johannesburg', province: 'Gauteng', email: 'mpho@example.com', phone: '+27 82 555 0123', websites: [] },
  summary: 'Operations analyst with ten years of experience in reporting, planning and process improvement across logistics and retail teams.',
  experiences: [
    { title: 'Analyst', employer: 'Acme', location: 'Johannesburg', startMonth: '01', startYear: '2021', endMonth: '', endYear: '', current: true, achievements: '- Managed a team of 8 analysts\n- Reduced reporting time by 30%\n- Built weekly dashboards for 12 branches' },
    { title: 'Clerk', employer: 'Beta', location: 'Pretoria', startMonth: '03', startYear: '2018', endMonth: '12', endYear: '2020', current: false, achievements: '- Delivered 40 audits a quarter' },
  ],
  education: [{ institution: 'University of Pretoria', degree: 'BCom', field: 'Accounting', gradMonth: '11', gradYear: '2017' }],
  skills: ['Excel', 'SQL', 'Power BI', 'Reporting', 'Planning'].map((text) => ({ text })),
});

test('builder data becomes text with standard headings and month-name dates', () => {
  const t = resumeToCheckerText(base());
  assert.match(t, /^Mpho Matli\nJohannesburg, Gauteng \| mpho@example.com \| \+27 82 555 0123/);
  assert.match(t, /WORK EXPERIENCE/);
  assert.match(t, /Jan 2021 – Present/);
  assert.match(t, /Mar 2018 – Dec 2020/);
  assert.match(t, /SKILLS\nExcel, SQL, Power BI, Reporting, Planning/);
});

test('scores a complete builder resume without a job', () => {
  const r = analyzeBuilder({ data: base(), template: 'ats-clean', now: NOW });
  assert.equal(r.readable, true);
  assert.equal(r.mode, 'resume');
  assert.ok(r.score >= 70, `score ${r.score}`);
});

test('a two-column template holds the score at 84 and a one-column one does not', () => {
  assert.equal(columnLayoutFor('ats-clean'), null);
  assert.ok(columnLayoutFor('parchment'));
  const two = analyzeBuilder({ data: base(), template: 'parchment', now: NOW });
  assert.ok(two.score <= 84);
  assert.ok(two.fixFirst.some((f) => f.id === 'readable') || two.score <= 84);
});

test('an almost empty resume is not scored as readable', () => {
  assert.equal(analyzeBuilder({ data: { personal: { firstName: 'A' } }, template: 'ats-clean', now: NOW }).readable, false);
});

test('adding a figure to a bullet shows up as a fixed item and a higher score', () => {
  const a = base();
  a.experiences[0].achievements = '- Managed analysts\n- Reduced reporting time\n- Built weekly dashboards';
  a.experiences[1].achievements = '- Delivered audits';
  const before = analyzeBuilder({ data: a, template: 'ats-clean', now: NOW });
  const b = base();
  const after = analyzeBuilder({ data: b, template: 'ats-clean', now: NOW });
  assert.ok(after.score > before.score);
  const feed = diffAnalysis(before, after);
  assert.ok(feed.some((i) => i.id === 'results.figures' && i.kind === 'fixed' && i.delta > 0), JSON.stringify(feed));
  const back = diffAnalysis(after, before);
  assert.ok(back.some((i) => i.id === 'results.figures' && i.kind === 'slipped' && i.delta < 0));
});

test('no feed when nothing changed or the resume was not readable', () => {
  const r = analyzeBuilder({ data: base(), template: 'ats-clean', now: NOW });
  assert.deepEqual(diffAnalysis(r, r), []);
  assert.deepEqual(diffAnalysis(null, r), []);
});

test('a saved job target switches on keyword scoring', () => {
  const d = base();
  d.jobTarget = { title: 'Data Analyst', keywords: [{ term: 'SQL', must: true }, { term: 'Power BI' }, { term: 'Python' }], requirements: ['3+ years of experience in data analysis and reporting'], duties: ['Build dashboards and reports for senior management'] };
  assert.ok(jobTextFromTarget(d.jobTarget).length >= 40);
  const r = analyzeBuilder({ data: d, template: 'ats-clean', now: NOW });
  assert.equal(r.mode, 'job');
  assert.ok(r.keywords && r.keywords.missing.some((k) => /python/i.test(k.term)));
});
