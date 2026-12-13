/*
  Cover letter: the draft text, the letter "model" the preview and the PDF both draw from, and saving.
  No React and no browser-only code except localStorage (always inside try/catch), so it can be tested on its own.

  Flow
    resumeData + what the person typed (details)  ->  buildDraft()        a starting text, from the resume only
    resumeData + details + body                   ->  buildLetterModel()  everything the letter shows
    model                                         ->  utils/coverLetterPdf.js (layout, preview, PDF)

  The starter draft only repeats what is in the resume (names, job titles, employers, skills, qualification). It never
  invents achievements or claims. Everything in it can be edited by the person.

  Qualifications: a letter may name a degree, diploma or certificate only if the resume's Education or Certificates
  list it (utils/letterClaims.js, and routers/letter_quality.py on the server). The Summary and Skills are free text and
  can be filled from a job advert, so they never count, and the page removes any sentence of an app-written letter
  that claims an unlisted one.

  The AI (Groq, through utils/coverLetterAI.js) writes the letter body from buildResumeBrief(). When the person has
  pasted the link to the job advert, the server reads it (readJobPosting) and the position, company, address and what
  the job asks for are kept in the letter (jobUrl, requirements, duties); the AI then answers those requirements with
  what the resume says. The result is kept in letter.aiBody. The starter draft stays as the fallback for people who are
  signed out, not on Premium, or when the AI cannot be reached.

  The job target the person set on the resume (resumeData.jobTarget: position, company, address, requirements, duties)
  is imported into the letter when the page opens (syncWithTarget), so the advert is not read twice. What was imported
  is remembered in letter.imported. Change the target on the resume and the imported details follow; remove it and
  they are taken out of the letter too, unless the person has edited them in the letter since.
*/

import { isQualification } from '../components/Resume/Sections/skillFilter';
import { normalizeSignature } from './letterSignature';

export const TONES = [
  { id: 'formal', label: 'Formal' },
  { id: 'confident', label: 'Confident' },
  { id: 'warm', label: 'Warm' },
];
const TONE_IDS = TONES.map((t) => t.id);

// The letter's designs (drawn by utils/coverLetterPdf.js). The first one is what a letter starts with.
export const TEMPLATES = [
  { id: 'banner', label: 'Banner' },
  { id: 'classic', label: 'Classic' },
  { id: 'modern', label: 'Modern' },
  { id: 'executive', label: 'Executive' },
  { id: 'monogram', label: 'Monogram' },
  { id: 'elegant', label: 'Elegant' },
  { id: 'edge', label: 'Edge' },
  { id: 'split', label: 'Split' },
  { id: 'ribbon', label: 'Ribbon' },
  { id: 'minimal', label: 'Minimal' },
];
const TEMPLATE_IDS = TEMPLATES.map((t) => t.id);

// The colours a letter can take. The first one ('cream') keeps the page as it always was: a cream banner tinted with the
// resume's colour. Every other one is a modern light colour: the banner becomes a soft tint of `accent`, and the name,
// divider and signature a deep shade of it. A letter can also hold any '#rrggbb' the person picks themselves.
export const LETTER_COLORS = [
  { id: 'cream', label: 'Cream', accent: null },
  { id: 'sky', label: 'Sky', accent: '#4a90b8' },
  { id: 'mint', label: 'Mint', accent: '#3fa58a' },
  { id: 'blush', label: 'Blush', accent: '#d9889b' },
  { id: 'peach', label: 'Peach', accent: '#e39a6e' },
  { id: 'lavender', label: 'Lavender', accent: '#8b7fd0' },
  { id: 'mist', label: 'Mist', accent: '#64748b' },
];
const LETTER_COLOR_IDS = LETTER_COLORS.map((c) => c.id);
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

// Which accent the page is drawn with, and whether the banner is a light tint of it (a picked colour) or the cream default.
export const resolveLetterColor = (color, resumeAccent) => {
  const swatch = LETTER_COLORS.find((c) => c.id === color);
  if (swatch && swatch.accent) return { accent: swatch.accent, pastel: true };
  if (HEX_COLOR.test(color || '')) return { accent: String(color).toLowerCase(), pastel: true };
  return { accent: resumeAccent, pastel: false };
};

const MAX_FIELD = 200;
const MAX_URL = 2000;
const MAX_REQUIREMENTS = 15;
const MAX_DUTIES = 8;
const MAX_ITEM = 240;
const MAX_BODY = 8000;
const MAX_BULLETS = 3;
const MAX_JOB_CHARS = 2500; // must not exceed MAX_JOB_CHARS in routers/writing_ai.py
const MAX_SKILLS = 5;

