// Run with:  node --test cvVerdict.test.js   (from this folder; needs nothing installed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CHOICES, reviewCv } from './cvVerdict.js';

const NOW = new Date(2026, 10, 29); // 29 Nov 2026
let n = 0;
const job = (title, employer, from, to, achievements = '', extra = {}) => {
  const [startMonth, startYear] = from.split('/');
  const current = to === 'now';
  const [endMonth, endYear] = current ? ['', ''] : to.split('/');
  n += 1;
  return { id: `j${n}`, title, employer, location: '', startMonth, startYear, endMonth, endYear, current, achievements, ...extra };
};
const edu = (degree, institution, gradYear, field = '') => ({ id: `e${(n += 1)}`, degree, field, institution, location: '', gradMonth: '', gradYear, achievements: '' });
const skills = (...names) => names.map((text, i) => ({ id: `s${i}`, text }));
const project = (title, description) => ({ id: `p${(n += 1)}`, title, link: '', description });

// The CV in the sample review: strong developer section, weak management section, gaps in the timeline, and the small things.
const REMOPDF_LINES = [
  'Built RemoPDF, a React and Node.js platform for editing and converting PDF files',
  'Prices are set on the server and payments are confirmed by webhook, so nothing is trusted from the browser',
  'Wrote over 200 automated tests and added protection against server-side request forgery',
  'Added an AI writing assistant that rejects invented numbers, tools and qualifications',
];
const sampleCv = (over = {}) => ({
  personal: {
    firstName: 'Mpho', lastName: 'Matli', profession: 'Front-end developer', email: 'mphojames9@gmail.com', phone: '+27832914459',
    city: 'Pretoria', province: 'Gauteng', gender: 'Male', dateOfBirth: '1990-04-12', maritalStatus: '',
    websites: [{ id: 'w1', url: 'github.com/mphojames9' }, { id: 'w2', url: 'remopdf.site' }],
  },
  summary: 'Brings 9 years of operations leadership into software development. I care about how carefully I build. Available immediately. Remote, hybrid or on-site.',
  experiences: [
    job('Senior Manager', 'Beekman Super Canopies', '02/2014', '06/2023', 'Led the fibreglass and composite fabrication department\nManaged production scheduling and quality control\nRan internal audits and trained the team on safety procedures'),
    job('Intern', 'Sandtech', '10/2024', '11/2024', 'Built and tested React components for the client dashboard\nFixed interface bugs across the front end'),
    job('Founder', 'RemoPDF', '12/2025', 'now', REMOPDF_LINES.join('\n')),
  ],
  education: [edu('Diploma', 'Tshwane University of Technology', '2012', 'Management'), edu('Software Engineering Specialization', 'ALX', '2025')],
  skills: skills('React', 'JavaScript', 'Node.js', 'HTML', 'CSS', 'Git', 'REST APIs'),
  projects: {
    enabled: true,
    items: [
      project('RemoPDF', `${REMOPDF_LINES[0]} in 2025\n${REMOPDF_LINES[1]}\n${REMOPDF_LINES[2]}\n${REMOPDF_LINES[3]}`),
      project('PrimeStay', 'Hotel booking website with a Node API and a React frontend. Stack: React, Node.js'),
      project('One Stop', 'Shopping cart with an admin side. Stack: React, Node.js'),
    ],
  },
  hobbies: { enabled: true, text: 'Available immediately. Remote, hybrid or on-site.' },
  ...over,
});

const review = (data, options) => reviewCv(data, { now: NOW, ...options });
const ids = (r) => [...r.fixes, ...r.cleanups].map((f) => f.id);
const byId = (r, id) => [...r.fixes, ...r.cleanups].find((f) => f.id === id);

/* ------------------------------ the sample CV ------------------------------ */

test('the sample CV: the review finds what a careful reader found', () => {
  const r = review(sampleCv());
  assert.equal(r.ready, true);
  for (const id of ['timeline', 'weak-evidence', 'traction', 'duplicate', 'projects-undated', 'matric', 'nqf', 'tailor', 'voice', 'repeated', 'gender', 'dob']) {
    assert.ok(ids(r).includes(id), `missing finding: ${id}  (found: ${ids(r).join(', ')})`);
  }
});

test('timeline: both gaps are named with the CV’s own dates, and the study that falls inside one is linked', () => {
  const f = byId(review(sampleCv()), 'timeline');
  assert.equal(f.impact, 'medium'); // study falls in one gap and the projects are undated: worth checking, not "fix first"
  assert.equal(f.where, 'Work history step');
  assert.match(f.body, /Beekman Super Canopies ends in Jun 2023 and Sandtech starts in Oct 2024, about 15 months with nothing listed/);
  assert.match(f.body, /Sandtech ends in Nov 2024 and RemoPDF starts in Dec 2025, about 12 months/);
  assert.match(f.body, /Your “Software Engineering Specialization” \(2025\) falls in that period, but it sits under Education/);
  assert.match(f.fix, /If you were studying or building projects, say so in one line/);
  assert.match(f.fix, /“Independent study and projects, 2023–2024”/);
  assert.match(f.fix, /If it was something else, a short honest line/);
});

