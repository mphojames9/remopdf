// Run with:  node --test atsChecker.test.js   (from this folder; needs nothing installed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeResume, extractJobKeywords, guessJobTitle } from './atsChecker.js';

const NOW = new Date('2026-12-11T00:00:00Z');

const GOOD = `Thandi Mokoena
Johannesburg, Gauteng | thandi.mokoena@example.com | +27 82 555 0123 | linkedin.com/in/thandimokoena

PROFESSIONAL SUMMARY
Sales consultant with six years of experience in call centre and retail environments. Strong in customer service, negotiation and account management, with a record of beating monthly targets.

WORK EXPERIENCE
Sales Call Centre Consultant | Manpower SA | Johannesburg
Jan 2021 – Present
- Managed a portfolio of 120 key accounts and grew revenue by 18% in 2025
- Negotiated renewals worth R2.4 million with corporate clients
- Trained 6 new consultants on the CRM and Microsoft Excel reporting
- Reduced average call handling time by 22 seconds through script changes

Customer Service Agent | Vodacom | Pretoria
Mar 2018 – Dec 2020
- Resolved 40 customer queries a day with a 96% satisfaction score
- Handled escalations and coordinated with the billing team
- Delivered weekly reports to the supervisor

EDUCATION
National Diploma in Marketing, Tshwane University of Technology, 2017
Matric, Pretoria High School, 2013

SKILLS
Customer service, Negotiation, Account management, CRM, Microsoft Excel, Telesales, Reporting, Time management

LANGUAGES
English, Zulu, Afrikaans
`;

const JOB = `Sales Call Centre Consultant
Manpower SA - Johannesburg

About us
We are a growing recruitment company.

Responsibilities
- Handle inbound and outbound calls and drive telesales
- Manage key accounts and grow customer relationships
- Report weekly on sales targets

Requirements
- Matric is required, a diploma is an advantage
- Minimum 3 years of call centre experience
- Strong negotiation and customer service skills
- Proficient in Microsoft Excel and CRM systems
- Salesforce experience is a plus
`;

test('a clear, complete resume scores well and reads as readable', () => {
  const r = analyzeResume({ text: GOOD, now: NOW });
  assert.equal(r.readable, true);
  assert.equal(r.mode, 'resume');
  assert.ok(r.score >= 80, `expected a strong score, got ${r.score}`);
  assert.equal(r.parts.reduce((s, p) => s + p.weight, 0), 100);
  const sections = r.parts.find((p) => p.id === 'sections');
  assert.ok(sections.value > 0.9);
  assert.ok(r.stats.years >= 8 && r.stats.years <= 9.5, `years ${r.stats.years}`);
});

test('a scan or picture with no text is reported as unreadable, not scored', () => {
  const r = analyzeResume({ text: '   \n  ', now: NOW });
  assert.equal(r.readable, false);
  assert.equal(r.score, 0);
});

test('a thin resume with no headings, no email and no figures scores low and says what to fix', () => {
  const thin = `John Smith\nI am a hard working team player who is responsible for many things at work. I like helping people and I have worked at a shop for a few years doing stock and tills and cleaning and helping the manager with whatever he needs me to do each day of the week. I am looking for a job where I can grow and learn new things and meet new people.`;
  const r = analyzeResume({ text: thin, now: NOW });
  assert.ok(r.score < 50, `expected a low score, got ${r.score}`);
  const ids = r.fixFirst.map((f) => f.id);
  assert.ok(ids.includes('sections') || ids.includes('contact'));
  assert.ok(r.fixFirst.every((f) => f.text));
  const wording = r.parts.find((p) => p.id === 'wording');
  assert.ok(wording.value < 0.7);
});

test('with an advert, keywords and the job title count and weights still add to 100', () => {
  const r = analyzeResume({ text: GOOD, jobText: JOB, now: NOW });
  assert.equal(r.mode, 'job');
  assert.equal(r.parts.reduce((s, p) => s + p.weight, 0), 100);
  assert.ok(r.keywords.covered.length >= 4, JSON.stringify(r.keywords.covered));
  const missing = r.keywords.missing.map((k) => k.term.toLowerCase());
  assert.ok(missing.includes('salesforce'), `missing: ${missing.join(', ')}`);
  assert.equal(r.title, 'Sales Call Centre Consultant');
  assert.equal(r.parts.find((p) => p.id === 'title').value, 1);
});

test('the advert’s years of experience and education level are judged against the resume', () => {
  const r = analyzeResume({ text: GOOD, jobText: JOB, now: NOW });
  const exp = r.qualifications.find((q) => q.kind === 'experience');
  const edu = r.qualifications.find((q) => q.kind === 'education');
  assert.equal(exp.status, 'met');
  assert.equal(edu.status, 'met');
  assert.match(edu.required, /Matric/);

  const junior = GOOD.replace(/Jan 2021 – Present/, 'Jan 2026 – Present').replace(/Mar 2018 – Dec 2020/, 'Mar 2025 – Dec 2025');
  const short = analyzeResume({ text: junior, jobText: JOB, now: NOW });
  assert.equal(short.qualifications.find((q) => q.kind === 'experience').status, 'short');

  const degreeJob = JOB.replace('Matric is required, a diploma is an advantage', 'A degree is required');
  const gap = analyzeResume({ text: GOOD, jobText: degreeJob, now: NOW });
  const eduGap = gap.qualifications.find((q) => q.kind === 'education');
  assert.equal(eduGap.status, 'short');
  assert.match(eduGap.note, /Degree/);
});

