/*
  Run with:  node --test src/utils/resumeImport.test.js

  Resume import (resumeFileText.js, resumeTextParser.js, resumeReconcile.js). The fixtures are shaped like what
  pdf.js really returns for a designed CV (checked against a real one): letter-spaced headings arrive as
  "P R O F I L E" with real spaces, the LinkedIn icon arrives as a lone "in", every page ends with a running
  footer, and the last section is "Additional information". The person in them is made up.
*/
import test from 'node:test';
import assert from 'node:assert/strict';

import { itemsToLines } from './resumeFileText.js';
import { textToBlocks, parseResumeBlocks, blocksToText, collapseSpacedLetters } from './resumeTextParser.js';
import { reconcileParsed, isConfident, mergeExperiences, mergeSkills, mergePersonalFields, overlap } from './resumeReconcile.js';

/* ----------------------------- fixture helpers ----------------------------- */

// A pdf.js text item: [str, x, y, width, height].
const item = ([str, x, y, width = str.length * 4.6, height = 10]) => ({ str, transform: [1, 0, 0, height, x, y], width, height, hasEOL: false });
const items = (...rows) => rows.map(item);

/** One glyph per text item, letter gaps small and word gaps wider (how some generators draw tracked-out text). */
const glyphs = (text, x0, y, { height = 9, glyph = 5, letterGap = 2.2, wordGap = 5.5 } = {}) => {
  const out = [];
  let x = x0;
  for (const ch of text) {
    if (ch === ' ') x += wordGap;
    else {
      out.push(item([ch, x, y, glyph, height]));
      x += glyph + letterGap;
    }
  }
  return out;
};

const page1 = () =>
  items(
    ['JANE SAMPLE', 50, 780, 150, 22],
    // the subtitle: tracked-out words are separate items with a wide gap between them
    ['S E N I O R', 50, 758, 70, 10],
    ['M A N A G E R', 129, 758, 80, 10],
    ['·', 217, 758, 4, 10],
    ['F A C T O R Y', 229, 758, 68, 10],
    ['P R O D U C T I O N', 306, 758, 98, 10],
    // contact line, columns with wide gaps
    ['Springfield North, Springfield, 0152', 50, 736, 150, 9],
    ['+27 74 000 0000', 215, 736, 70, 9],
    ['jane.sample@example.com', 300, 736, 100, 9],
    // the next line starts with the LinkedIn icon's text, in lowercase
    ['in', 50, 720, 8, 9],
    ['linkedin.com/in/jane-sample', 66, 720, 120, 9],
    ['Driver’s Licence: Code C1', 215, 720, 105, 9],
    ['Male', 335, 720, 20, 9],
    ['Age 34', 365, 720, 28, 9],
    // headings are tracked out too: two words, a space item between them
    ['P R O F E S S I O N A L', 50, 690, 91.3, 9],
    [' ', 141.3, 690, 6, 0],
    ['P R O F I L E', 147.2, 690, 50, 9],
    ['Senior manager with eight years in high-volume composite manufacturing, overseeing 48 staff across three', 50, 672, 480, 10],
    ['departments through three assistant managers.', 50, 658, 200, 10],
    ['C O R E', 50, 630, 28, 9],
    ['C O M P E T E N C I E S', 86, 630, 100, 9],
    ['Production:', 50, 612, 52, 9],
    ['Multi-department production, shift scheduling, meeting targets', 110, 612, 280, 9],
    ['Leadership:', 50, 598, 52, 9],
    ['48 staff, 3 direct-report managers, mentoring, coaching', 110, 598, 250, 9],
    ['Systems & Tools:', 50, 584, 70, 9],
    ['SYSPRO ERP, MS Office (Word, Excel, Outlook)', 130, 584, 200, 9],
    ['P R O F E S S I O N A L', 50, 556, 91.3, 9],
    ['E X P E R I E N C E', 147.2, 556, 80, 9],
    ['Founder and Full-Stack Developer — SampleApp, independent SaaS product', 50, 538, 330, 10],
    ['Dec 2025 – Present', 470, 538, 80, 10],
    ['• Designed, built and launched a live web platform with PDF editing and an invoice generator.', 50, 522, 440, 10],
    ['Senior Manager — Acme Canopies, Wadeville, Germiston', 50, 500, 250, 10],
    ['2017 – 2023', 490, 500, 50, 10],
    ['• Led 48 staff across three production departments through three assistant managers.', 50, 484, 430, 10],
    ['Curriculum Vitae — Jane Sample', 50, 30, 130, 8],
    ['Page 1 of 2', 480, 30, 40, 8],
  );