test('weak evidence: the long management job has no figures while the developer section does', () => {
  const f = byId(review(sampleCv()), 'weak-evidence');
  assert.equal(f.impact, 'high');
  assert.match(f.title, /Beekman Super Canopies is much weaker than RemoPDF/);
  assert.match(f.body, /3 lines and none of them contains a number/);
  assert.match(f.body, /the longest part of your career/);
  assert.equal(f.examples.length, 3);
  // questions only: the answer is theirs to give
  for (const e of f.examples) assert.match(e.ask, /\?$/);
  assert.equal(f.examples[0].ask, 'How many people did this cover?'); // "Led the ... department"
  assert.equal(new Set(f.examples.map((e) => e.ask)).size, f.examples.length, 'each example line gets its own question');
  assert.match(f.fix, /Where you do not have a number, leave the line as it is\./);
  // a long senior job listed once: asks about the steps, only as an if
  assert.match(f.fix, /If you were promoted within Beekman Super Canopies, list each step/);
});

test('traction: asks for a number only if there is one, and never suggests one', () => {
  const f = byId(review(sampleCv()), 'traction');
  assert.equal(f.impact, 'medium');
  assert.match(f.title, /Say how “RemoPDF” is doing, if you can/);
  assert.equal(f.fix, 'If it has real users, paying subscribers or downloads, give the number. If not, leave it out, but expect to be asked about it in an interview.');
});

test('a project described in full twice: found, with what to do with the space', () => {
  const f = byId(review(sampleCv()), 'duplicate');
  assert.equal(f.impact, 'medium');
  assert.match(f.title, /“RemoPDF” is described twice/);
  assert.match(f.body, /described in full under Work history \(“Founder at RemoPDF”\) and again under Projects/);
  assert.match(f.fix, /cut the Projects entry to a line or two/);
  assert.match(f.fix, /Use the space you free for “PrimeStay” and “One Stop”\./);
});

test('undated projects: PrimeStay and One Stop, not the dated RemoPDF', () => {
  const f = byId(review(sampleCv()), 'projects-undated');
  assert.equal(f.impact, 'medium'); // there is a gap they could explain
  assert.match(f.title, /2 projects have no dates/);
  assert.match(f.body, /“PrimeStay” and “One Stop” have no year/);
  assert.doesNotMatch(f.body, /RemoPDF/);
  assert.match(f.body, /cannot see whether it fills the gap in your timeline/);
});

test('no job saved, South African address: the country is only a guess, so matric and NQF are small and say so', () => {
  const r = review(sampleCv());
  assert.deepEqual({ code: r.country.code, source: r.country.source, assumed: r.country.assumed }, { code: 'ZA', source: 'cv', assumed: true });
  const matric = byId(r, 'matric');
  assert.equal(matric.impact, 'low');
  assert.match(matric.body, /National Senior Certificate \(matric\)/);
  assert.match(matric.body, /This assumes the job is in South Africa, judged from your address\. If it is not, pick the country at the top/);
  assert.match(matric.fix, /^If you have it, add it under Education/);
  assert.match(matric.fix, /exactly as it appears on your certificate/);
  const nqf = byId(r, 'nqf');
  assert.equal(nqf.impact, 'low');
  assert.match(nqf.body, /“Diploma in Management” has no NQF level/);
  assert.match(nqf.body, /This assumes the job is in South Africa/);
  assert.match(nqf.fix, /^If you know the NQF level/);
});

test('tailoring: database, state management and build tooling, each only “if you have used it”', () => {
  const f = byId(review(sampleCv()), 'tailor');
  assert.equal(f.impact, 'low');
  assert.match(f.body, /a database such as SQL, state management \(Redux or the Context API\) and build tooling \(Webpack or Babel\)/);
  assert.match(f.fix, /Mention them only if you have genuinely used them/);
  // once the CV has them, the hint goes
  const withThem = sampleCv({ skills: skills('React', 'JavaScript', 'Node.js', 'Redux', 'Webpack', 'PostgreSQL') });
  assert.equal(byId(review(withThem), 'tailor'), undefined);
});

test('voice, repeats, gender and age: the small clean-ups', () => {
  const r = review(sampleCv());
  const voice = byId(r, 'voice');
  assert.match(voice.body, /“Brings 9 years of operations leadership into software development\.”/);
  assert.match(voice.body, /speaks as “I”/);
  const repeated = byId(r, 'repeated');
  assert.match(repeated.body, /“Available immediately”/);
  assert.match(repeated.body, /“Remote, hybrid or on-site”/);
  assert.match(repeated.body, /Summary and Additional sections/);
  assert.equal(byId(r, 'gender').step, 0);
  const dob = byId(r, 'dob');
  assert.match(dob.body, /common on South African CVs, but it is not required/);
  assert.match(dob.body, /It is your call\./);
  for (const id of ['voice', 'repeated', 'gender', 'dob', 'tailor', 'nqf']) assert.equal(byId(r, id).impact, 'low', id);
});

