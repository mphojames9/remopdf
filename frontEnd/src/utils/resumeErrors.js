// The "errors to fix" both ATS scores share: the free checker reads them out of the file, the builder out of its own fields.
import { findMisspellings, addTechVocabulary } from '../components/Resume/Sections/spellCheck.js';
import { findWritingIssues } from '../components/Resume/Sections/grammarCheck.js';

// Loaded once, in the browser, from public/dictionaries. Null when it cannot be read: spelling is then not judged.
let pending = null;
export const loadSpeller = () => {
  if (!pending) {
    pending = Promise.all([
      import('nspell'),
      ...['aff', 'dic'].map((ext) => fetch(`/dictionaries/en/index.${ext}`).then((r) => { if (!r.ok) throw new Error('No dictionary'); return r.text(); })),
    ])
      .then(([mod, aff, dic]) => addTechVocabulary((mod.default || mod)(aff, dic)))
      .catch(() => { pending = null; return null; });
  }
  return pending;
};

// Postal and ZIP codes differ by country, and some places have none.
const NO_POSTAL = /\b(?:united arab emirates|uae|dubai|abu dhabi|qatar|doha|hong kong|zimbabwe|harare|bulawayo|angola|bahamas|jamaica|uganda|rwanda)\b/i;
const DATES = /\b(?:\d{1,2}\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(?:19|20)\d{2}\b/gi;
const POSTAL = [
  /(?:\b(?:postal|post|zip)\s*code\s*:?\s*)[A-Z0-9][A-Z0-9 -]{2,8}/i,
  /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/, // United Kingdom
  /\b[A-Z]\d[A-Z]\s?\d[A-Z]\d\b/, // Canada
  /(?:[A-Za-z]{2,}|,)[ \t]+\d{4,6}(?:-\d{3,4})?(?=[ \t]*(?:$|[|,•·]))/m, // after a town or state: "Johannesburg 2001", "NY 10001"
  /(?:^|[|,•·])[ \t]*\d{5,6}[ \t]+[A-Z][a-z]+/m, // before the town: "10115 Berlin"
];
export const hasPostalCode = (contact) => {
  const text = String(contact || '').replace(DATES, ' ');
  return POSTAL.some((re) => re.test(text));
};
export const needsPostalCode = (address) => !NO_POSTAL.test(String(address || ''));

// What is wrong with the summary itself. Spelling and unfilled blanks are reported separately.
const SUMMARY_RULES = new Set(['first-person', 'long-sentence', 'weak-phrase', 'buzzword', 'exclamation']);
const wordList = (t) => String(t || '').toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
export function summaryProblems(summary, bullets = []) {
  const text = String(summary || '').trim();
  if (!text) return [];
  const out = findWritingIssues(text)
    .filter((i) => i.kind === 'grammar' || SUMMARY_RULES.has(i.rule))
    .map((i) => `${i.title}: “…${text.slice(Math.max(0, i.start - 12), i.end + 12).trim()}…”`);
  const words = wordList(text);
  if (words.length < 25) out.push('Too short: aim for 30 to 80 words');
  if (words.length > 80) out.push('Too long: aim for 30 to 80 words');
  if (!/[.!?]["”')]?$/.test(text)) out.push('No full stop at the end');
  // Eight words in a row that also sit under a job or a qualification.
  const body = ` ${wordList(bullets.join(' ')).join(' ')} `;
  if (words.some((_, i) => i + 8 <= words.length && body.includes(` ${words.slice(i, i + 8).join(' ')} `))) out.push('Repeats your work history word for word');
  return [...new Set(out)];
}

// The dictionary is American; South African and British spellings are just as correct.
const american = (w) => [w.replace(/is(e|ed|es|er|ing|ation|ations)$/i, 'iz$1'), w.replace(/our/i, 'or'), w.replace(/re(s?)$/i, 'er$1'), w.replace(/ll(ed|ing|er)$/i, 'l$1'), w.replace(/ys(e|ed|es|ing)$/i, 'yz$1'), w.replace(/ence$/i, 'ense'), w.replace(/ogue$/i, 'og')];
// Real words the dictionary does not list.
const KNOWN = ['curation', 'upskilling', 'onboarding', 'timekeeping', 'stakeholder'];
const ACRONYMS = /\b(Tefl|tefl|Tesol|tesol|Tesl|Crm|crm)\b/g;

export function unknownWords(prose, speller) {
  const text = prose.filter(Boolean).join('.\n');
  const cased = (text.match(ACRONYMS) || []).map((w) => `${w} (write ${w.toUpperCase()})`);
  const misspelt = speller
    ? findMisspellings(text, speller).map((h) => h.text).filter((w) => !new RegExp(ACRONYMS.source).test(w) && !KNOWN.includes(w.toLowerCase()) && !american(w).some((v) => v !== w && speller.correct(v)))
    : [];
  return [...new Set([...cased, ...misspelt])].slice(0, 5);
}

// Entries should run newest first. `when` is year * 12 + month, or null when the entry has no date.
const outOfOrder = (list) => {
  const dated = list.map((e) => e.when).filter((w) => Number.isFinite(w));
  return dated.some((w, i) => i > 0 && w > dated[i - 1]);
};
const names = (list) => list.slice(0, 3).map((e) => e.name || 'one entry').join(', ');

export function findErrors({ postalCode, jobs = [], schools = [], prose = [], summary = '', bullets = [], speller = null }) {
  const out = [];
  const add = (id, label, points, detail, fix) => out.push({ id, label, points, detail, fix });
  if (postalCode === false) add('postal', 'Postal code', 2, 'Postal code missing', 'Add your postal or ZIP code after your town or city, if your country uses one.');
  if (jobs.length === 1) add('experience', 'Amount of experience', 2, 'Only one job listed', 'Add earlier jobs, internships or volunteer work you really did. If this is your only one, leave it as it is.');
  const noPlace = jobs.filter((j) => !j.placed);
  if (noPlace.length) add('jobplace', 'Employer location', 2, `No location for ${names(noPlace)}`, 'Add the city and country of each employer, or mark the job as Remote.');
  const noSchoolPlace = schools.filter((s) => !s.placed);
  if (noSchoolPlace.length) add('schoolplace', 'School location', 2, `No location for ${names(noSchoolPlace)}`, 'Add the city and country of each school.');
  if (outOfOrder(schools)) add('schoolorder', 'Order of schools', 3, 'An older qualification is listed above a newer one', 'List your newest qualification first.');
  if (outOfOrder(jobs)) add('joborder', 'Order of jobs', 3, 'An older job is listed above a newer one', 'List your newest job first.');
  const words = unknownWords(prose, speller);
  if (words.length) add('spelling', 'Spelling', 3, `Unknown words: ${words.join(', ')}`, `Check the spelling of ${words.join(', ')}.`);
  const issues = summaryProblems(summary, bullets);
  if (issues.length) add('summary', 'Summary', Math.min(6, issues.length * 2), issues.join(' · '), `Fix your summary: ${issues.join('; ')}.`);
  return out;
}