const page2 = () =>
  items(
    ['Assistant Manager — Acme Canopies, Wadeville, Germiston', 50, 780, 260, 10],
    ['2016 – 2017', 490, 780, 50, 10],
    ['• Assigned daily shift tasks and built work schedules to hit operational targets.', 50, 764, 400, 10],
    ['E D U C A T I O N', 50, 730, 80, 9],
    ['Diploma in Management — Example College', 50, 712, 200, 10],
    ['2018', 500, 712, 20, 10],
    ['A D D I T I O N A L', 50, 680, 70, 9],
    ['I N F O R M A T I O N', 128, 680, 90, 9],
    ['Languages:', 50, 662, 50, 9],
    ['English, Setswana', 110, 662, 80, 9],
    ['References:', 50, 648, 50, 9],
    ['Available on request', 110, 648, 90, 9],
    ['Curriculum Vitae — Jane Sample', 50, 30, 130, 8],
    ['Page 2 of 2', 480, 30, 40, 8],
  );

const readFixture = () => {
  const lines = [...itemsToLines(page1()), ...itemsToLines(page2())];
  const blocks = textToBlocks(lines);
  return { lines, blocks, parsed: parseResumeBlocks(blocks) };
};

/* ------------------------------ the local reader --------------------------- */

test('letter-spaced words are glued back into words', () => {
  assert.equal(collapseSpacedLetters('S E N I O R'), 'SENIOR');
  assert.equal(collapseSpacedLetters('P R O F I L E  S U M M A R Y'), 'PROFILE SUMMARY');
  assert.equal(collapseSpacedLetters('Plan A B'), 'Plan A B'); // ordinary text is left alone
  assert.equal(collapseSpacedLetters('Senior manager'), 'Senior manager');
});

test('letter-spaced headings are recognised, so every section is found (the bug: all of it ended up in the summary)', () => {
  const { parsed } = readFixture();
  assert.equal(parsed.experiences.length, 3);
  assert.equal(parsed.educations.length, 1);
  assert.ok(parsed.skills.length >= 5);
  assert.match(parsed.summary, /^Senior manager with eight years/);
  assert.ok(!/S E N I O R|SENIOR/.test(parsed.summary), 'the subtitle must not end up in the summary');
});

test('the tracked-out subtitle under the name becomes the profession', () => {
  const { parsed } = readFixture();
  assert.equal(parsed.personal.profession, 'Senior Manager · Factory Production');
  assert.equal(parsed.personal.firstName, 'Jane');
  assert.equal(parsed.personal.lastName, 'Sample');
});

test('the contact line is not glued to the LinkedIn line below it', () => {
  const { parsed } = readFixture();
  const p = parsed.personal;
  assert.equal(p.city, 'Springfield North');
  assert.equal(p.province, 'Springfield');
  assert.equal(p.postalCode, '0152'); // used to come out as "…, 0152 in"
  assert.equal(p.phone, '+27 74 000 0000');
  assert.equal(p.email, 'jane.sample@example.com');
  assert.deepEqual(p.websites, [{ url: 'linkedin.com/in/jane-sample' }]);
});

test('"Driver’s Licence: Code C1", a bare "Male" and "Age 34" are read as what they are', () => {
  const { personal } = readFixture().parsed;
  assert.equal(personal.hasLicence, true);
  assert.equal(personal.licenceCode, 'C1');
  assert.equal(personal.gender, 'Male');
  assert.ok(!JSON.stringify(personal).includes('Age 34'));
});

test('a running page footer is dropped and never becomes an employer', () => {
  const { lines, parsed } = readFixture();
  assert.ok(!lines.some((l) => /page \d of \d/i.test(l.text)));
  assert.deepEqual(parsed.experiences.map((j) => j.employer), ['SampleApp, independent SaaS product', 'Acme Canopies', 'Acme Canopies']);
  assert.ok(!parsed.experiences.some((j) => /curriculum/i.test(j.employer + j.title)));
});