test('the findings come in order of impact, and the clean-ups are only the small ones', () => {
  const r = review(sampleCv());
  const order = { high: 0, medium: 1 };
  const impacts = r.fixes.map((f) => order[f.impact]);
  assert.deepEqual(impacts, [...impacts].sort((a, b) => a - b));
  assert.equal(r.fixes[0].id, 'weak-evidence'); // the first thing to fix: the timeline is only something to check here
  assert.equal(r.fixes[1].id, 'timeline');
  assert.ok(r.cleanups.every((f) => f.impact === 'low'));
  assert.ok(r.fixes.every((f) => f.impact !== 'low'));
});

test('the verdict: a score, the role, and what it can and cannot judge', () => {
  const r = review(sampleCv());
  assert.ok(r.score >= 6 && r.score <= 8, `score ${r.score}`);
  assert.match(r.headline, /^Verdict: (?:a solid|a strong|a decent) CV for front-end developer roles, roughly [5-8]\/10\.$/);
  assert.equal(r.note, 'This review judges the content, not how the CV looks.');
  assert.ok(r.works.length >= 2 && r.works.length <= 5);
  assert.ok(r.works.some((w) => /2 links let a recruiter check your work/.test(w)));
  assert.ok(r.works.some((w) => /Each project says what it was built with/.test(w)));
  assert.ok(r.works.some((w) => /most recent role \(RemoPDF\) states real figures/.test(w)));
  // it does not praise a timeline that has gaps
  assert.ok(!r.works.some((w) => /timeline is continuous/.test(w)));
});

/* ------------------------------ fixing things fixes the review ------------------------------ */

test('after the fixes the CV scores higher and the findings are gone', () => {
  const before = review(sampleCv());
  const fixed = sampleCv({
    personal: { ...sampleCv().personal, gender: '', dateOfBirth: '' },
    summary: 'Brings 9 years of operations leadership into software development, with a focus on careful, tested code.',
    experiences: [
      job('Senior Manager', 'Beekman Super Canopies', '02/2014', '06/2023', 'Led 40 people in the fibreglass and composite fabrication department\nCut rework by 18% through a new inspection routine\nRan 12 internal audits a year and trained the whole team on safety'),
      job('Intern', 'Sandtech', '10/2024', '11/2024', 'Built and tested React components for the client dashboard\nFixed interface bugs across the front end'),
      job('Independent study and projects', 'Self-employed', '12/2023', '09/2024', 'Completed a Software Engineering specialization and built three web projects'),
      job('Independent study and projects', 'Self-employed', '12/2024', '11/2025', 'Built PrimeStay and One Stop while finishing the ALX programme'),
      job('Founder', 'RemoPDF', '12/2025', 'now', REMOPDF_LINES.join('\n') + '\nUsed by 1,200 people in its first month'),
    ],
    education: [edu('Diploma', 'Tshwane University of Technology', '2012', 'Management (NQF level 6)'), edu('Matric', 'Pretoria High School', '2008', 'National Senior Certificate'), edu('Software Engineering Specialization', 'ALX', '2025')],
    skills: skills('React', 'JavaScript', 'Node.js', 'Redux', 'Webpack', 'PostgreSQL', 'Git'),
    projects: { enabled: true, items: [project('PrimeStay', 'Hotel booking website, 2025. Stack: React, Node.js'), project('One Stop', 'Shopping cart with an admin side, 2025. Stack: React, Node.js')] },
    hobbies: { enabled: false, text: '' },
  });
  const after = review(fixed);
  assert.ok(after.score > before.score, `${before.score} -> ${after.score}`);
  assert.ok(after.score >= 9, `fixed CV scored ${after.score}; findings: ${ids(after).join(', ')}`);
  for (const id of ['timeline', 'weak-evidence', 'traction', 'duplicate', 'projects-undated', 'matric', 'nqf', 'tailor', 'voice', 'repeated', 'gender', 'dob']) {
    assert.ok(!ids(after).includes(id), `still found: ${id}`);
  }
  assert.ok(after.works.some((w) => /timeline is continuous/.test(w)));
});

test('ignoring a finding removes it and stops it costing points', () => {
  const base = review(sampleCv());
  const ignored = review(sampleCv(), { ignore: ['timeline', 'gender'] });
  assert.ok(!ids(ignored).includes('timeline') && !ids(ignored).includes('gender'));
  assert.ok(ids(ignored).includes('weak-evidence'));
  assert.ok(ignored.score >= base.score);
});

/* ------------------------------ gaps, exactly ------------------------------ */

const twoJobs = (end, start) => ({ experiences: [job('Clerk', 'Acme', '01/2018', end, 'Filed the invoices for the finance team every month'), job('Analyst', 'Beta', start, '06/2026', 'Reported on the weekly sales figures for the region')] });
const dataWith = (over) => ({ personal: { email: 'a@gmail.com', phone: '0821234567', profession: 'Analyst' }, summary: 'An analyst who explains numbers clearly to people who do not enjoy them, and checks every figure twice.', education: [edu('Degree', 'Wits', '2017')], skills: skills('Excel', 'SQL', 'Reporting'), ...over });

