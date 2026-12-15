// Run with:  node --test resumePdfFast.test.js   (from this folder)
// Builds the fast ATS PDF and reads it back the way an applicant tracking system does: by extracting its text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildFastAtsPdf, FastPdfUnsupportedError } from './resumePdfFast.js';

const skillLevelLabel = (r) => ['', 'Novice', 'Beginner', 'Skillful', 'Experienced', 'Expert'][r] || '';
const OPTIONS = {
  title: 'Thandi Mokoena - Resume',
  accentColor: '#ea580c',
  skillLevelLabel,
  languageLevelLabel: (l) => l.level,
  pageNumberText: (page, total) => `Page ${page} of ${total}`,
};

const base = () => ({
  fullName: 'Thandi Mokoena',
  personal: { profession: 'Sales Consultant' },
  contactList: ['thandi@example.com', '+27 82 555 0123', 'Johannesburg, Gauteng', 'linkedin.com/in/thandi'],
  summary: 'Sales consultant with six years of experience in call centre and retail environments.',
  jobs: [
    { id: 1, title: 'Sales Consultant', employer: 'Manpower SA', location: 'Johannesburg', startMonth: 'Jan', startYear: '2021', current: true,
      achievements: '- **Beat targets.** Exceeded the monthly sales target in 14 of 18 months.\n- Trained four new consultants.' },
    { id: 2, title: 'Call Centre Agent', employer: 'Telco Ltd', startYear: '2018', endYear: '2020', achievements: '- Handled 60 calls a day.' },
  ],
  educations: [{ id: 1, degree: 'National Certificate', field: 'Business Administration', institution: 'Boland College', date: 'Dec 2017' }],
  namedSkills: [{ id: 1, text: 'Negotiation', rating: 5 }, { id: 2, text: 'CRM software', rating: 0 }],
  languages: { enabled: true, items: [{ id: 1, name: 'English', level: 'Fluent' }] },
  projects: { enabled: false, items: [] },
  certificates: { enabled: true, items: [{ id: 1, name: 'Customer Service Level 4', issuer: 'Service SETA', date: '2019' }] },
  hobbies: { enabled: false },
  references: { enabled: true, availableUponRequest: true },
  sectionOrder: ['summary', 'experience', 'education', 'skills', 'certificates', 'languages', 'references'],
});

// The PDF's text, one string per page, lines kept apart.
async function textOf(bytes) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i += 1) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(content.items.map((it) => it.str + (it.hasEOL ? '\n' : '')).join(''));
  }
  return pages;
}

