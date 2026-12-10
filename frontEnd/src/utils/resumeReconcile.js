/* -------------------------------------------------------------------------- */
/*  Two readers, one resume.                                                  */
/*                                                                            */
/*  The browser reads the file first (resumeTextParser.js); for Premium the   */
/*  AI (routers/resume_import_ai.py) then reads the SAME text. This file      */
/*  merges the two answers. No network, no DOM: tested in resumeImport.test.js */
/*                                                                            */
/*  Who wins, field by field:                                                 */
/*    - Words the person wrote (summary, bullets) stay exactly as the local   */
/*      reader copied them. The AI never rewrites them.                       */
/*    - Structure the AI is better at (which words are the employer and which */
/*      the place, which items are skills, city vs province) comes from the   */
/*      AI. The server has already thrown away anything that is not in the    */
/*      resume text.                                                          */
/*    - Dates, email and phone: the local reader's exact reading wins; the AI */
/*      only fills what the local reader missed.                              */
/*    - A job the local reader made up out of a heading ("Progressed into     */
/*      Assistant and Senior Management roles") is dropped when the AI left   */
/*      it out and it has no dates.                                           */
/* -------------------------------------------------------------------------- */

import { countFilledAreas } from './resumeTextParser.js';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const filled = (v) => (Array.isArray(v) ? v.length > 0 : v !== '' && v != null && v !== false);
const list = (v) => (Array.isArray(v) ? v : []);

const words = (s) => String(s || '').toLowerCase().match(/[\p{L}\d]{2,}/gu) || [];

/** Share of words two phrases have in common, 0 to 1 (0 when either is empty). */
export const overlap = (a, b) => {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let shared = 0;
  A.forEach((w) => {
    if (B.has(w)) shared += 1;
  });
  return shared / Math.max(A.size, B.size);
};

const formatDate = (month, year) => {
  const m = Number(month);
  return [m >= 1 && m <= 12 ? MONTH_NAMES[m - 1] : '', year].filter(Boolean).join(' ');
};

/** Pairs each AI entry with at most one local entry (best match first). Returns Map<aiIndex, localIndex>. */
const pairUp = (aiList, localList, score) => {
  const candidates = [];
  aiList.forEach((a, i) => localList.forEach((l, j) => {
    const s = score(a, l);
    if (s > 0) candidates.push({ i, j, s });
  }));
  candidates.sort((x, y) => y.s - x.s);
  const pairs = new Map();
  const taken = new Set();
  for (const { i, j } of candidates) {
    if (pairs.has(i) || taken.has(j)) continue;
    pairs.set(i, j);
    taken.add(j);
  }
  return { pairs, taken };
};

// Same job: a similar title, or the same start year at a similar employer. The same employer alone is not
// enough ("Assistant Manager" and "Senior Manager" at one factory are two jobs).
const jobScore = (a, l) => {
  const title = overlap(a.title, l.title);
  const employer = overlap(a.employer, l.employer);
  const sameStart = Boolean(a.startYear) && a.startYear === l.startYear;
  if (title >= 0.6) return title + employer * 0.5 + (sameStart ? 0.5 : 0);
  if (sameStart && employer >= 0.5) return 0.5 + employer * 0.5;
  return 0;
};

const educationScore = (a, l) => {
  const degree = overlap(a.degree, l.degree);
  const institution = overlap(a.institution, l.institution);
  const sameYear = Boolean(a.gradYear) && a.gradYear === l.gradYear;
  if (degree >= 0.5) return degree + institution * 0.5 + (sameYear ? 0.5 : 0);
  if (institution >= 0.5 && sameYear) return 0.5 + institution * 0.5;
  return 0;
};

const mergeJob = (local, ai) => {
  const out = { ...local };
  for (const key of ['title', 'employer', 'location']) if (text(ai[key])) out[key] = text(ai[key]);
  if (ai.remote) out.remote = true;
  if (!local.startYear && ai.startYear) {
    Object.assign(out, {
      startMonth: ai.startMonth || '',
      startYear: ai.startYear,
      endMonth: ai.endMonth || '',
      endYear: ai.endYear || '',
      current: Boolean(ai.current),
      startDate: formatDate(ai.startMonth, ai.startYear),
      endDate: ai.current ? 'Present' : formatDate(ai.endMonth, ai.endYear),
    });
  }
  if (!text(local.achievements) && text(ai.achievements)) out.achievements = ai.achievements;
  return out;
};

const fromAiJob = (ai) => ({
  title: text(ai.title),
  employer: text(ai.employer),
  location: text(ai.location),
  remote: Boolean(ai.remote),
  startMonth: ai.startMonth || '',
  startYear: ai.startYear || '',
  endMonth: ai.endMonth || '',
  endYear: ai.endYear || '',
  current: Boolean(ai.current),
  startDate: formatDate(ai.startMonth, ai.startYear),
  endDate: ai.current ? 'Present' : formatDate(ai.endMonth, ai.endYear),
  achievements: ai.achievements || '',
});

export function mergeExperiences(localJobs, aiJobs) {
  const local = list(localJobs);
  const ai = list(aiJobs);
  if (!ai.length) return local;
  const { pairs, taken } = pairUp(ai, local, jobScore);
  const merged = ai.map((job, i) => (pairs.has(i) ? mergeJob(local[pairs.get(i)], job) : fromAiJob(job)));
  // What only the local reader found stays when it is a real, dated job; an undated line the AI did not
  // count as a job is a heading it mistook for one.
  local.forEach((job, j) => {
    if (!taken.has(j) && job.startYear) merged.push(job);
  });
  return merged;
}

