// The "errors to fix" both ATS scores share: the free checker reads them out of the file, the builder out of its own fields.
import { findMisspellings, addTechVocabulary } from '../components/Resume/Sections/spellCheck.js';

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

export function findErrors({ postalCode, jobs = [], schools = [], prose = [], speller = null }) {
  const out = [];
  const add = (id, label, points, detail, fix) => out.push({ id, label, points, detail, fix });
  if (postalCode === false) add('postal', 'Postal code', 2, 'Postal code missing', 'Add your postal code after your town and province.');
  if (jobs.length === 1) add('experience', 'Amount of experience', 2, 'Only one job listed', 'Add earlier jobs, internships or volunteer work you really did. If this is your only one, leave it as it is.');
  const noPlace = jobs.filter((j) => !j.placed);
  if (noPlace.length) add('jobplace', 'Employer location', 2, `No location for ${names(noPlace)}`, 'Add the town and country of each employer, or mark the job as Remote.');
  const noSchoolPlace = schools.filter((s) => !s.placed);
  if (noSchoolPlace.length) add('schoolplace', 'School location', 2, `No town or province for ${names(noSchoolPlace)}`, 'Add the town and province (or country) of each school.');
  if (outOfOrder(schools)) add('schoolorder', 'Order of schools', 3, 'An older qualification is listed above a newer one', 'List your newest qualification first.');
  if (outOfOrder(jobs)) add('joborder', 'Order of jobs', 3, 'An older job is listed above a newer one', 'List your newest job first.');
  const words = unknownWords(prose, speller);
  if (words.length) add('spelling', 'Spelling', 3, `Unknown words: ${words.join(', ')}`, `Check the spelling of ${words.join(', ')}.`);
  return out;
}