/* ------------------------------------------------------------------ small text helpers */

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

// The builder keeps **bold**, *italic* and "- " bullets as plain text. A letter shows none of that markup.
export const stripMarkup = (text) =>
  clean(String(text ?? '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1'));

// One resume achievements box -> its lines, without bullet marks or markup.
export const achievementLines = (text) =>
  String(text ?? '')
    .split(/\r?\n/)
    .map((line) => stripMarkup(line.trim().replace(/^([-\u2022]\s+|\*\s+)/, '')))
    .filter(Boolean);

// "A, B and C"
export const joinList = (items) => {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
};

// Letters whose NAME starts with a vowel sound, for "an MBA", "an HR officer", "an MSc".
const VOWEL_SOUND_LETTERS = new Set('AEFHILMNORSX');

// "a" or "an" for the word that follows.
export const article = (word) => {
  const w = clean(word);
  if (!w) return 'a';
  if (/^[A-Z]{2}/.test(w)) return VOWEL_SOUND_LETTERS.has(w[0]) ? 'an' : 'a';
  if (/^(hono|hour|heir)/i.test(w)) return 'an';
  return /^[aeiou]/i.test(w) ? 'an' : 'a';
};

// Countries that close an address on a line of their own.
const COUNTRY = /^(south africa|republic of south africa|namibia|botswana|zimbabwe|mozambique|lesotho|eswatini|swaziland|zambia|malawi|kenya|nigeria|ghana|tanzania|uganda|united kingdom|england|scotland|wales|ireland|united states|united states of america|usa|canada|australia|new zealand|germany|france|netherlands|united arab emirates|uae|india)$/i;
const POSTAL_CODE = /^\d{4,5}$/;

// An address as the lines of a letter's address block, short enough to sit in a column.
//   "490 Theuns van Niekerk Street, Rooihuiskraal North, Centurion, Pretoria, Gauteng, South Africa" becomes
//     490 Theuns van Niekerk Street
//     Rooihuiskraal North, Centurion
//     Pretoria, Gauteng
//     South Africa
// The street (a first part with a number) and the country each get a line; the places between them are set two to a
// line, counted from the end so the last of those lines reads "town, province"; a postal code stays with the place
// before it. An address typed on several lines (or split with ";" or " | ") keeps its own lines, and a short one such
// as "Cape Town" stays one line.
export const addressLines = (address) => {
  const raw = String(address ?? '');
  const rows = raw.split(/\r?\n|\s*;\s*|\s+\|\s+/).map(clean).filter(Boolean);
  if (rows.length > 1) return rows;
  const parts = clean(raw).split(/\s*,\s*/).filter(Boolean);
  if (parts.length === 0) return [];
  if (parts.length < 3) return parts.length === 2 && /\d/.test(parts[0]) && !POSTAL_CODE.test(parts[1]) ? parts : [parts.join(', ')];

  const rest = [...parts];
  const street = /\d/.test(rest[0]) ? rest.shift() : '';
  const country = rest.length > 1 && COUNTRY.test(rest[rest.length - 1]) ? rest.pop() : '';
  const places = [];
  rest.forEach((part) => {
    if (POSTAL_CODE.test(part) && places.length > 0) places[places.length - 1] += `, ${part}`;
    else places.push(part);
  });
  const grouped = [];
  for (let end = places.length; end > 0; end -= 2) grouped.unshift(places.slice(Math.max(0, end - 2), end).join(', '));
  return [street, ...grouped, country].filter(Boolean);
};

// What a list in a saved letter must look like: short plain strings, no empties, no more than `max`.
const cleanList = (value, max) =>
  (Array.isArray(value) ? value : [])
    .map((item) => clean(item).slice(0, MAX_ITEM))
    .filter(Boolean)
    .slice(0, max);

/* ------------------------------------------------------------------ what the resume says */

const namedJobs = (resumeData) =>
  (Array.isArray(resumeData?.experiences) ? resumeData.experiences : []).filter((j) => clean(j.title) || clean(j.employer));

const namedEducation = (resumeData) =>
  (Array.isArray(resumeData?.education) ? resumeData.education : []).filter((e) => clean(e.institution) || clean(e.degree));