const mergeEducation = (local, ai) => {
  const out = { ...local };
  for (const key of ['institution', 'location', 'degree', 'field']) if (text(ai[key])) out[key] = text(ai[key]);
  if (!local.gradYear && ai.gradYear) {
    out.gradYear = ai.gradYear;
    out.gradMonth = ai.gradMonth || '';
  }
  if (!text(local.achievements) && text(ai.achievements)) out.achievements = ai.achievements;
  return out;
};

const fromAiEducation = (ai) => ({
  institution: text(ai.institution),
  location: text(ai.location),
  degree: text(ai.degree),
  field: text(ai.field),
  gradMonth: ai.gradMonth || '',
  gradYear: ai.gradYear || '',
  achievements: ai.achievements || '',
});

export function mergeEducations(localList, aiList) {
  const local = list(localList);
  const ai = list(aiList);
  if (!ai.length) return local;
  const { pairs, taken } = pairUp(ai, local, educationScore);
  const merged = ai.map((entry, i) => (pairs.has(i) ? mergeEducation(local[pairs.get(i)], entry) : fromAiEducation(entry)));
  local.forEach((entry, j) => {
    if (!taken.has(j) && entry.gradYear && (entry.degree || entry.institution)) merged.push(entry);
  });
  return merged;
}

/** The AI's skills are short names; the local reader's are fragments of "Label: item, item" lines. */
export function mergeSkills(localSkills, aiSkills, limit = 30) {
  const ai = list(aiSkills).map(text).filter(Boolean);
  const local = list(localSkills).map(text).filter(Boolean);
  const source = ai.length >= 5 ? ai : [...ai, ...local];
  const seen = new Set();
  const out = [];
  for (const skill of source) {
    const key = skill.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(skill);
    if (out.length >= limit) break;
  }
  return out;
}

const bareUrl = (u) => text(u).toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');

export function mergePersonalFields(localPersonal, aiPersonal) {
  const local = localPersonal && typeof localPersonal === 'object' ? localPersonal : {};
  const ai = aiPersonal && typeof aiPersonal === 'object' ? aiPersonal : {};
  const out = { ...local };
  for (const [key, value] of Object.entries(ai)) {
    if (key === 'websites' || !filled(value)) continue;
    if ((key === 'email' || key === 'phone') && filled(out[key])) continue; // the exact reading of the text wins
    out[key] = value;
  }
  // "Soshanguve South, Pretoria": when the AI's city already holds what the local reader called the province, that
  // was the second half of the city.
  const city = text(ai.city).toLowerCase();
  if (city && !text(ai.province) && text(out.province) && city.includes(text(out.province).toLowerCase())) delete out.province;

  const sites = [...list(local.websites), ...list(ai.websites)];
  const seen = new Set();
  const websites = sites.filter((site) => {
    const key = bareUrl(site?.url);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (websites.length) out.websites = websites;
  return out;
}

const mergeLanguages = (localList, aiList) => {
  const local = list(localList);
  const ai = list(aiList);
  if (!ai.length) return local;
  return ai.map((lang) => {
    if (lang.level) return lang;
    const known = local.find((l) => text(l.name).toLowerCase() === text(lang.name).toLowerCase());
    return known?.level ? { ...lang, level: known.level } : lang;
  });
};

/**
 * local: what resumeTextParser.parseResumeBlocks returned. ai: what /api/resume-import/ai returned (already checked
 * against the resume text by the server). Returns the shape ResumeBuilder's handleImport takes.
 */
export function reconcileParsed(local, ai) {
  const a = ai && typeof ai === 'object' ? ai : {};
  const l = local && typeof local === 'object' ? local : {};
  const out = {
    ...l,
    personal: mergePersonalFields(l.personal, a.personal),
    summary: text(l.summary) ? l.summary : text(a.summary),
    experiences: mergeExperiences(l.experiences, a.experiences),
    educations: mergeEducations(l.educations, a.educations),
    skills: mergeSkills(l.skills, a.skills),
  };
  const projects = list(a.projects).length ? a.projects : l.projects;
  const certificates = list(a.certificates).length ? a.certificates : l.certificates;
  const languages = mergeLanguages(l.languages, a.languages);
  if (list(projects).length) out.projects = projects;
  if (list(certificates).length) out.certificates = certificates;
  if (languages.length) out.languages = languages;
  const hobbies = text(l.hobbies) || text(a.hobbies);
  if (hobbies) out.hobbies = hobbies;
  const references = l.references || a.references;
  if (references) out.references = references;
  return out;
}

// A local result with this many filled areas (name/contact, links, summary, skills ...) ...
const CONFIDENT_AREAS = 3;

/**
 * ... is only trusted as is when it also found a part of the resume that matters. A name, a city and a summary with
 * no jobs, no education and no skills is a file that was misread (letter-spaced headings, an unusual layout), and
 * used to count as a success, so nothing ever double-checked it.
 */
export const isConfident = (parsed) =>
  Boolean(parsed)
  && countFilledAreas(parsed) >= CONFIDENT_AREAS
  && Boolean(parsed.experiences?.length || parsed.educations?.length || parsed.skills?.length);