test('a gap under six months is not reported; six months is', () => {
  assert.ok(!ids(review(dataWith(twoJobs('06/2020', '12/2020')))).includes('timeline')); // 5 months out: Jul-Nov
  assert.ok(ids(review(dataWith(twoJobs('06/2020', '01/2021')))).includes('timeline')); // 6 months out: Jul-Dec
});

test('a year or more with nothing listed is high impact, six to eleven months is medium', () => {
  assert.equal(byId(review(dataWith(twoJobs('06/2020', '01/2021'))), 'timeline').impact, 'medium');
  assert.equal(byId(review(dataWith(twoJobs('06/2020', '08/2021'))), 'timeline').impact, 'high');
});

test('the last job ended long ago: nothing listed since is a gap', () => {
  const r = review(dataWith({ experiences: [job('Clerk', 'Acme', '01/2018', '03/2025', 'Filed the invoices for the finance team every month')] }));
  const f = byId(r, 'timeline');
  assert.match(f.body, /Acme ended in Mar 2025 and nothing is listed since, about 20 months/);
  // a current job closes it
  assert.ok(!ids(review(dataWith({ experiences: [job('Clerk', 'Acme', '01/2018', 'now', 'Filed the invoices for the finance team every month')] }))).includes('timeline'));
});

test('overlapping jobs are not a gap, and jobs with no dates are not guessed at', () => {
  const overlap = dataWith({ experiences: [job('A', 'One', '01/2018', '12/2020', 'Filed the invoices for the finance team'), job('B', 'Two', '06/2019', '06/2023', 'Reported on the weekly sales figures'), job('C', 'Three', '07/2023', 'now', 'Led the reporting team for the region')] });
  assert.ok(!ids(review(overlap)).includes('timeline'));
  const undated = dataWith({ experiences: [job('A', 'One', '', '', 'Filed the invoices for the finance team'), job('B', 'Two', '', '', 'Reported on the weekly sales figures')] });
  assert.ok(!ids(review(undated)).includes('timeline'));
});

/* ------------------------------ no false alarms ------------------------------ */

test('traction: numbers about users silence it, and an employee who built software is not asked', () => {
  const withUsers = sampleCv({ projects: { enabled: false, items: [] }, experiences: [job('Founder', 'RemoPDF', '12/2025', 'now', REMOPDF_LINES.join('\n') + '\nUsed by 1,200 people each month, with 40 paying subscribers')] });
  assert.ok(!ids(review(withUsers)).includes('traction'));
  const employee = dataWith({ experiences: [job('Developer', 'Acme', '01/2020', 'now', 'Built an internal software platform for the finance team\nDeveloped a reporting app used across the company')] });
  assert.ok(!ids(review(employee)).includes('traction'));
});

test('duplicates: a different project under Projects is not a duplicate of a job', () => {
  const r = review(sampleCv({ projects: { enabled: true, items: [project('PrimeStay', 'Hotel booking website with a Node API and a React frontend, 2025'), project('One Stop', 'Shopping cart with an admin side, 2025')] } }));
  assert.ok(!ids(r).includes('duplicate'));
});

test('repeats: the same line inside one section is not counted, a repeat across sections is', () => {
  const inOne = dataWith({ summary: 'Available immediately. Available immediately. An analyst who explains numbers clearly and checks every figure.' });
  assert.ok(!ids(review(inOne)).includes('repeated'));
  const across = dataWith({ summary: 'Available immediately. An analyst who explains numbers clearly and checks every figure.', hobbies: { enabled: true, text: 'Available immediately' } });
  assert.ok(ids(review(across)).includes('repeated'));
});

test('voice: only the mix is flagged, not a summary in one voice', () => {
  assert.ok(!ids(review(dataWith({ summary: 'I explain numbers clearly. I check every figure twice. I enjoy teaching others to do the same.' }))).includes('voice'));
  assert.ok(!ids(review(dataWith({ summary: 'Brings careful analysis to every report. Delivers clear summaries. Checks every figure twice.' }))).includes('voice'));
  assert.ok(ids(review(dataWith({ summary: 'Brings careful analysis to every report. My reports are checked twice before they go out.' }))).includes('voice'));
});

test('a UK address and no job saved: no matric or NQF, and the date of birth is suggested out', () => {
  const uk = dataWith({ personal: { email: 'a@gmail.com', phone: '+447911123456', profession: 'Analyst', city: 'Leeds', dateOfBirth: '1990-01-01' }, experiences: twoJobs('06/2020', '07/2020').experiences, education: [edu('BSc', 'Leeds', '2017', 'Maths')] });
  const r = review(uk);
  assert.equal(r.country.code, 'GB');
  assert.ok(!ids(r).includes('matric') && !ids(r).includes('nqf'));
  const dob = byId(r, 'dob');
  assert.equal(dob.title, 'Leave out your date of birth');
  assert.match(dob.body, /not expected on a CV in the United Kingdom/);
});