// A qualification typed or imported into Skills ("Diploma Operations Management", "Bachelor's degree") is not a skill and
// is never proof of one: only Education and Certificates say what the person holds (see letterClaims.js).
const namedSkills = (resumeData) =>
  (Array.isArray(resumeData?.skills) ? resumeData.skills : [])
    .map((s) => clean(s?.text))
    .filter((text) => text && !isQualification(text));

export const fullNameOf = (personal) => clean(`${personal?.firstName || ''} ${personal?.lastName || ''}`);

// Years a letter may claim: only work like the target position, overlaps counted once, gaps not counted.
// The server makes the same decision (backEnd/routers/letter_experience.py): change the two together.
const FIELDS = [
  /software|developer|programm\w+|full[- ]?stack|front[- ]?end|back[- ]?end|\bweb\b|devops|\bcoding\b/i,
  /\bproduction\b|\boperations?\b|manufactur\w*|\bfactory\b|\bplant\b|assembly|fabricat\w*|finisher|\bquality\b/i,
  /warehous\w*|logistic\w*|supply chain|\bstock\b|dispatch|inventory|\bdriver\b|\bfleet\b/i,
  /\bsales\b|business develop\w*|account manag\w*/i,
  /\badmin\w*|\bclerk\b|secretar\w*|receptionist|\boffice\b|data captur\w*/i,
  /accountant|accounting|bookkeep\w*|payroll|financ\w+/i,
  /human resources?|\bhr\b|recruit\w*|\btalent\b/i,
  /customer|call cent\w+|help ?desk/i,
  /marketing|social media|\bbrand\b/i,
  /\bnurs\w*|\bmedical\b|\bclinic\w*|pharmac\w*|care ?giver/i,
  /teach\w*|lectur\w*|\btutor\w*|educat\w+/i,
  /\bchef\b|\bcook\b|waiter|waitress|barista|hospitality/i,
  /\bretail\b|\bstore\b|cashier|merchandis\w*/i,
];
const SENIORITY_WORDS = new Set('senior junior assistant intern internship trainee graduate apprentice learnership entry level acting deputy'.split(' '));
const GENERIC_WORDS = new Set([...SENIORITY_WORDS, ...'manager management officer supervisor lead leader team head of and the a an founder co controller coordinator specialist consultant agent representative clerk executive director chief general engineer technician analyst associate principal staff worker department for in at to'.split(' ')]);
const ENTRY_LEVEL = /\b(intern(ship)?|junior|graduate|trainee|entry[- ]level|learnership|apprentice(ship)?)\b/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const fieldsOf = (title) => {
  const software = FIELDS[0].test(clean(title).replace(/business develop\w*/gi, ' '));
  return FIELDS.map((re, i) => (i === 0 ? software : re.test(title)) && i).filter((i) => i !== false);
};
const titleWords = (title) => (clean(title).toLowerCase().match(/[a-z]+/g) || []).map((w) => w.replace(/s+$/, ''));
const monthNumber = (value) => {
  const v = clean(value).toLowerCase();
  const n = /^\d+$/.test(v) ? Number(v) : MONTHS.indexOf(v.slice(0, 3)) + 1;
  return n >= 1 && n <= 12 ? n : 1;
};

const sameWork = (jobTitle, target) => {
  const bare = (t) => titleWords(t).filter((w) => !SENIORITY_WORDS.has(w)).join(' ');
  if (bare(jobTitle) && bare(jobTitle) === bare(target)) return true;
  const wanted = fieldsOf(target);
  if (fieldsOf(jobTitle).some((f) => wanted.includes(f))) return true;
  const core = titleWords(target).filter((w) => !GENERIC_WORDS.has(w));
  return titleWords(jobTitle).some((w) => !GENERIC_WORDS.has(w) && core.includes(w));
};