test('makes a real PDF whose text reads in order, with standard headings', async () => {
  const bytes = await buildFastAtsPdf(base(), OPTIONS);
  assert.equal(Buffer.from(bytes.slice(0, 4)).toString(), '%PDF');
  const text = (await textOf(bytes)).join('\n');
  const heads = ['Professional Summary', 'Work Experience', 'Education', 'Skills', 'Certificates', 'Languages', 'References'];
  const at = heads.map((h) => text.indexOf(h));
  assert.ok(at.every((i) => i >= 0), `every heading is present: ${at}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'headings follow the chosen section order');
  assert.ok(text.indexOf('Thandi Mokoena') < text.indexOf('Professional Summary'));
});

test('dates stay on the same line as the employer, so a parser cannot detach them', async () => {
  const text = (await textOf(await buildFastAtsPdf(base(), OPTIONS))).join('\n');
  assert.match(text, /Manpower SA · Johannesburg {1,2}\| {1,2}Jan 2021 – Present/);
  assert.match(text, /Telco Ltd {1,2}\| {1,2}2018 – 2020/);
  assert.match(text, /Boland College {1,2}\| {1,2}Dec 2017/);
});

test('bold lead-ins keep their space, bullets are real text, levels are written as words', async () => {
  const text = (await textOf(await buildFastAtsPdf(base(), OPTIONS))).join('\n');
  assert.ok(text.includes('Beat targets. Exceeded'), 'no glued words at a bold/regular boundary');
  assert.ok(text.includes('• Trained four new consultants.'));
  assert.ok(text.includes('Negotiation (Expert)'));
  assert.ok(text.includes('CRM software'), 'a skill with no level is just its name');
  assert.ok(text.includes('English (Fluent)'));
});

test('hidden or empty sections are left out', async () => {
  const data = { ...base(), sectionOrder: ['experience'], projects: { enabled: true, items: [{ id: 1, title: 'X', description: 'Y' }] } };
  const text = (await textOf(await buildFastAtsPdf(data, OPTIONS))).join('\n');
  assert.ok(text.includes('Work Experience'));
  assert.ok(!text.includes('Professional Summary') && !text.includes('Projects') && !text.includes('Education'));
});

test('page numbers appear only when asked for', async () => {
  const withNumbers = (await textOf(await buildFastAtsPdf(base(), OPTIONS))).join('\n');
  assert.ok(withNumbers.includes('Page 1 of 1'));
  const without = (await textOf(await buildFastAtsPdf(base(), { ...OPTIONS, pageNumberText: null }))).join('\n');
  assert.ok(!without.includes('Page 1'));
});

test('a long resume flows onto more pages without stranding a heading at the bottom', async () => {
  const data = base();
  data.jobs = Array.from({ length: 14 }, (_, i) => ({
    id: i, title: `Role ${i}`, employer: `Employer ${i}`, startYear: String(2000 + i), endYear: String(2001 + i),
    achievements: Array.from({ length: 4 }, (__, j) => `- Achievement ${i}.${j} with enough words to need a little room on the line.`).join('\n'),
  }));
  const pages = await textOf(await buildFastAtsPdf(data, OPTIONS));
  assert.ok(pages.length >= 2);
  const heading = /(Work Experience|Education|Skills|Certificates|Languages|References)\s*(Page \d+ of \d+)?\s*$/;
  pages.slice(0, -1).forEach((page, i) => assert.ok(!heading.test(page.trim()), `page ${i + 1} does not end on a heading`));
});

test('accents, curly quotes and dashes are kept; look-alikes are mapped', async () => {
  const data = { ...base(), fullName: 'José Ñandú', summary: 'It’s “fine” – really\u00A0good — café' };
  const text = (await textOf(await buildFastAtsPdf(data, OPTIONS))).join('\n');
  assert.ok(text.includes('José Ñandú'));
  assert.ok(text.includes('It’s “fine” – really good — café'));
});

test('a script the standard fonts cannot write is refused, so the caller can use another export', async () => {
  await assert.rejects(buildFastAtsPdf({ ...base(), fullName: 'Иван Петров' }, OPTIONS), FastPdfUnsupportedError);
  await assert.rejects(buildFastAtsPdf({ ...base(), summary: 'Great at sales 🚀' }, OPTIONS), FastPdfUnsupportedError);
});

test('file properties are set and e-mail / web addresses are clickable', async () => {
  const doc = await PDFDocument.load(await buildFastAtsPdf(base(), OPTIONS));
  assert.equal(doc.getTitle(), 'Thandi Mokoena - Resume');
  assert.equal(doc.getAuthor(), 'Thandi Mokoena');
  const annots = doc.getPage(0).node.lookup(PDFName.of('Annots'));
  const uris = annots.asArray().map((ref) => doc.context.lookup(ref).lookup(PDFName.of('A')).lookup(PDFName.of('URI')).decodeText());
  assert.ok(uris.includes('mailto:thandi@example.com'));
  assert.ok(uris.includes('https://linkedin.com/in/thandi'));
  assert.ok(uris.some((u) => u.startsWith('tel:+27')));
});

test('it is fast', async () => {
  const started = performance.now();
  await buildFastAtsPdf(base(), OPTIONS);
  assert.ok(performance.now() - started < 1500, 'a normal resume is ready in well under 1.5 s even on a cold start');
});