test('a CV with no developer role gets no developer hints', () => {
  assert.ok(!ids(review(sampleCv({ personal: { ...sampleCv().personal, profession: 'Operations manager' }, experiences: [job('Senior Manager', 'Beekman', '02/2014', 'now', 'Led the fabrication department and ran the audits'), job('Plant lead', 'Beekman', '01/2010', '01/2014', 'Scheduled the production runs')], projects: { enabled: false, items: [] } }))).includes('tailor'));
});

/* ------------------------------ which country is the job in? ------------------------------ */

const target = (over = {}) => ({ title: 'Production manager', company: 'Acme', address: '', requirements: [], duties: [], keywords: [], ...over });
const withJob = (jobTarget, cv = sampleCv()) => ({ ...cv, jobTarget });

test('the job decides, not where the person lives: a South African CV applying in London gets no NQF, no matric', () => {
  const r = review(withJob(target({ address: '12 Fleet Street, London' })));
  assert.deepEqual({ code: r.country.code, source: r.country.source, assumed: r.country.assumed }, { code: 'GB', source: 'job', assumed: false });
  assert.ok(!ids(r).includes('nqf') && !ids(r).includes('matric'), ids(r).join(', '));
  // and the date of birth follows the UK, not South Africa
  assert.equal(byId(r, 'dob').title, 'Leave out your date of birth');
  assert.match(byId(r, 'dob').body, /United Kingdom/);
  assert.doesNotMatch(JSON.stringify(r), /South Africa/);
});

test('a South African job: matric and NQF are plain statements, not guesses, and matric is a real fix', () => {
  const r = review(withJob(target({ address: '45 Rivonia Road, Sandton, Gauteng' })));
  assert.equal(r.country.source, 'job');
  assert.equal(r.country.assumed, false);
  assert.equal(byId(r, 'matric').impact, 'medium');
  assert.doesNotMatch(byId(r, 'matric').body, /This assumes/);
  assert.doesNotMatch(byId(r, 'nqf').body, /This assumes/);
  assert.match(byId(r, 'dob').body, /common on South African CVs/);
});

test('a South African advert that asks for an NQF level or a matric says so, and then it matters more', () => {
  const r = review(withJob(target({ address: 'Pretoria', requirements: ['A diploma at NQF level 6', 'Matric with maths'] })));
  const nqf = byId(r, 'nqf');
  assert.equal(nqf.impact, 'medium');
  assert.match(nqf.body, /Your target job asks for one\./);
  assert.match(byId(r, 'matric').body, /Your target job mentions it\./);
  assert.ok(r.fixes.some((f) => f.id === 'nqf'));
});

test('the advert alone can say where the job is, when its address is empty', () => {
  assert.equal(review(withJob(target({ address: '', requirements: ['Based in Dubai, 5 years experience'], duties: [] }))).country.code, 'AE');
  assert.equal(review(withJob(target({ address: '', requirements: ['Must hold an NQF level 5 qualification'] }))).country.code, 'ZA'); // words only a South African advert uses
  assert.equal(review(withJob(target({ address: '', requirements: ['Salary £45,000, hybrid, Manchester'] }))).country.code, 'GB');
});

test('an advert that points two ways, or nowhere, does not decide: the review falls back to a guess and says so', () => {
  const nowhere = review(withJob(target({ address: 'Remote', requirements: ['Strong communication'] })));
  assert.deepEqual({ code: nowhere.country.code, source: nowhere.country.source }, { code: 'ZA', source: 'cv' });
  const both = review(withJob(target({ address: 'London or Dublin' })));
  assert.equal(both.country.source, 'cv');
  const skipped = review(withJob({ skipped: true }));
  assert.equal(skipped.country.source, 'cv');
});

test('the person’s own choice beats the job and the address', () => {
  const sa = withJob(target({ address: 'Sandton, Johannesburg' }));
  assert.equal(review(sa, { country: 'GB' }).country.code, 'GB');
  assert.equal(review(sa, { country: 'gb' }).country.source, 'chosen'); // case does not matter
  const r = review(sa, { country: 'US' });
  assert.ok(!ids(r).includes('nqf') && !ids(r).includes('matric'));
  assert.match(byId(r, 'dob').body, /the United States/);
  // not a country we know: nothing country-specific is claimed
  const other = review(sa, { country: 'OTHER' });
  assert.deepEqual({ code: other.country.code, source: other.country.source }, { code: 'OTHER', source: 'chosen' });
  assert.ok(!ids(other).includes('nqf') && !ids(other).includes('matric'));
  assert.match(byId(other, 'dob').body, /depends on the country, so check what is normal where you apply/);
  assert.match(byId(other, 'gender').body, /In most countries employers do not need it/);
  // rubbish choices are ignored, not trusted
  for (const bad of ['', 'XX', '__proto__', 'constructor', 5, null, {}]) assert.equal(review(sa, { country: bad }).country.source, 'job', String(bad));
});