test('extractJobKeywords finds skills and tools, marks the required ones, and skips filler', () => {
  const terms = extractJobKeywords(JOB);
  const names = terms.map((t) => t.term.toLowerCase());
  assert.ok(names.includes('negotiation'));
  assert.ok(names.includes('microsoft excel'));
  assert.ok(names.includes('salesforce'));
  assert.ok(!names.includes('experience'));
  assert.ok(!names.includes('requirements'));
  assert.ok(terms.find((t) => t.term.toLowerCase() === 'negotiation').must);
  // "key accounts" is a duty, not a requirement.
  assert.equal(terms.find((t) => t.term.toLowerCase() === 'key accounts').must, false);
});

test('"I excel at sales" does not count as Microsoft Excel', () => {
  const text = GOOD.replace('Microsoft Excel reporting', 'reporting').replace(', Microsoft Excel,', ',').replace('I', 'I');
  const flattering = text.replace('Sales consultant', 'I excel at sales as a consultant');
  const r = analyzeResume({ text: flattering, jobText: JOB, now: NOW });
  const excel = [...r.keywords.covered, ...r.keywords.missing].find((k) => /excel/i.test(k.term));
  assert.ok(excel && r.keywords.missing.includes(excel), 'Excel should be missing');
});

test('guessJobTitle reads a labelled title or a short first line, and nothing from a paragraph', () => {
  assert.equal(guessJobTitle('Job title: Bookkeeper\nWe need someone to do the books for our busy office.'), 'Bookkeeper');
  assert.equal(guessJobTitle('Senior Accountant\nAbout us...'), 'Senior Accountant');
  assert.equal(guessJobTitle('We are a fast growing company that is looking for a person to join our team in Durban and help us.'), '');
});

test('a PDF whose text runs down one column then jumps to the top of the next is flagged; a page break is not', () => {
  const col = (n, x, y0) => Array.from({ length: n }, (_, i) => ({ text: 'line', textX: x, y: y0 - i * 15 }));
  const single = [...col(20, 90, 700), ...col(20, 90, 700)]; // two pages, same left edge
  const columns = [...col(20, 90, 700), ...col(20, 300, 700)]; // left column, then right column
  const read = (blocks) => analyzeResume({ text: GOOD, blocks, now: NOW }).parts.find((p) => p.id === 'readable').checks.find((c) => c.id === 'columns');
  assert.equal(read(single).ok, 1);
  assert.ok(read(columns).ok < 0.5);
  assert.match(read(columns).detail, /one column, then another/);
});

test('with no positions and no layout (pasted text) the column check is left out, not guessed', () => {
  const r = analyzeResume({ text: GOOD, now: NOW }).parts.find((p) => p.id === 'readable');
  assert.equal(r.checks.find((c) => c.id === 'columns'), undefined);
  assert.equal(r.checks.find((c) => c.id === 'textboxes'), undefined);
});

test('a Word file laid out as a table, or with text in text boxes, is flagged; a small date table is not', () => {
  const run = (layout) => analyzeResume({ text: GOOD, layout, now: NOW }).parts.find((p) => p.id === 'readable').checks;
  const page = run({ tableColumns: 2, tableShare: 0.95, textBoxes: false });
  assert.ok(page.find((c) => c.id === 'columns').ok < 0.5);
  assert.match(page.find((c) => c.id === 'columns').detail, /table/);
  const dates = run({ tableColumns: 2, tableShare: 0.08, textBoxes: false });
  assert.equal(dates.find((c) => c.id === 'columns').ok, 1);
  const boxes = run({ tableColumns: 0, tableShare: 0, textBoxes: true });
  assert.ok(boxes.find((c) => c.id === 'textboxes').ok < 0.5);
});

test('a driver’s licence on the resume meets "Driver licence" in the advert, and a repeated verb is not a keyword', () => {
  const advert = `Receptionist\nDuties:\nManage the diary. Manage petty cash. Manage the front desk and manage visitors.\nRequirements:\nValid driver's licence\nMicrosoft Excel`;
  const terms = extractJobKeywords(advert).map((k) => k.term.toLowerCase());
  assert.ok(terms.includes('driver licence'));
  assert.ok(!terms.includes('manage'));
  const withLicence = GOOD.replace('Languages', 'LANGUAGES').replace('Time management', "Time management, Driver's licence code B");
  const r = analyzeResume({ text: withLicence, jobText: advert, now: NOW });
  assert.ok(r.keywords.covered.some((k) => /licence/i.test(k.term)), JSON.stringify(r.keywords));
});

test('a short resume that does have words is scored and told it is short, not called unreadable', () => {
  const short = 'Thandi Mokoena\nthandi@example.com\nSkills\nCustomer service, CRM, Excel, Telesales, Reporting\nWork Experience\nConsultant Jan 2021 - Present';
  const r = analyzeResume({ text: short, now: NOW });
  assert.equal(r.readable, true);
  assert.ok(r.parts.find((p) => p.id === 'length').value < 0.5);
});

test('a date that wraps across two lines in a narrow column is read as one date range', () => {
  const wrapped = GOOD.replace('Mar 2018 – Dec 2020', 'Mar\n2018 – Dec 2020');
  const r = analyzeResume({ text: wrapped, now: NOW });
  const consistent = r.parts.find((p) => p.id === 'dates').checks.find((c) => c.id === 'consistent');
  assert.equal(consistent.ok, 1);
  assert.equal(r.stats.years >= 8, true);
});

test('a column layout holds the score at 84 and says so; one column does not', () => {
  const columns = analyzeResume({ text: GOOD, layout: { tableColumns: 2, tableShare: 1, textBoxes: false }, now: NOW });
  assert.ok(columns.score <= 84);
  const one = analyzeResume({ text: GOOD, layout: { tableColumns: 0, tableShare: 0, textBoxes: false }, now: NOW });
  assert.equal(one.capped, '');
  assert.ok(one.score > columns.score);
  assert.equal(columns.capped, one.score > 84 ? 'columns' : '');
});