test('a phrase describing the company is not its location', () => {
  const job = readFixture().parsed.experiences[0];
  assert.equal(job.title, 'Founder and Full-Stack Developer');
  assert.equal(job.location, '');
  assert.equal(job.current, true);
  assert.equal(job.startMonth, '12');
  assert.equal(job.startYear, '2025');
  const second = readFixture().parsed.experiences[1];
  assert.equal(second.location, 'Wadeville, Germiston');
});

test('each job keeps its own bullets', () => {
  const [a, b, c] = readFixture().parsed.experiences;
  assert.match(a.achievements, /^- Designed, built and launched/);
  assert.match(b.achievements, /^- Led 48 staff/);
  assert.match(c.achievements, /^- Assigned daily shift tasks/);
  assert.equal(b.achievements.includes('Assigned'), false);
});

test('"Additional information" is a section: languages and references are read from it, not mistaken for education', () => {
  const { parsed } = readFixture();
  assert.equal(parsed.educations.length, 1);
  assert.equal(parsed.educations[0].degree, 'Diploma in Management');
  assert.deepEqual(parsed.languages.map((l) => l.name), ['English', 'Setswana']);
  assert.deepEqual(parsed.references, { availableUponRequest: true });
});

test('a headcount is not a skill, real skills are kept', () => {
  const { skills } = readFixture().parsed;
  assert.ok(!skills.some((s) => /^\d/.test(s)), `got ${skills.join(' | ')}`);
  assert.ok(skills.includes('SYSPRO ERP'));
});

test('tracked-out text drawn one glyph per item is read the same way (word gaps from the spacing)', () => {
  const lines = itemsToLines([
    ...glyphs('PROFESSIONAL PROFILE', 50, 700),
    item(['Senior manager with eight years in manufacturing.', 50, 680, 240, 10]),
    ...glyphs('CORE COMPETENCIES', 50, 650),
    item(['Leadership, Budgeting, Scheduling', 50, 630, 160, 10]),
  ]);
  assert.deepEqual(lines.map((l) => l.text), ['PROFESSIONAL PROFILE', 'Senior manager with eight years in manufacturing.', 'CORE COMPETENCIES', 'Leadership, Budgeting, Scheduling']);
  const parsed = parseResumeBlocks(textToBlocks(lines));
  assert.equal(parsed.summary, 'Senior manager with eight years in manufacturing.');
  assert.deepEqual(parsed.skills, ['Leadership', 'Budgeting', 'Scheduling']);
});

test('an ordinary (not tracked-out) CV still reads exactly as before', () => {
  const lines = itemsToLines(items(
    ['Sam Example', 50, 780, 120, 20],
    ['sam@example.com', 50, 760, 80, 9],
    ['SUMMARY', 50, 730, 50, 10],
    ['Careful analyst with a love of tidy data and clear reports.', 50, 714, 280, 10],
    ['SKILLS', 50, 690, 40, 10],
    ['Excel, SQL, Reporting', 50, 674, 100, 10],
  ));
  const parsed = parseResumeBlocks(textToBlocks(lines));
  assert.equal(parsed.personal.email, 'sam@example.com');
  assert.equal(parsed.summary, 'Careful analyst with a love of tidy data and clear reports.');
  assert.deepEqual(parsed.skills, ['Excel', 'SQL', 'Reporting']);
});

/* ------------------------------ text for the AI ---------------------------- */

test('the AI is sent the resume as lines: columns as " | ", bullets as "- ", a blank line before each section', () => {
  const text = blocksToText(readFixture().blocks);
  const lines = text.split('\n');
  assert.equal(lines[0], 'JANE SAMPLE');
  assert.equal(lines[1], 'SENIOR MANAGER · FACTORY PRODUCTION'); // not "SENIOR | MANAGER | …": that is not a table
  assert.match(lines[2], /^Springfield North, Springfield, 0152 \| \+27 74 000 0000 \| jane\.sample@example\.com$/);
  assert.ok(text.includes('\n\nPROFESSIONAL PROFILE\n'));
  assert.ok(text.includes('\n- Led 48 staff across three production departments'));
  assert.ok(!/Page \d of \d/.test(text));
});