test('where a date of birth, a gender or a marital status is normal, nothing is said about them', () => {
  const cv = sampleCv({ personal: { ...sampleCv().personal, gender: 'Female', maritalStatus: 'Married', dateOfBirth: '1990-04-12' } });
  for (const country of ['DE', 'AE', 'IN']) {
    const r = review(cv, { country });
    assert.ok(!ids(r).includes('dob') && !ids(r).includes('gender') && !ids(r).includes('marital'), `${country}: ${ids(r).join(', ')}`);
    assert.ok(!ids(r).includes('nqf') && !ids(r).includes('matric'), country);
  }
  for (const country of ['GB', 'US', 'CA', 'AU', 'NZ', 'IE']) {
    const r = review(cv, { country });
    assert.equal(byId(r, 'dob').title, 'Leave out your date of birth', country);
    assert.ok(ids(r).includes('gender') && ids(r).includes('marital'), country);
  }
  const za = review(cv, { country: 'ZA' });
  assert.equal(byId(za, 'dob').title, 'Your age is optional');
});

test('no job, no address, no country: nothing country-specific is said, and the CV is still reviewed', () => {
  const r = review(sampleCv({ personal: { ...sampleCv().personal, city: '', province: '', phone: '', email: 'a@gmail.com' } }));
  assert.deepEqual({ code: r.country.code, source: r.country.source, assumed: r.country.assumed }, { code: '', source: 'none', assumed: false });
  assert.ok(!ids(r).includes('nqf') && !ids(r).includes('matric'));
  assert.ok(ids(r).includes('timeline') && ids(r).includes('weak-evidence'));
});

test('country detection: cities, regions and phone codes, and no false alarms', () => {
  const where = (personal) => review(dataWith({ personal: { email: 'a@gmail.com', phone: '', profession: 'Analyst', ...personal } })).country;
  assert.equal(where({ city: 'Sydney', province: 'NSW' }).code, 'AU');
  assert.equal(where({ city: 'Toronto', province: 'Ontario' }).code, 'CA');
  assert.equal(where({ city: 'Bengaluru' }).code, 'IN');
  assert.equal(where({ city: 'Austin', province: 'Texas' }).code, 'US');
  assert.equal(where({ phone: '+971 50 123 4567' }).code, 'AE');
  assert.equal(where({ phone: '082 123 4567' }).code, 'ZA');
  assert.equal(where({ phone: '+27 82 123 4567' }).code, 'ZA');
  assert.equal(where({ phone: '+1 202 555 0143' }).code, 'US'); // a Washington DC number
  assert.equal(where({ phone: '+1 416 555 0143' }).source, 'none'); // a Toronto number: +1 is shared by the US and Canada, so the phone alone does not say which
  assert.equal(where({ city: 'Springfield' }).source, 'none');
  assert.equal(where({}).source, 'none');
  // a word that merely contains a place name is not the place
  assert.equal(where({ city: 'Ukraine' }).source, 'none');
});

test('every country the review knows is offered to the person, plus “another country”', () => {
  const names = COUNTRY_CHOICES.map((c) => c.name);
  assert.ok(names.includes('South Africa') && names.includes('United Kingdom') && names.includes('Another country'));
  assert.equal(COUNTRY_CHOICES.at(-1).code, 'OTHER');
  assert.equal(new Set(COUNTRY_CHOICES.map((c) => c.code)).size, COUNTRY_CHOICES.length);
  // every choice is accepted by the review
  for (const { code } of COUNTRY_CHOICES) assert.equal(review(sampleCv(), { country: code }).country.code, code);
});

/* ------------------------------ not enough to judge ------------------------------ */

test('too early: a CV with only a heading is not scored, and says what to add', () => {
  const r = review({ personal: { firstName: 'Mpho', email: 'a@gmail.com' }, experiences: [], education: [], skills: [], summary: '' });
  assert.equal(r.ready, false);
  assert.equal(r.score, null);
  assert.equal(r.headline, 'Too early to score this CV.');
  assert.deepEqual(r.missing, ['Add a job and a few lines on what you did in it.', 'Add your education.', 'Add at least three skills.', 'Write a short summary.']);
  assert.deepEqual([r.fixes, r.cleanups, r.works], [[], [], []]);
});

test('two of the four basics is enough to score, and the missing ones cost points', () => {
  const r = review({ personal: { email: 'a@gmail.com', phone: '0821234567', profession: 'Cashier' }, experiences: [job('Cashier', 'Shop', '01/2022', 'now', 'Served customers at the till and balanced the float each evening')], education: [], skills: skills('Cash handling', 'Customer service', 'Stock counts'), summary: '' });
  assert.equal(r.ready, true);
  assert.ok(ids(r).includes('no-education') && ids(r).includes('no-summary'));
  assert.ok(r.score <= 7);
});

