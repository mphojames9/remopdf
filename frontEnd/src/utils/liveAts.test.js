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

// ---- advice that must be honest (taken from a real run: a junior full-stack developer CV) ----
import { keywordKind, titleAlternatives } from './liveAts.js';

test('phrases that are not skills are not scored as skills', () => {
  const kinds = {
    'updated CV': 'document', 'GitHub profile': 'profile', 'IT qualifications': 'qualification', 'software development certificates': 'qualification',
    'bootcamp training': 'qualification', 'healthcare applications': 'domain', 'healthcare solutions': 'domain',
    'analytical': 'soft', 'problem-solving': 'soft', 'React.js': 'technical', 'Express.js': 'technical', 'Axios': 'technical', 'HTTP requests': 'technical', 'GitHub': 'technical', 'Git': 'technical',
  };
  Object.entries(kinds).forEach(([term, kind]) => assert.equal(keywordKind(term), kind, term));
});

const devCv = () => ({
  personal: { firstName: 'Mpho', lastName: 'Matli', city: 'Johannesburg', province: 'Gauteng', email: 'm@e.com', phone: '+27 82 555 0123', websites: [] },
  summary: 'Full-Stack Developer with hands-on projects in JavaScript, Node.js and MongoDB, building REST APIs and responsive interfaces for small businesses.',
  experiences: [{ title: 'Full-Stack Developer', employer: 'Self', startMonth: '01', startYear: '2024', current: true, achievements: '- Built REST APIs in Node.js and MongoDB\n- Styled interfaces with Tailwind CSS' }],
  education: [{ institution: 'WeThinkCode', degree: 'Software Development Diploma', gradYear: '2023' }],
  skills: ['JavaScript', 'HTML', 'CSS', 'Tailwind CSS', 'Node.js', 'REST APIs', 'MongoDB', 'GitHub'].map((text) => ({ text })),
  jobTarget: {
    title: 'Junior Software Developer / Full-Stack Developer Intern',
    keywords: ['React.js', 'Express.js', 'HTTP requests', 'Axios', 'Git', 'debugging', 'problem-solving', 'updated CV', 'GitHub profile', 'IT qualifications', 'bootcamp training', 'healthcare applications', 'JavaScript', 'Node.js', 'MongoDB'].map((term, i) => ({ term, must: i < 8, kind: 'skill' })),
    requirements: ['Experience with React and Express', 'Healthcare applications are an advantage'],
    duties: ['Build and maintain web applications'],
  },
});

test('only skills are scored; the rest become advice that never says to add words', () => {
  const r = analyzeBuilder({ data: devCv(), template: 'ats-clean', now: NOW });
  const g = r.keywordGroups;
  const scoredTerms = [...g.technical, ...g.soft, ...g.covered].map((k) => k.term);
  ['updated CV', 'GitHub profile', 'IT qualifications', 'bootcamp training', 'healthcare applications'].forEach((t) => assert.ok(!scoredTerms.includes(t), `${t} was scored`));
  assert.deepEqual(g.notScored.map((k) => k.term).sort(), ['GitHub profile', 'IT qualifications', 'bootcamp training', 'healthcare applications', 'updated CV']);
  assert.ok(g.notScored.every((k) => !/^add\b/i.test(k.note)));
  assert.ok(g.notScored.find((k) => k.term === 'healthcare applications').note.match(/only if you have really worked/i));
  assert.ok(g.notScored.find((k) => k.term === 'GitHub profile').note.match(/link/i));
});

test('a profile link already on the resume is recognised', () => {
  const d = devCv();
  d.personal.websites = ['github.com/mpho'];
  const note = analyzeBuilder({ data: d, template: 'ats-clean', now: NOW }).keywordGroups.notScored.find((k) => k.term === 'GitHub profile').note;
  assert.match(note, /already/i);
});