// 0 = state no number (entry-level position, under two years, or no job that clearly matches).
export const relevantYears = (jobs, position, profession = '', now = new Date()) => {
  const target = clean(position) || clean(profession);
  if (!target || ENTRY_LEVEL.test(clean(position))) return 0;
  const employerOf = (job) => clean(job.employer).toLowerCase();
  const matched = jobs.filter((job) => sameWork(job.title, target));
  const employers = new Set(matched.map(employerOf).filter(Boolean));
  // A promotion chain at one employer: "Assistant Manager" belongs with the "Production Manager" role after it.
  const chain = jobs.filter(
    (job) => !matched.includes(job) && clean(job.title) && fieldsOf(job.title).length === 0
      && titleWords(job.title).every((w) => GENERIC_WORDS.has(w)) && employers.has(employerOf(job)),
  );

  const spans = [...matched, ...chain]
    .map((job) => {
      const startYear = parseInt(job.startYear, 10);
      const endYear = job.current ? now.getFullYear() : parseInt(job.endYear, 10);
      if (!Number.isFinite(startYear) || !Number.isFinite(endYear)) return null;
      const endMonth = job.current ? now.getMonth() + 1 : monthNumber(job.endMonth);
      return [startYear * 12 + monthNumber(job.startMonth) - 1, endYear * 12 + endMonth - 1];
    })
    .filter((span) => span && span[1] > span[0])
    .sort((a, b) => a[0] - b[0]);

  let months = 0;
  let reached = 0;
  spans.forEach(([from, to]) => {
    months += Math.max(0, to - Math.max(from, reached));
    reached = Math.max(reached, to);
  });
  const years = Math.min(Math.floor(months / 12), 60);
  return years >= 2 ? years : 0;
};

// Job titles that stand alone ("as Head of Sales"), so no "a" before them.
const NO_ARTICLE_TITLE = /^(head|chief|director|vice|president|ceo|cto|cfo|coo)\b/i;

// "as a Front-End Developer at Acme", "as a Developer", or "at Acme" when the job has no title.
const asRole = (job) => {
  const title = clean(job.title);
  const employer = clean(job.employer);
  const role = title ? `as ${NO_ARTICLE_TITLE.test(title) ? '' : `${article(title)} `}${title}` : '';
  if (role && employer) return `${role} at ${employer}`;
  return role || `at ${employer}`;
};

/* ------------------------------------------------------------------ the draft */

const TONE_TEXT = {
  formal: {
    open: (target) => `I am writing to apply for ${target}.`,
    bullets: 'Key responsibilities and achievements in this role include:',
    skills: 'My core skills include',
    close: (who) =>
      `I would welcome the opportunity to discuss how my experience can contribute to ${who}. Thank you for your time and consideration.`,
  },
  confident: {
    open: (target) => `I am excited to apply for ${target}, and I believe my background is a strong match.`,
    bullets: 'Some of my key achievements in this role:',
    skills: 'My key strengths are',
    close: (who) =>
      `I would value the chance to discuss how I can contribute to ${who}. Thank you for considering my application.`,
  },
  warm: {
    open: (target) => `I would love to be considered for ${target}, and I am grateful for the chance to introduce myself.`,
    bullets: 'A few things I am proud of from this role:',
    skills: 'I enjoy working with',
    close: (who) =>
      `I would be delighted to talk about how I can help ${who}. Thank you so much for your time, and I look forward to hearing from you.`,
  },
};

// The position/company the letter is about, in a sentence-ready phrase.
const targetPhrase = (role, company) => {
  if (role && company) return `the ${role} position at ${company}`;
  if (role) return `the ${role} position at your organisation`;
  if (company) return `a role at ${company}`;
  return 'a role at your organisation';
};

/**
 * A starting text for the letter, built only from the resume and the details typed in the form.
 * Paragraphs are separated by a blank line; a line starting with "- " is a bullet.
 */
export function buildDraft(resumeData, details = {}) {
  const personal = resumeData?.personal || {};
  const jobs = namedJobs(resumeData);
  const education = namedEducation(resumeData);
  const skills = namedSkills(resumeData).slice(0, MAX_SKILLS);
  const tone = TONE_TEXT[TONE_IDS.includes(details.tone) ? details.tone : 'formal'];

  const role = clean(details.jobTitle);
  const company = clean(details.company);
  const profession = clean(personal.profession);

  const paragraphs = [];

  // 1. Who is writing, and for what.
  const years = Math.min(relevantYears(jobs, role, profession), relevantYears(jobs, profession));
  const intro = [tone.open(targetPhrase(role, company))];
  if (profession && years > 0) {
    intro.push(`I am ${article(profession)} ${profession} with ${years} ${years === 1 ? 'year' : 'years'} of professional experience.`);
  } else if (profession) {
    intro.push(`I am ${article(profession)} ${profession}.`);
  } else if (years > 0) {
    intro.push(`I bring ${years} ${years === 1 ? 'year' : 'years'} of professional experience.`);
  }
  paragraphs.push(intro.join(' '));

  // 2. The most recent job, its first few achievements, and the one before it.
  if (jobs.length > 0) {
    const latest = jobs[0];
    const bullets = achievementLines(latest.achievements).slice(0, MAX_BULLETS);
    let block = latest.current
      ? `I currently work ${asRole(latest)}.`
      : `Most recently, I worked ${asRole(latest)}.`;
    if (bullets.length > 0) block = `${block} ${tone.bullets}\n${bullets.map((b) => `- ${b}`).join('\n')}`;
    if (jobs[1]) block = `${block}\n\nBefore that, I worked ${asRole(jobs[1])}.`;
    paragraphs.push(block);
  }

  // 3. Skills and qualification.
  const about = [];
  if (skills.length > 0) about.push(`${tone.skills} ${joinList(skills)}.`);
  const qualification = education[0];
  if (qualification) {
    const degree = clean(qualification.degree);
    const field = clean(qualification.field);
    const institution = clean(qualification.institution);
    const degreeText = degree && field && !degree.toLowerCase().includes(field.toLowerCase()) ? `${degree} in ${field}` : degree;
    if (degreeText && institution) about.push(`I hold ${article(degreeText)} ${degreeText} from ${institution}.`);
    else if (degreeText) about.push(`I hold ${article(degreeText)} ${degreeText}.`);
    else if (institution && field) about.push(`I studied ${field} at ${institution}.`);
    else if (institution) about.push(`I studied at ${institution}.`);
  }
  if (about.length > 0) paragraphs.push(about.join(' '));

  // 4. Closing.
  paragraphs.push(tone.close(company || 'your team'));

  return paragraphs.join('\n\n');
}