test('the basics: no contact details is high impact, a job with no lines too', () => {
  const r = review(dataWith({ personal: { profession: 'Analyst' }, experiences: [job('Clerk', 'Acme', '01/2018', '12/2022', ''), job('Analyst', 'Beta', '01/2023', 'now', 'Reported on the weekly sales figures for the region')] }));
  assert.equal(byId(r, 'contact').impact, 'high');
  assert.equal(byId(r, 'contact').title, 'No way to contact you');
  assert.equal(byId(r, 'bare-jobs').impact, 'high');
  assert.match(byId(r, 'bare-jobs').body, /“Acme” is listed with a title and dates only/);
});

/* ------------------------------ honesty ------------------------------ */

test('honesty: no “what to do” text suggests a figure, an achievement or a skill to claim', () => {
  const cvs = [sampleCv(), dataWith(twoJobs('06/2020', '08/2021')), dataWith({ experiences: [job('Clerk', 'Acme', '01/2018', '03/2025', 'Filed the invoices for the finance team every month')] })];
  for (const cv of cvs) {
    const r = review(cv);
    for (const f of [...r.fixes, ...r.cleanups]) {
      // The only digits a fix may hold are the years of the person's own gap, in the sentence about one line of explanation.
      const stripped = f.fix.replace(/“Independent study and projects, [\d–]+”/, '');
      assert.doesNotMatch(stripped, /\d/, `${f.id}: ${f.fix}`);
      // Nothing is claimed for the person: advice about a skill, a tool or a qualification is conditional.
      if (['tailor', 'matric', 'nqf'].includes(f.id)) assert.match(f.fix, /\b(if you|only if)\b/i, f.id);
    }
  }
});

test('honesty: an example line is the person’s own line, followed by a question', () => {
  const f = byId(review(sampleCv()), 'weak-evidence');
  const own = sampleCv().experiences[0].achievements.split('\n');
  for (const e of f.examples) {
    assert.ok(own.some((l) => l.startsWith(e.line.replace(/…$/, ''))), e.line);
    assert.match(e.ask, /\?$/);
  }
});

test('wording: the role reads naturally in a sentence, and acronyms stay as they are', () => {
  assert.match(review(sampleCv()).headline, /for front-end developer roles/);
  assert.match(review(sampleCv({ personal: { ...sampleCv().personal, profession: 'UX designer' } })).headline, /for UX designer roles/);
  assert.match(byId(review(sampleCv()), 'tailor').body, /^Adverts for front-end developer roles/);
});

test('the review does not change the CV it reads', () => {
  const cv = sampleCv();
  const copy = JSON.parse(JSON.stringify(cv));
  review(cv);
  assert.deepEqual(cv, copy);
});

/* ------------------------------ robustness ------------------------------ */

test('odd input never throws', () => {
  for (const bad of [undefined, null, 'text', 42, [], {}, { experiences: 'x', education: null, skills: {}, projects: 'p', personal: 3 }, { experiences: [null, 5, 'a', {}], education: [null], skills: [null, 3], projects: { enabled: true, items: [null, {}] } }]) {
    const r = reviewCv(bad, { now: NOW });
    assert.equal(typeof r.headline, 'string');
    assert.ok(Array.isArray(r.fixes) && Array.isArray(r.cleanups) && Array.isArray(r.works));
  }
});

test('a very long CV is reviewed quickly and the lists stay a sensible length', () => {
  const many = Array.from({ length: 60 }, (_, i) => job(`Role ${i}`, `Company ${i}`, '01/2000', '02/2000', `Did task number ${i} for the team in the office`));
  const t = Date.now();
  const r = review(sampleCv({ experiences: many }));
  assert.ok(Date.now() - t < 1500, `took ${Date.now() - t} ms`);
  assert.ok(r.fixes.length <= 8 && r.cleanups.length <= 8);
});

/* ------------------------------ the ATS score and the verdict agree ------------------------------ */

// What scoreMatch() returns, as far as the verdict reads it.
const atsResult = (score, missing = [], parts) => ({
  score,
  keywords: { pct: 0, covered: [], missing, mustMissing: missing.filter((k) => k.must) },
  parts: parts || [
    { id: 'keywords', label: 'Keywords', weight: 70, value: Math.max(0, 1 - missing.length / 10) },
    { id: 'title', label: 'Job title', weight: 10, value: 1 },
    { id: 'results', label: 'Measurable results', weight: 10, value: 1 },
    { id: 'complete', label: 'Complete sections', weight: 10, value: 1 },
  ],
});
// A CV with nothing for the verdict to fix: the 10/10 CV from the screenshot.
const cleanCv = () =>
  sampleCv({
    personal: { firstName: 'Mpho', lastName: 'Matli', profession: 'Sales manager', email: 'a@b.co', phone: '0832914459', city: 'Pretoria', province: 'Gauteng', websites: [{ id: 'w1', url: 'github.com/x' }] },
    summary: 'Sales manager with nine years of experience leading teams, setting targets and growing key accounts across Gauteng. Looking for a senior sales role.',
    experiences: [job('Sales manager', 'Acme', '02/2016', 'now', 'Led a team of 12 sales staff across three branches\nGrew regional sales by 18% in two years\nTrained 30 new hires on the sales process')],
    education: [edu('Bsc', 'University of Pretoria', '2018', 'Management'), edu('National Senior Certificate', 'Pretoria High', '2012')],
    skills: skills('Negotiation', 'Sales planning', 'Account management', 'CRM', 'Forecasting', 'Coaching'),
    projects: { enabled: false, items: [] },
    hobbies: { enabled: false, text: '' },
  });