test('"A / B" job titles match either, and never tell a non-intern to claim Intern', () => {
  assert.deepEqual(titleAlternatives('Junior Software Developer / Full-Stack Developer Intern'), ['Junior Software Developer', 'Full-Stack Developer Intern']);
  const r = analyzeBuilder({ data: devCv(), template: 'ats-clean', now: NOW });
  const title = r.parts.find((p) => p.id === 'title');
  assert.ok(title.value >= 1, `title value ${title.value}`);
  const d = devCv();
  d.experiences[0].title = 'Barista';
  d.summary = 'Hard-working person with strong communication and a wish to move into technology, after a coding bootcamp and several projects.';
  const miss = analyzeBuilder({ data: d, template: 'ats-clean', now: NOW }).parts.find((p) => p.id === 'title').checks[0].fix;
  assert.match(miss, /do not claim it/i);
});

test('the advice on numbers and columns is honest', () => {
  const d = devCv();
  const r = analyzeBuilder({ data: d, template: 'parchment', now: NOW });
  const figures = r.parts.find((p) => p.id === 'results').checks.find((c) => c.id === 'figures').fix;
  assert.match(figures, /only numbers you can back up/i);
  const cols = r.parts.find((p) => p.id === 'readable').checks.find((c) => c.id === 'columns').fix;
  assert.match(cols, /not a rule for every employer/i);
  assert.ok(r.fixFirst.every((f) => !/^Move everything into a single column/.test(f.text)));
});

// ---- found / needs verification / not demonstrated, achievement help, reading order ----
import { keywordStatuses, achievementHelp, readingOrder, resumeToBlocks } from './liveAts.js';

test('a skill shown in the work is Found; one only in the Skills list needs verification; one not there is not demonstrated', () => {
  const d = devCv();
  d.skills.push({ text: 'Axios' });
  const st = Object.fromEntries(keywordStatuses([{ term: 'MongoDB' }, { term: 'Axios' }, { term: 'React.js' }], d).map((k) => [k.term, k]));
  assert.equal(st.MongoDB.status, 'found');
  assert.equal(st.Axios.status, 'verify');
  assert.match(st.Axios.why, /Skills list/);
  assert.equal(st['React.js'].status, 'absent');
});

test('analyzeBuilder exposes the three statuses for scored keywords only', () => {
  const r = analyzeBuilder({ data: devCv(), template: 'ats-clean', now: NOW });
  const terms = r.keywordStatus.map((k) => k.term);
  assert.ok(terms.includes('React.js') && !terms.includes('updated CV'));
  assert.ok(r.keywordStatus.every((k) => ['found', 'verify', 'absent'].includes(k.status)));
});

test('achievement help quotes the person’s own weak lines and never rewrites them with made-up results', () => {
  const d = devCv();
  d.experiences[0].achievements = '- Responsible for managing production\n- Styled interfaces with Tailwind CSS\n- Cut load time by 30%';
  const h = achievementHelp(d);
  assert.equal(h.lines[0].line, 'Responsible for managing production');
  assert.match(h.lines[0].ask, /Start with the verb/);
  assert.ok(h.lines.some((l) => l.line.startsWith('Styled interfaces')));
  assert.ok(!h.lines.some((l) => /30%/.test(l.line)), 'a line that already has a figure is not flagged');
  assert.ok(h.lines.every((l) => !/\d/.test(l.ask)));
  assert.match(h.example.before, /Responsible for managing production/);
});

test('reading order lists the sections as the text is read, with counts and a preview', () => {
  const order = readingOrder(devCv(), []);
  assert.deepEqual(order.map((b) => b.key), ['header', 'summary', 'experience', 'education', 'skills']);
  assert.equal(order[0].heading, 'Header');
  assert.ok(order[2].preview[0].includes('Full-Stack Developer'));
  assert.ok(order.every((b) => b.words > 0));
  assert.deepEqual(resumeToBlocks(devCv(), { hiddenSections: ['skills'] }).map((b) => b.key).includes('skills'), false);
});

test('the result says whether the template is two-column', () => {
  assert.equal(analyzeBuilder({ data: devCv(), template: 'parchment', now: NOW }).columns, true);
  assert.equal(analyzeBuilder({ data: devCv(), template: 'ats-clean', now: NOW }).columns, false);
});