/* ------------------------------------------------------------------ the body text -> blocks */

/**
 * The letter text -> [{ type: 'p', text } | { type: 'bullets', items: [text] }].
 * A blank line ends a paragraph. A line starting with "- " (or a bullet dot) is a bullet.
 * Single line breaks inside a paragraph are joined with a space.
 */
export function parseBody(body) {
  const blocks = [];
  let paragraph = [];
  let bullets = [];

  const flushParagraph = () => {
    if (paragraph.length > 0) blocks.push({ type: 'p', text: paragraph.join(' ') });
    paragraph = [];
  };
  const flushBullets = () => {
    if (bullets.length > 0) blocks.push({ type: 'bullets', items: bullets });
    bullets = [];
  };

  String(body ?? '')
    .split(/\r?\n/)
    .forEach((raw) => {
      const line = raw.trim();
      if (!line) {
        flushParagraph();
        flushBullets();
        return;
      }
      const bullet = line.match(/^[-\u2022]\s+(.*)$/);
      if (bullet) {
        flushParagraph();
        if (clean(bullet[1])) bullets.push(clean(bullet[1]));
        return;
      }
      flushBullets();
      paragraph.push(clean(line));
    });
  flushParagraph();
  flushBullets();
  return blocks;
}

/* ------------------------------------------------------------------ the letter model */

const todayISO = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

// '2026-11-07' -> '7 November 2026' (built from the parts, so the time zone can never move the day)
export const formatLetterDate = (iso) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!match) return '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(date.getTime()) || date.getMonth() !== Number(match[2]) - 1) return '';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
};

// What the person typed as the manager's name, ready for "Dear ...": "Dear Ms Dlamini," -> "Ms Dlamini"
const managerName = (value) => clean(value).replace(/^dear\s+/i, '').replace(/[,;:]+$/, '').trim();

// Which icon a website gets: LinkedIn and GitHub have their own, every other address a globe.
const siteIcon = (url) => (/(^|[./])linkedin\./i.test(url) ? 'linkedin' : /(^|[./])github\./i.test(url) ? 'github' : 'web');

/**
 * Everything the letter shows, as plain strings and blocks. The preview and the PDF both draw from this, so
 * they can never disagree.
 *   { name, profession, contactItems[], address[], dateText, recipient[], salutation, title, blocks[], closing, signName, signature }
 *   contactItems  [{ icon, text }]: email, phone and websites, each with the name of its icon (email, phone, linkedin,
 *                 github or web). Every design shows these in its header, with the icon in front of each detail
 *   address[]     the applicant's own address as lines (street; town, province, postal code). Every design sets it
 *                 on the right of the page with the date under it, and the employer's block on the left below the date
 *   title         the letter's subject line, "Application for <position>" (or "Application to <company>"; empty with neither)
 */