test('the text for the AI is capped', () => {
  const blocks = Array.from({ length: 4000 }, (_, i) => ({ text: `Line number ${i} of a very long resume`, bullet: false }));
  assert.ok(blocksToText(blocks).length <= 24000);
});

/* ------------------------- merging the two readings ------------------------ */

const aiReading = () => ({
  personal: { firstName: 'Jane', lastName: 'Sample', city: 'Springfield North, Springfield', email: 'jane.sample@example.com', websites: [{ url: 'linkedin.com/in/jane-sample' }, { url: 'github.com/jane' }] },
  summary: 'REWRITTEN BY THE AI',
  experiences: [
    { title: 'Founder and Full-Stack Developer', employer: 'SampleApp (independent SaaS product)', location: '', startMonth: '12', startYear: '2025', current: true, achievements: '- AI WORDING' },
    { title: 'Senior Manager', employer: 'Acme Canopies', location: 'Wadeville, Germiston', startYear: '2017', endYear: '2023', achievements: '- AI WORDING' },
    { title: 'Assistant Manager', employer: 'Acme Canopies', location: 'Wadeville, Germiston', startYear: '2016', endYear: '2017', achievements: '' },
  ],
  educations: [{ institution: 'Example College', degree: 'Diploma in Management', gradYear: '2018' }],
  skills: ['Multi-department production', 'Shift scheduling', 'SYSPRO ERP', 'Mentoring', 'MS Excel'],
  languages: [{ name: 'English', level: '' }, { name: 'Setswana', level: '' }],
});

test('merged: the AI repairs structure, the person’s own words stay exactly as the local reader copied them', () => {
  const { parsed: local } = readFixture();
  const merged = reconcileParsed(local, aiReading());

  assert.equal(merged.summary, local.summary, 'the summary is never replaced by the AI’s wording');
  assert.equal(merged.experiences.length, 3);
  assert.equal(merged.experiences[0].employer, 'SampleApp (independent SaaS product)');
  assert.equal(merged.experiences[0].location, '');
  assert.match(merged.experiences[0].achievements, /^- Designed, built and launched/, 'bullets stay the local reader’s, word for word');
  assert.match(merged.experiences[1].achievements, /^- Led 48 staff/);
  assert.match(merged.experiences[2].achievements, /^- Assigned daily shift tasks/, 'local bullets fill a job the AI sent without any');
  assert.deepEqual(merged.skills, ['Multi-department production', 'Shift scheduling', 'SYSPRO ERP', 'Mentoring', 'MS Excel']);
  assert.equal(merged.educations.length, 1);
});

test('merged: "Springfield" is the second half of the city, not a province', () => {
  const merged = reconcileParsed(readFixture().parsed, aiReading());
  assert.equal(merged.personal.city, 'Springfield North, Springfield');
  assert.equal(merged.personal.province, undefined);
  assert.equal(merged.personal.postalCode, '0152');
  assert.equal(merged.personal.licenceCode, 'C1');
  assert.deepEqual(merged.personal.websites.map((w) => w.url), ['linkedin.com/in/jane-sample', 'github.com/jane']);
});

test('merged: the local reader’s exact email, phone and dates win over the AI’s', () => {
  const local = { personal: { email: 'a@b.co', phone: '+27 11 111 1111' }, experiences: [{ title: 'Analyst', employer: 'X', startMonth: '03', startYear: '2020', endYear: '2022', startDate: 'Mar 2020', endDate: '2022' }] };
  const ai = { personal: { email: 'other@b.co', phone: '+27 22 222 2222', firstName: 'Ann' }, experiences: [{ title: 'Analyst', employer: 'X', startMonth: '09', startYear: '2020', endYear: '2022' }] };
  const merged = reconcileParsed(local, ai);
  assert.equal(merged.personal.email, 'a@b.co');
  assert.equal(merged.personal.phone, '+27 11 111 1111');
  assert.equal(merged.personal.firstName, 'Ann'); // filled where local had nothing
  assert.equal(merged.experiences[0].startMonth, '03');
});