test('without an ATS result nothing changes: no ATS finding, no ceiling', () => {
  const r = review(cleanCv(), { country: 'ZA' });
  assert.equal(r.ats, null);
  assert.equal(r.advice, '');
  assert.equal(r.score, r.contentScore);
  assert.equal(byId(r, 'ats'), undefined);
});

test('a clean CV with an ATS score of 78 is not 10/10 and is told to open the ATS score', () => {
  const clean = review(cleanCv(), { country: 'ZA' });
  assert.equal(clean.score, 10); // the CV is well written
  const r = review(cleanCv(), { country: 'ZA', ats: atsResult(78, [{ term: 'Key account management', must: true }, { term: 'CRM' }]) });
  assert.equal(r.contentScore, 10);
  assert.equal(r.score, 8);
  assert.match(r.headline, /a strong CV for sales manager roles, roughly 8\/10/);
  assert.equal(r.ats.held, true);
  assert.match(r.advice, /ATS score 78\/100: open it/);
  const f = byId(r, 'ats');
  assert.equal(f.action, 'ats');
  assert.equal(f.impact, 'medium');
  assert.equal(f.noIgnore, true);
  assert.match(f.body, /Key account management/); // must-haves first
  assert.match(f.fix, /only where it is true for you/);
});

test('the ceiling follows the ATS band: 85 and up is no ceiling, then 8, 6 and 5', () => {
  const scoreAt = (n) => review(cleanCv(), { country: 'ZA', ats: atsResult(n, [{ term: 'CRM' }]) }).score;
  assert.equal(scoreAt(100), 10);
  assert.equal(scoreAt(85), 10);
  assert.equal(scoreAt(84), 8);
  assert.equal(scoreAt(70), 8);
  assert.equal(scoreAt(69), 6);
  assert.equal(scoreAt(45), 6);
  assert.equal(scoreAt(44), 5);
  assert.equal(scoreAt(0), 5);
});

test('a weak CV is never lifted by a good ATS score', () => {
  const weak = review(sampleCv());
  const withAts = review(sampleCv(), { ats: atsResult(95) });
  assert.equal(withAts.score, weak.score);
  assert.equal(withAts.contentScore, weak.contentScore);
});

test('at 85 or more there is no ATS finding and the good news is under "What works"', () => {
  const r = review(cleanCv(), { country: 'ZA', ats: atsResult(91) });
  assert.equal(byId(r, 'ats'), undefined);
  assert.equal(r.score, 10);
  assert.ok(r.works.some((line) => /ATS score for the job you are aiming at is 91\/100/.test(line)));
  assert.match(r.advice, /well covered/);
});

test('below 70 the ATS finding is high impact and leads the fixes of that impact', () => {
  const r = review(cleanCv(), { country: 'ZA', ats: atsResult(52, [{ term: 'CRM' }, { term: 'Forecasting' }]) });
  assert.equal(byId(r, 'ats').impact, 'high');
  assert.equal(r.fixes[0].id, 'ats');
});

test('with every keyword found, the finding points at the other parts of the score', () => {
  const parts = [
    { id: 'keywords', label: 'Keywords', weight: 70, value: 1 },
    { id: 'title', label: 'Job title', weight: 10, value: 0.6 },
    { id: 'results', label: 'Measurable results', weight: 10, value: 0 },
    { id: 'complete', label: 'Complete sections', weight: 10, value: 1 },
  ];
  const f = byId(review(cleanCv(), { country: 'ZA', ats: atsResult(80, [], parts) }), 'ats');
  assert.match(f.body, /Every keyword from the advert is on your CV/);
  assert.match(f.body, /measurable results \(up to 10 points\)/);
});

test('the ATS finding cannot be ignored: it is a fact about the match, not an opinion', () => {
  const r = review(cleanCv(), { country: 'ZA', ignore: ['ats'], ats: atsResult(60, [{ term: 'CRM' }]) });
  assert.ok(byId(r, 'ats'));
  assert.equal(r.score, 6);
});

test('a CV that is too early to judge is not scored, ATS or not', () => {
  const r = review({ personal: { firstName: 'A' } }, { ats: atsResult(10) });
  assert.equal(r.ready, false);
  assert.equal(r.score, null);
});

test('a garbled ATS result is ignored', () => {
  for (const ats of [null, undefined, {}, { score: 'high' }, 'x', []]) {
    const r = review(cleanCv(), { country: 'ZA', ats });
    assert.equal(r.ats, null);
    assert.equal(r.score, 10);
  }
});