export function buildLetterModel(resumeData, letter, body) {
  const personal = resumeData?.personal || {};
  const name = fullNameOf(personal);
  const manager = managerName(letter?.hiringManager);

  const websites = (Array.isArray(personal.websites) ? personal.websites : [])
    .map((w) => clean(w?.url).replace(/^https?:\/\//i, '').replace(/\/$/, ''))
    .filter(Boolean);
  // Email, phone and websites, each with its icon. The town and province are not here: they are part of the address.
  const contactItems = [
    clean(personal.email) && { icon: 'email', text: clean(personal.email) },
    clean(personal.phone) && { icon: 'phone', text: clean(personal.phone) },
    ...websites.map((text) => ({ icon: siteIcon(text), text })),
  ].filter(Boolean);
  const cityLine = [clean(personal.city), clean(personal.province), clean(personal.postalCode)].filter(Boolean).join(', ');
  const address = [...addressLines(personal.streetAddress), cityLine].filter(Boolean);

  // "Application for Junior Developer": the letter's subject line. A position that already starts with "Application" is used as typed.
  // With a company but no position it is "Application to <company>"; with neither there is no subject line.
  const position = clean(letter?.jobTitle);
  const employer = clean(letter?.company);
  const title = position ? (/^application\b/i.test(position) ? position : `Application for ${position}`) : employer ? `Application to ${employer}` : '';

  return {
    name,
    profession: clean(personal.profession),
    contactItems,
    address,
    dateText: formatLetterDate(letter?.dateOverride || todayISO()),
    recipient: [manager, clean(letter?.company), ...addressLines(letter?.companyAddress)].filter(Boolean),
    salutation: manager ? `Dear ${manager},` : 'Dear Hiring Manager,',
    title,
    blocks: parseBody(body),
    closing: 'Yours sincerely,',
    signName: name,
    signature: normalizeSignature(letter?.signature), // the drawn or uploaded signature, drawn above the typed name (or null)
  };
}

/* ------------------------------------------------------------------ what the AI is given */

const clip = (value, max) => clean(value).slice(0, max);
const yearText = (value) => (/^\d{4}$/.test(clean(value)) ? clean(value) : '');

/**
 * The words of the resume, in the shape POST /api/writing/cover-letter expects. Contact details, address, photo,
 * date of birth and the like are left out on purpose: the AI does not need them to write a letter.
 * hasContent is false for a resume with nothing to write from.
 */
export function buildResumeBrief(resumeData, jobTitle = '') {
  const personal = resumeData?.personal || {};
  const allJobs = namedJobs(resumeData);

  const jobs = allJobs.slice(0, 6).map((job) => ({
    title: clip(job.title, 120),
    employer: clip(job.employer, 120),
    start_month: clip(job.startMonth, 12),
    start_year: yearText(job.startYear),
    end_month: job.current ? '' : clip(job.endMonth, 12),
    end_year: job.current ? '' : yearText(job.endYear),
    current: Boolean(job.current),
    achievements: achievementLines(job.achievements).join('\n').slice(0, MAX_JOB_CHARS),
  }));

  const education = namedEducation(resumeData)
    .slice(0, 4)
    .map((e) => ({
      degree: clip(e.degree, 120),
      field: clip(e.field, 120),
      institution: clip(e.institution, 120),
      year: yearText(e.gradYear),
    }));

  const skills = namedSkills(resumeData).slice(0, 20).map((s) => s.slice(0, 120));

  const languages = (resumeData?.languages?.enabled ? resumeData.languages.items || [] : [])
    .filter((l) => clean(l?.name))
    .slice(0, 8)
    .map((l) => (clean(l.level) ? `${clip(l.name, 60)} (${clip(l.level, 40)})` : clip(l.name, 60)));

  const certificates = (resumeData?.certificates?.enabled ? resumeData.certificates.items || [] : [])
    .filter((c) => clean(c?.name))
    .slice(0, 6)
    .map((c) => (clean(c.issuer) ? `${clip(c.name, 80)}, ${clip(c.issuer, 40)}` : clip(c.name, 120)));

  const projects = (resumeData?.projects?.enabled ? resumeData.projects.items || [] : [])
    .map((p) => [clean(p?.title), stripMarkup(p?.description).trim()].filter(Boolean).join(': ').slice(0, 600))
    .filter(Boolean)
    .slice(0, 6);

  // Resumes often state this under the free-text section rather than in the summary.
  const availability = (resumeData?.hobbies?.enabled ? stripMarkup(resumeData.hobbies.text) : '')
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((line) => /availab|notice period|start date|work type|open to (remote|hybrid|on-?site)/i.test(line))
    .join(' ')
    .trim()
    .slice(0, 300);

  const resume = {
    profession: clip(personal.profession, 120),
    summary: stripMarkup(resumeData?.summary).slice(0, 1500),
    jobs,
    education,
    skills,
    languages,
    certificates,
    projects,
    availability,
  };

  return {
    resume,
    yearsExperience: relevantYears(allJobs, jobTitle, personal.profession),
    hasContent: Boolean(resume.profession || resume.summary || jobs.length || education.length || skills.length),
  };
}

// A short fingerprint of what a generated letter was written from: tone, position, company and the resume's own
// words. When it no longer matches, the page offers to write the letter again.
const hashText = (text) => {
  let h = 5381;
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

export const aiSignature = (resumeData, letter) => {
  const parts = [
    TONE_IDS.includes(letter?.tone) ? letter.tone : 'formal',
    clean(letter?.jobTitle).toLowerCase(),
    clean(letter?.company).toLowerCase(),
    hashText(JSON.stringify(buildResumeBrief(resumeData).resume)),
  ];
  // What the job asks for counts too. A letter with no requirements keeps the signature it always had, so letters
  // saved before this existed are not suddenly reported as out of date.
  const requirements = cleanList(letter?.requirements, MAX_REQUIREMENTS);
  const duties = cleanList(letter?.duties, MAX_DUTIES);
  if (requirements.length > 0 || duties.length > 0) parts.push(hashText(JSON.stringify([requirements, duties])));
  return parts.join('|');
};

/* ------------------------------------------------------------------ the resume's job target */

// Same test as hasJobTarget() in the builder: a target the person skipped or removed is { skipped: true }.
const isLiveTarget = (target) => Boolean(target && !target.skipped && Array.isArray(target.keywords) && target.keywords.length > 0);

// The job details of a target, in the shape the letter keeps them. null when there is no target.
export const jobFromTarget = (target) => {
  if (!isLiveTarget(target)) return null;
  return {
    jobTitle: clean(target.title).slice(0, MAX_FIELD),
    company: clean(target.company).slice(0, MAX_FIELD),
    companyAddress: clean(target.address).slice(0, MAX_FIELD),
    requirements: cleanList(target.requirements, MAX_REQUIREMENTS),
    duties: cleanList(target.duties, MAX_DUTIES),
  };
};

// A short fingerprint of the job, so the letter can tell when the target on the resume has changed.
export const targetKeyOf = (target) => {
  const job = jobFromTarget(target);
  return job ? hashText(JSON.stringify([job.jobTitle, job.company, job.companyAddress, job.requirements, job.duties])) : '';
};

const sameList = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
const JOB_FIELDS = ['jobTitle', 'company', 'companyAddress'];
const JOB_LISTS = ['requirements', 'duties'];

// Puts the target's job into the letter and remembers what was put there.
export const applyTarget = (letter, target) => {
  const job = jobFromTarget(target);
  if (!job) return letter;
  return { ...letter, ...job, imported: { key: targetKeyOf(target), ...job } };
};

// Run when the cover letter page opens. Keeps the letter in step with the job target on the resume:
//   - a target and an empty letter (or one still holding exactly what was imported before): import it
//   - a target and details the person wrote or changed themselves: leave them (the page offers the import)
//   - no target any more (removed or skipped) and the letter holds an import: take the imported details out,
//     field by field, but only the ones the person has not edited since
export const syncWithTarget = (letter, target) => {
  const job = jobFromTarget(target);
  const snap = letter.imported;

  if (job) {
    if (snap && snap.key === targetKeyOf(target)) return letter;
    const empty = JOB_FIELDS.every((f) => !clean(letter[f])) && JOB_LISTS.every((f) => (letter[f] || []).length === 0);
    const untouched = Boolean(snap) && JOB_FIELDS.every((f) => letter[f] === snap[f]) && JOB_LISTS.every((f) => sameList(letter[f], snap[f]));
    return empty || untouched ? applyTarget(letter, target) : letter;
  }

  if (!snap) return letter;
  const next = { ...letter, imported: null };
  JOB_FIELDS.forEach((f) => {
    if (letter[f] === snap[f]) next[f] = '';
  });
  JOB_LISTS.forEach((f) => {
    if (sameList(letter[f], snap[f])) next[f] = [];
  });
  return next;
};

/* ------------------------------------------------------------------ saving */

const STORAGE_PREFIX = 'remopdf:coverLetter:';

export const defaultLetter = () => ({
  jobTitle: '',
  company: '',
  companyAddress: '',
  jobUrl: '', // the link to the job advert the person pasted
  requirements: [], // what the advert asks for (read from jobUrl; the person can remove items)
  duties: [], // what the role involves (read from the advert)
  hiringManager: '',
  dateOverride: '', // '' = today
  tone: 'formal',
  template: TEMPLATES[0].id, // the design of the page: 'banner' | 'classic' | 'modern' | 'executive' | 'monogram' | 'elegant' | 'edge' | 'split' | 'ribbon' | 'minimal'
  color: LETTER_COLORS[0].id, // the colour of the page: a LETTER_COLORS id, or '#rrggbb' the person picked
  body: '',
  bodyEdited: false, // false: the text is the AI letter (or the starter draft); true: the person has written their own
  aiBody: '', // the letter the AI wrote from the resume ('' = none yet)
  aiFor: '', // aiSignature() of what aiBody was written from
  length: 'full', // how long the AI writes it: 'full' | 'short' (the "Make it shorter" button)
  altBody: '', // the AI letter in the other length, so switching back costs nothing
  altFor: '', // aiSignature() of what altBody was written from
  imported: null, // { key, jobTitle, company, companyAddress, requirements, duties }: what was taken from the resume's job target
  signature: null, // { dataUrl, aspect, source }: the person's drawn or uploaded signature (utils/letterSignature.js), or null
});

const text = (value, max) => String(value ?? '').slice(0, max);

const normalizeImported = (value) => {
  if (!value || typeof value !== 'object' || typeof value.key !== 'string' || !value.key) return null;
  return {
    key: text(value.key, 40),
    jobTitle: text(value.jobTitle, MAX_FIELD),
    company: text(value.company, MAX_FIELD),
    companyAddress: text(value.companyAddress, MAX_FIELD),
    requirements: cleanList(value.requirements, MAX_REQUIREMENTS),
    duties: cleanList(value.duties, MAX_DUTIES),
  };
};

// Anything read back from storage becomes a complete, valid letter.
export const normalizeLetter = (saved) => {
  const base = defaultLetter();
  if (!saved || typeof saved !== 'object') return base;
  const edited = saved.bodyEdited === true && typeof saved.body === 'string';
  return {
    jobTitle: text(saved.jobTitle, MAX_FIELD),
    company: text(saved.company, MAX_FIELD),
    companyAddress: text(saved.companyAddress, MAX_FIELD),
    jobUrl: text(saved.jobUrl, MAX_URL),
    requirements: cleanList(saved.requirements, MAX_REQUIREMENTS),
    duties: cleanList(saved.duties, MAX_DUTIES),
    hiringManager: text(saved.hiringManager, MAX_FIELD),
    dateOverride: /^\d{4}-\d{2}-\d{2}$/.test(saved.dateOverride || '') ? saved.dateOverride : '',
    tone: TONE_IDS.includes(saved.tone) ? saved.tone : base.tone,
    template: TEMPLATE_IDS.includes(saved.template) ? saved.template : base.template,
    color: LETTER_COLOR_IDS.includes(saved.color) ? saved.color : HEX_COLOR.test(saved.color || '') ? String(saved.color).toLowerCase() : base.color,
    body: edited ? text(saved.body, MAX_BODY) : '',
    bodyEdited: edited,
    aiBody: typeof saved.aiBody === 'string' ? text(saved.aiBody, MAX_BODY) : '',
    aiFor: typeof saved.aiBody === 'string' && saved.aiBody ? text(saved.aiFor, 600) : '',
    length: saved.length === 'short' ? 'short' : 'full',
    altBody: typeof saved.altBody === 'string' ? text(saved.altBody, MAX_BODY) : '',
    altFor: typeof saved.altBody === 'string' && saved.altBody ? text(saved.altFor, 600) : '',
    imported: normalizeImported(saved.imported),
    signature: normalizeSignature(saved.signature),
  };
};

export const loadLetter = (key) => {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    return raw ? normalizeLetter(JSON.parse(raw)) : defaultLetter();
  } catch {
    return defaultLetter();
  }
};

export const saveLetter = (key, letter) => {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(letter));
  } catch {
    /* Storage can be blocked or full. The letter still works for this visit. */
  }
};

export const MAX_BODY_CHARS = MAX_BODY;
export const MAX_FIELD_CHARS = MAX_FIELD;
export const MAX_URL_CHARS = MAX_URL;
export const MAX_REQUIREMENT_ITEMS = MAX_REQUIREMENTS;
export const MAX_DUTY_ITEMS = MAX_DUTIES;
export const MAX_ITEM_CHARS = MAX_ITEM;
export const todayIso = todayISO;