test('merged: two jobs at the same employer are not mixed up', () => {
  const local = [
    { title: 'Assistant Manager', employer: 'Acme', startYear: '2016', achievements: '- local assistant bullet' },
    { title: 'Senior Manager', employer: 'Acme', startYear: '2017', achievements: '- local senior bullet' },
  ];
  const ai = [
    { title: 'Senior Manager', employer: 'Acme', startYear: '2017' },
    { title: 'Assistant Manager', employer: 'Acme', startYear: '2016' },
  ];
  const merged = mergeExperiences(local, ai);
  assert.deepEqual(merged.map((j) => [j.title, j.achievements]), [['Senior Manager', '- local senior bullet'], ['Assistant Manager', '- local assistant bullet']]);
});

test('merged: a heading the local reader mistook for a job is dropped, a real dated job the AI missed is kept', () => {
  const local = [
    { title: '(Progressed into Assistant and Senior Management roles)', employer: '', startYear: '' },
    { title: 'Quality Controller', employer: 'Acme', startYear: '2014', endYear: '2016', achievements: '- Checked parts' },
    { title: 'Senior Manager', employer: 'Acme', startYear: '2017', endYear: '2023', achievements: '- Led staff' },
  ];
  const ai = [{ title: 'Senior Manager', employer: 'Acme', startYear: '2017', endYear: '2023' }];
  const merged = mergeExperiences(local, ai);
  assert.deepEqual(merged.map((j) => j.title), ['Senior Manager', 'Quality Controller']);
});

test('merged: a job only the AI found is added, with dates in the builder’s format', () => {
  const merged = mergeExperiences([], [{ title: 'Cook', employer: 'Diner', startMonth: '03', startYear: '2019', endMonth: '08', endYear: '2020', achievements: '- Cooked' }]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].startDate, 'Mar 2019');
  assert.equal(merged[0].endDate, 'Aug 2020');
});

test('merged: when the AI is unusable the local result is returned unchanged', () => {
  const { parsed: local } = readFixture();
  for (const nothing of [null, undefined, {}, { experiences: 'x', skills: 4 }]) {
    const merged = reconcileParsed(local, nothing);
    assert.equal(merged.experiences.length, local.experiences.length);
    assert.equal(merged.summary, local.summary);
    assert.deepEqual(merged.skills, local.skills);
  }
});

test('merged: few AI skills are added to the local ones, many AI skills replace the local fragments', () => {
  assert.deepEqual(mergeSkills(['Lead', 'Plan'], ['SYSPRO ERP']), ['SYSPRO ERP', 'Lead', 'Plan']);
  assert.deepEqual(mergeSkills(['48 staff'], ['A one', 'B two', 'C three', 'D four', 'E five']), ['A one', 'B two', 'C three', 'D four', 'E five']);
});

test('a language level the AI did not give is kept from the local reading', () => {
  const merged = reconcileParsed({ languages: [{ name: 'English', level: 'Fluent' }] }, { languages: [{ name: 'English', level: '' }, { name: 'French', level: '' }] });
  assert.deepEqual(merged.languages, [{ name: 'English', level: 'Fluent' }, { name: 'French', level: '' }]);
});

test('personal merge never loses a website', () => {
  const merged = mergePersonalFields({ websites: [{ url: 'https://www.site.com/' }] }, { websites: [{ url: 'site.com' }, { url: 'x.dev' }] });
  assert.deepEqual(merged.websites.map((w) => w.url), ['https://www.site.com/', 'x.dev']);
});

test('overlap compares words, not letters', () => {
  assert.equal(overlap('Senior Manager', 'senior manager'), 1);
  assert.equal(overlap('Senior Manager', 'Assistant Manager'), 0.5);
  assert.equal(overlap('', 'x'), 0);
});

/* -------------- the rule that let the original bug through unchecked -------------- */

test('a name, a city and a summary alone are NOT a confident reading (they used to be)', () => {
  const misread = { personal: { firstName: 'Mpho', lastName: 'Matli', city: 'Pretoria' }, summary: 'SENIOR MANAGER', experiences: [], educations: [], skills: [] };
  assert.equal(isConfident(misread), false);
});

test('a reading that found jobs, education or skills is confident', () => {
  assert.equal(isConfident(readFixture().parsed), true);
  assert.equal(isConfident(null), false);
});
