/*
  ATS score checker (the free page at /ats-score-checker).

  It takes a resume as plain text, and optionally a job advert, and says how well an applicant tracking system would read
  it. Everything is plain counting on the device: nothing is uploaded, it works offline and it costs nothing.

    analyzeResume({ text, jobText, jobTitle, blocks, layout, now }) -> {
      readable,                    false when the file has no text an ATS could read (a scan, a picture)
                                   (blocks: a PDF's positioned blocks; layout: docxLayout() of a .docx. Both optional; they let it spot columns.)
      score, label,                0-100, and the same label the builder uses (Excellent / Strong / Getting there / Just starting)
      mode,                        'job' when an advert was given (keywords count), else 'resume'
      parts: [{ id, label, weight, value, checks: [{ id, label, ok, detail, fix }] }]
      fixFirst: [{ id, label, gain, text }]        what to change first, biggest gain first
      strengths: [label]
      keywords,                    null without an advert, else { pct, covered, missing, mustMissing }
      qualifications,              null without an advert, else [{ kind, required, have, status, note }]
      capped,                      'columns' when a column layout held the score at 84, else ''
      stats                        words, bullets, bulletsWithFigures, skills, years, sections
    }

  How the 100 points are made (with an advert; without one the keyword and title shares go to the other parts):
    resume only                     with a job advert
    contact details        14       8
    sections               24       13
    readable text          16       9
    dates                  10       5
    measurable results     14       8
    action verbs            6       3
    length                 10       5
    wording                 6       4
    keywords                -       40
    job title               -       5

  Keyword matching is the builder's own (atsScore.js): plurals, British/American spelling and the verb/noun forms of
  common skills are folded together, and a product name that is also an ordinary word ("Excel", "Word") counts only
  where the resume plainly means the product. So this page and the builder's Job match panel agree.

  This is an estimate of how ATS software behaves in general. Every employer's system is different.
*/

import { norm, matchTerm, hasResultFigure, stripMarkup, scoreLabel } from '../components/Resume/Sections/atsScore.js';
import { findErrors, hasPostalCode, needsPostalCode } from './resumeErrors.js';
import { blocksToText, parseResumeBlocks, textToBlocks } from './resumeTextParser.js';
import { PLACEHOLDER_RE } from './placeholders.js';

const clamp01 = (n) => Math.max(0, Math.min(1, n));
const pct = (n) => Math.round(n * 100);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`;

const wordsOf = (s) => String(s || '').match(/[\p{L}\p{N}][\p{L}\p{N}'’+#./-]*/gu) || [];
const BULLET_LEAD = /^\s*(?:[-•●▪■◦○·‣⁃*–—♦◆◇►▸➤✓✔]|\d{1,2}[.)])\s+/;
const compact = (s) => String(s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z]/g, '');

/* -------------------------------------------------------------------------- */
/*  Sections                                                                   */
/* -------------------------------------------------------------------------- */

const HEADINGS = {
  summary: ['summary', 'professional summary', 'career summary', 'executive summary', 'profile', 'professional profile', 'personal profile', 'personal statement', 'career objective', 'objective', 'about me', 'about'],
  experience: ['experience', 'work experience', 'professional experience', 'employment', 'employment history', 'work history', 'career history', 'relevant experience', 'internships', 'internship experience'],
  education: ['education', 'education and training', 'education and qualifications', 'academic background', 'academic profile', 'academic qualifications', 'academic history', 'educational background', 'qualifications'],
  skills: ['skills', 'technical skills', 'key skills', 'core skills', 'core competencies', 'competencies', 'skills and tools', 'skills and abilities', 'professional skills', 'areas of expertise', 'expertise', 'technical proficiencies', 'technologies'],
  projects: ['projects', 'personal projects', 'selected projects', 'key projects', 'academic projects', 'portfolio'],
  certificates: ['certifications', 'certificates', 'certifications and training', 'certificates and training', 'training and certification', 'training and certifications', 'licenses and certifications', 'licences and certifications', 'courses', 'courses and certifications', 'training'],
  languages: ['languages', 'language skills'],
  interests: ['hobbies', 'interests', 'hobbies and interests', 'interests and hobbies', 'personal interests'],
  references: ['references', 'referees'],
  contact: ['contact', 'contact details', 'contact information'],
  details: ['details', 'personal details', 'personal information'],
};

const HEADING_LOOKUP = {};
Object.entries(HEADINGS).forEach(([key, list]) => list.forEach((alias) => { HEADING_LOOKUP[compact(alias)] = key; }));

const headingKey = (line) => {
  const t = String(line || '').trim().replace(/[:：]\s*$/, '');
  if (!t || t.length > 45 || BULLET_LEAD.test(t) || /[.!?]$/.test(t) || wordsOf(t).length > 6) return null;
  return HEADING_LOOKUP[compact(t)] || null;
};

// Lines before the first heading are the header (name, contact). Each recognised heading starts its own section.
function splitSections(lines) {
  const sections = {};
  const header = [];
  let current = null;
  lines.forEach((line) => {
    const key = headingKey(line);
    if (key) {
      current = key;
      if (!sections[key]) sections[key] = { heading: line.trim().replace(/[:：]\s*$/, ''), lines: [] };
      return;
    }
    if (current) sections[current].lines.push(line);
    else header.push(line);
  });
  return { header, sections };
}

// ALL-CAPS short lines that look like headings but are not one an ATS knows ("MY JOURNEY", "WHAT I BRING").
const ORG_WORDS = /\b(pty|ltd|inc|llc|plc|university|college|school|institute|academy|bank|group|holdings|limited|company|corporation|corp)\b/i;
const PERSONAL_LABEL = /^(date of birth|nationality|citizenship|gender|marital status|driver['’]?s licen[cs]e)$/i;
function unknownHeadings(lines) {
  const found = [];
  lines.forEach((line, i) => {
    const t = line.trim().replace(/[:：]\s*$/, '');
    if (i < 3 || !t || headingKey(t) || PERSONAL_LABEL.test(t)) return;
    if (!/^[A-Z][A-Z &/]{3,34}$/.test(t) || wordsOf(t).length > 3 || ORG_WORDS.test(t)) return;
    const next = lines.slice(i + 1).find((l) => l.trim());
    if (!next || (/^[A-Z][A-Z &/]+$/.test(next.trim()) && !BULLET_LEAD.test(next))) return;
    if (!found.includes(t)) found.push(t);
  });
  return found.slice(0, 4);
}

/* -------------------------------------------------------------------------- */
/*  Dates                                                                      */
/* -------------------------------------------------------------------------- */

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const YEAR = '(?:19|20)\\d{2}';
const START = `(?:${MONTH}\\.?,?\\s+${YEAR}|\\d{1,2}[/.-]${YEAR}|(?:0[1-9]|1[0-2])\\s+${YEAR}|${YEAR})`;
const END = `(?:present|current|now|to date|${START})`;
const RANGE_SOURCE = `\\b(${START})\\s*(?:-|–|—|to|until)\\s*(${END})`;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const dateStyle = (s) => (new RegExp(`^${MONTH}`, 'i').test(s) ? 'month name' : /^\d{1,2}[/.\s-]/.test(s) ? 'numbers' : /^(?:present|current|now|to date)$/i.test(s) ? 'word' : 'year only');

// -> month index (year * 12 + month), or null. `end` decides what a bare year means (start of it for a start, end of it for an end).
function monthIndex(raw, end, now) {
  const s = String(raw).trim().toLowerCase();
  if (/^(present|current|now|to date)$/.test(s)) return now.getFullYear() * 12 + now.getMonth();
  const year = (s.match(new RegExp(YEAR)) || [])[0];
  if (!year) return null;
  const named = MONTHS.indexOf(s.slice(0, 3));
  if (/^[a-z]/.test(s) && named >= 0) return Number(year) * 12 + named;
  const numeric = s.match(/^(\d{1,2})[/.\s-]/);
  if (numeric && Number(numeric[1]) >= 1 && Number(numeric[1]) <= 12) return Number(year) * 12 + Number(numeric[1]) - 1;
  return Number(year) * 12 + (end ? 11 : 0);
}

// A date that wrapped in a narrow column ("... | Mar" / "2018 – Dec 2020") is one date.
const MONTH_AT_END = new RegExp(`${MONTH}\\.?,?\\s*$`, 'i');
const YEAR_AT_START = new RegExp(`^${YEAR}\\b`);
function joinWrappedDates(lines) {
  const out = [];
  lines.forEach((line) => {
    const last = out.length - 1;
    if (last >= 0 && YEAR_AT_START.test(line.trim()) && MONTH_AT_END.test(out[last].trim())) out[last] = `${out[last].trim()} ${line.trim()}`;
    else out.push(line);
  });
  return out;
}

function dateRanges(lines, now) {
  const out = [];
  joinWrappedDates(lines).forEach((line) => {
    const re = new RegExp(RANGE_SOURCE, 'gi');
    let m = re.exec(line);
    while (m) {
      const from = monthIndex(m[1], false, now);
      const to = monthIndex(m[2], true, now);
      if (from !== null && to !== null && to >= from && to - from < 12 * 60) {
        out.push({ text: m[0], from, to: Math.min(to, now.getFullYear() * 12 + now.getMonth()), startStyle: dateStyle(m[1]), current: /present|current|now|to date/i.test(m[2]) });
      }
      m = re.exec(line);
    }
  });
  return out;
}

// Years of work shown by the dates, with overlapping jobs counted once.
function yearsWorked(ranges) {
  const sorted = ranges.map((r) => [r.from, Math.max(r.from, r.to)]).sort((a, b) => a[0] - b[0]);
  let months = 0;
  let cursor = -Infinity;
  sorted.forEach(([a, b]) => {
    const start = Math.max(a, cursor);
    if (b > start) months += b - start;
    cursor = Math.max(cursor, b);
  });
  return months / 12;
}

/* -------------------------------------------------------------------------- */
/*  Wording lists                                                              */
/* -------------------------------------------------------------------------- */

const VERB_BASES =
  'manage lead build increase reduce develop create deliver design implement improve achieve coordinate supervise train negotiate launch analyse analyze process handle maintain organise organize resolve generate establish streamline plan prepare monitor support assist drive grow win secure sell exceed oversee direct run operate execute produce deploy configure install repair inspect audit review report present write draft edit record track order purchase schedule recruit hire mentor coach teach advise consult research test debug migrate automate integrate optimise optimize standardise standardize redesign restructure transform modernise modernize expand open close collect reconcile balance forecast budget invoice approve verify ensure promote represent serve welcome greet respond answer clean cook bake assemble weld drive load unload pack dispatch deliver ship stock merchandise display price calculate compile update upgrade renovate construct fabricate machine program code engineer architect craft publish translate interpret facilitate chair convene initiate pioneer spearhead champion advocate unify lift cut save earn raise reach surpass complete finish submit file register enrol enroll counsel nurse treat diagnose dispense administer screen interview onboard evaluate assess measure document map model simulate diagnose renew negotiate resolve'.split(' ');

const forms = (base) => {
  const out = [base, `${base}s`, `${base}es`];
  if (base.endsWith('e')) out.push(`${base}d`);
  else if (/[^aeiou]y$/.test(base)) out.push(`${base.slice(0, -1)}ied`);
  else out.push(`${base}ed`, `${base}${base.slice(-1)}ed`);
  return out;
};
const ACTION_VERBS = new Set(VERB_BASES.flatMap(forms).concat(['led', 'built', 'ran', 'won', 'sold', 'wrote', 'taught', 'made', 'drove', 'grew', 'cut', 'set', 'began', 'oversaw', 'spearheaded', 'chaired', 'saw', 'held', 'kept', 'found', 'took', 'brought', 'gave', 'paid']));

const WEAK_PHRASES = ['responsible for', 'duties included', 'hard working', 'team player', 'go getter', 'self motivated', 'results driven', 'detail oriented', 'references available upon request', 'think outside the box', 'jack of all trades', 'people person'];

/* -------------------------------------------------------------------------- */
/*  Education level                                                            */
/* -------------------------------------------------------------------------- */

const LEVELS = [
  { rank: 1, name: 'Matric / Grade 12', re: /\b(?:matric|grade\s*12|national senior certificate|nsc|senior certificate|high school|secondary school|a-levels?)\b/i },
  { rank: 2, name: 'Certificate', re: /\b(?:higher certificate|national certificate|certificate|n[4-6])\b/i },
  { rank: 3, name: 'Diploma', re: /\b(?:diploma|national diploma|advanced diploma|hnd|hnc)\b/i },
  { rank: 4, name: 'Degree', re: /\b(?:degree|bachelor(?:'?s)?|b\.?sc|b\.?com|b\.?tech|b\.?eng|b\.?a\b|undergraduate)\b/i },
  { rank: 5, name: 'Honours / postgraduate', re: /\b(?:honou?rs|postgraduate|post-graduate|pgdip|pgce)\b/i },
  { rank: 6, name: 'Master’s', re: /\b(?:master(?:'?s)?|m\.?sc|mba|m\.?com|m\.?tech|m\.?eng)\b/i },
  { rank: 7, name: 'Doctorate', re: /\b(?:ph\.?d|doctorate|doctoral)\b/i },
];

const levelsIn = (text) => LEVELS.filter((l) => l.re.test(text));

/* -------------------------------------------------------------------------- */
/*  Reading a job advert                                                       */
/* -------------------------------------------------------------------------- */

// Skills, tools and duties worth looking for. Matched through norm(), so "organisation" and "organization" are one word.
const SKILL_VOCAB =
  'JavaScript|TypeScript|Python|Java|C++|C#|SQL|MySQL|PostgreSQL|MongoDB|React|Angular|Vue|Node.js|Express|Django|Flask|Spring|PHP|Laravel|Ruby|Swift|Kotlin|Android|iOS|Flutter|HTML|CSS|Sass|Tailwind|Bootstrap|Git|GitHub|GitLab|Docker|Kubernetes|AWS|Azure|Google Cloud|Linux|Bash|REST|API|GraphQL|Microservices|CI/CD|Jenkins|Terraform|Agile|Scrum|Kanban|Jira|Confluence|Unit Testing|Selenium|Cypress|Machine Learning|Data Analysis|Data Science|Tableau|Power BI|Excel|Pandas|NumPy|TensorFlow|ETL|Data Warehouse|Cybersecurity|Networking|TCP/IP|VMware|Active Directory|SAP|Oracle|Salesforce|HubSpot|SharePoint|Microsoft Office|Microsoft Word|Microsoft Excel|PowerPoint|Outlook|Google Workspace|Data Entry|Filing|Diary Management|Calendar Management|Travel Arrangements|Minute Taking|Bookkeeping|Payroll|Invoicing|Accounts Payable|Accounts Receivable|Reconciliation|Bank Reconciliation|Month-End|Financial Reporting|Financial Statements|Budgeting|Forecasting|VAT|Sage|Pastel|QuickBooks|Xero|IFRS|Auditing|Tax|Credit Control|Procurement|Supply Chain|Inventory Management|Stock Control|Logistics|Warehouse|Forklift|Customer Service|Customer Relationship Management|CRM|Sales|B2B|Lead Generation|Cold Calling|Negotiation|Account Management|Key Accounts|Upselling|Cross-Selling|Call Centre|Telesales|Retail|Merchandising|Social Media|SEO|Content Marketing|Copywriting|Email Marketing|Google Analytics|Brand Management|Market Research|Project Management|People Management|Team Leadership|Leadership|Stakeholder Management|Change Management|Performance Management|Recruitment|Onboarding|Training|Coaching|Mentoring|Employee Relations|Labour Relations|Health and Safety|Risk Management|Compliance|Quality Assurance|Quality Control|ISO 9001|Six Sigma|Lean|Process Improvement|Root Cause Analysis|Reporting|Communication|Teamwork|Problem Solving|Time Management|Attention to Detail|Adaptability|Critical Thinking|Presentation|Patient Care|Nursing|AutoCAD|SolidWorks|PLC|Maintenance|Welding|Customer Support|Technical Support|Troubleshooting|Public Speaking|Report Writing|Research|Administration|Scheduling|Planning|Driver Licence|Own Transport|Code Review|Petty Cash|Telephone Etiquette|Customer Relations'.split('|');

const VOCAB = SKILL_VOCAB.map((display) => ({ display, key: norm(display) })).filter((v) => v.key);

const STOP = new Set(
  'a an and or but if of at by for with about against between into through during before after above below to from up down in out on off over under again further then once here there when where why how all any both each few more most other some such no nor not only own same so than too very can will just don should now is are was were be been being have has had having do does did doing the this that these those i me my we our you your he she it its they them their what which who whom as until while because'.split(' ')
);

const GENERIC = new Set(
  'work working works team teams role roles job jobs company candidate candidates applicant position positions opportunity environment ability able strong excellent good great best high new well including include includes related relevant various variety provide providing ensure ensuring support supporting help helping make making use using used need needs needed looking seeking join day days time part full based level levels range area areas within across also etc per one two three must should would may years year month months least minimum preferred required requirements requirement responsibilities responsibility duties knowledge understanding experience experienced skills skill proven track record demonstrated demonstrate successful success similar equivalent plus bonus advantage benefit benefits salary apply application applications email send cv resume closing date people person individual someone ideal key main general overall daily weekly able willing eager passionate motivated dynamic fast growing leading leader growth exciting great offer offers offering working'.split(' ')
);

const REQ_HEAD = /^(?:minimum |key |essential |desired |core )?(?:requirements?|qualifications?|skills?(?: and (?:experience|qualifications?))?|what you(?:'|’)?ll need|what we(?:'|’)?re looking for|about you|who you are|you have|essential|must have)\b/i;
const RESP_HEAD = /^(?:key )?(?:responsibilities|duties|the role|role overview|about the (?:role|job)|what you(?:'|’)?ll do)\b/i;
// Parts of an advert about the company and the deal, not the job: their words are not keywords.
const SKIP_HEAD = /^(?:about (?:us|the company)|who we are|our company|company (?:overview|profile)|benefits|what we offer|we offer|how to apply|to apply|closing date|salary|remuneration|equal opportunity)\b/i;
const MUST_LINE = /\b(must|required|requires|essential|mandatory|minimum|necessary|at least)\b/i;

// Tokens: words (node.js, ci/cd, c++), and the punctuation that ends a phrase.
const TOKEN = /[A-Za-z0-9][A-Za-z0-9+#]*(?:[./][A-Za-z0-9+#]+)*|[,;:()[\]•|!?]|\.(?=\s|$)/g;
const isBreak = (t) => /^[,;:()[\]•|!?.]$/.test(t);

export function extractJobKeywords(jobText, { limit = 24 } = {}) {
  const text = String(jobText || '').replace(/\r/g, '').replace(/['’]s\b/g, '');
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const found = new Map(); // key -> { term, count, must, n, vocab }

  const touch = (key, term, n, must, vocab) => {
    const item = found.get(key) || { term, count: 0, must: false, n, vocab: false };
    item.count += 1;
    item.must = item.must || must;
    item.vocab = item.vocab || vocab;
    found.set(key, item);
  };

  let inReq = false;
  let skipping = false;
  lines.forEach((line) => {
    const short = wordsOf(line).length <= 8;
    if (short && SKIP_HEAD.test(line)) {
      skipping = true;
      inReq = false;
      return;
    }
    if (short && RESP_HEAD.test(line)) {
      skipping = false;
      inReq = false;
      return;
    }
    if (short && REQ_HEAD.test(line)) {
      skipping = false;
      inReq = true;
      return;
    }
    if (skipping) return;
    const must = inReq || MUST_LINE.test(line);

    // Phrases: runs of words between stop words, broken at punctuation.
    const tokens = line.match(TOKEN) || [];
    let run = [];
    const flush = () => {
      for (let n = 1; n <= 3; n += 1) {
        for (let i = 0; i + n <= run.length; i += 1) {
          const words = run.slice(i, i + n);
          if (words.every((w) => GENERIC.has(w.toLowerCase()))) continue;
          if (n === 1 && (words[0].length < 4 || /^\d+$/.test(words[0]) || GENERIC.has(words[0].toLowerCase()) || ACTION_VERBS.has(words[0].toLowerCase()))) continue;
          if (GENERIC.has(words[0].toLowerCase()) || GENERIC.has(words[n - 1].toLowerCase())) continue;
          const term = words.join(' ');
          const key = norm(term);
          if (key) touch(key, term, n, must, false);
        }
      }
      run = [];
    };
    tokens.forEach((t) => {
      if (isBreak(t) || STOP.has(t.toLowerCase())) flush();
      else run.push(t);
    });
    flush();

    // Known skills and tools, wherever they sit in the line.
    const space = ` ${norm(line)} `;
    VOCAB.forEach((v) => {
      if (space.includes(` ${v.key} `)) {
        const item = found.get(v.key);
        // The phrase pass has counted it already when it sits between stop words; count it once per line either way.
        if (!item || item.n !== v.key.split(' ').length || !item.count) touch(v.key, v.display, v.key.split(' ').length, must, true);
        else {
          item.vocab = true;
          item.term = v.display;
          item.must = item.must || must;
        }
      }
    });
  });

  // Keep what is worth looking for.
  const kept = [...found.entries()]
    .map(([key, i]) => ({ key, ...i }))
    .filter((i) => i.vocab || (i.n >= 2 && i.count >= 2) || (i.n === 1 && i.count >= 3))
    .map((i) => ({ ...i, weight: i.count * (i.vocab ? 2 : 1) * (i.must ? 1.5 : 1) * (i.n > 1 ? 1.3 : 1) }))
    .sort((a, b) => b.weight - a.weight);

  const chosen = [];
  kept.forEach((c) => {
    if (chosen.length >= limit) return;
    // A word inside a longer chosen phrase adds nothing ("project" next to "project management").
    const inside = chosen.some((o) => o.key !== c.key && ` ${o.key} `.includes(` ${c.key} `) && c.count <= o.count * 1.5);
    const contains = chosen.some((o) => o.key !== c.key && ` ${c.key} `.includes(` ${o.key} `) && o.count <= c.count * 1.5 && !o.vocab);
    if (inside) return;
    if (contains) {
      const i = chosen.findIndex((o) => ` ${c.key} `.includes(` ${o.key} `) && !o.vocab);
      chosen.splice(i, 1);
    }
    chosen.push(c);
  });

  return chosen.map((c) => ({ term: c.term, must: c.must && (c.vocab || c.count >= 2), count: c.count }));
}

// "Senior Sales Consultant - Johannesburg" -> the advert's own title, when its first line looks like one.
export function guessJobTitle(jobText) {
  const lines = String(jobText || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const labelled = lines.map((l) => l.match(/^(?:job\s+)?(?:title|position|role|vacancy)\s*[:\-–]\s*(.{3,80})$/i)).find(Boolean);
  if (labelled) return labelled[1].trim();
  const first = lines[0] || '';
  return wordsOf(first).length <= 9 && !/[.!?]$/.test(first) && first.length >= 3 ? first : '';
}

const LEVEL_WORDS = /\b(senior|junior|jr|sr|lead|principal|staff|intern|trainee|graduate|entry level|ii|iii|iv)\b\.?/gi;
const coreTitle = (title) =>
  norm(String(title || '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').split(/\s[-–|@/]\s|,/)[0].replace(LEVEL_WORDS, ' '));

// The years of experience and the level of education the advert asks for.
function advertRequirements(jobText) {
  const text = String(jobText || '');
  const lines = text.split('\n');
  const yearsRe = /(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?\s*)?years?(?:['’]s?)?\s*(?:of\s+)?(?:[a-z-]+\s+){0,3}?(?:experience|exp)\b/i;
  const yearsLine = lines.find((l) => yearsRe.test(l));
  const years = yearsLine ? Number(yearsLine.match(yearsRe)[1]) : null;

  const reqLines = lines.filter((l) => MUST_LINE.test(l) || /qualification|degree|diploma|matric|grade 12/i.test(l));
  const pool = reqLines.length ? reqLines.join('\n') : text;
  const wanted = levelsIn(pool);
  // "Diploma or degree": the lowest level named is what is asked for.
  const level = wanted.length ? wanted.reduce((a, b) => (b.rank < a.rank ? b : a)) : null;
  return { years: years && years > 0 && years < 40 ? years : null, level };
}

/* -------------------------------------------------------------------------- */
/*  Checks                                                                     */
/* -------------------------------------------------------------------------- */

// A part is a few checks; its value is the points earned out of the points on offer.
const makePart = (id, label, checks) => {
  const total = checks.reduce((s, c) => s + (c.pts || 1), 0);
  const earned = checks.reduce((s, c) => s + (c.pts || 1) * clamp01(c.ok), 0);
  return { id, label, value: total ? earned / total : 0, checks };
};
const check = (id, label, ok, detail, fix, pts = 1) => ({ id, label, ok: clamp01(ok), detail, fix, pts });

const WEIGHTS_RESUME = { contact: 14, sections: 24, readable: 16, dates: 10, results: 14, verbs: 6, length: 10, wording: 6 };
const WEIGHTS_JOB = { keywords: 40, title: 5, contact: 8, sections: 13, readable: 9, dates: 5, results: 8, verbs: 3, length: 5, wording: 4 };

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const LINK_RE = /(?:linkedin\.com|github\.com|gitlab\.com|behance\.net|portfolio|https?:\/\/|www\.)/i;
const LOCATION_RE = /\b[A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)*,\s*[A-Z][a-zA-Z]+(?:\s[A-Z][a-zA-Z]+)*\b|\bSouth Africa\b|\b(?:Gauteng|Western Cape|KwaZulu-Natal|Eastern Cape|Free State|Limpopo|Mpumalanga|North West|Northern Cape)\b/;

// How many times the text jumps from the bottom of one column to the top of the next (a PDF's blocks carry `y` and `textX`).
// A new page starts at the top too, but at the same left edge, so it is not counted. Null when the blocks have no positions.
function columnSwitches(blocks) {
  if (!Array.isArray(blocks) || blocks.length < 2 || !blocks.some((b) => Number.isFinite(b.y) && Number.isFinite(b.textX))) return null;
  let n = 0;
  for (let i = 1; i < blocks.length; i += 1) {
    const a = blocks[i - 1];
    const b = blocks[i];
    if ([a.y, b.y, a.textX, b.textX].every(Number.isFinite) && b.y - a.y > 120 && b.textX - a.textX > 70) n += 1;
  }
  return n;
}

// A two-column PDF lists its text in drawing order, often sidebar first. Put the column with most of the words first,
// each column in one run across pages, so headings keep their own lines. The column check still reports the layout.
function orderColumns(blocks) {
  const left = Math.min(...blocks.map((b) => b.textX).filter(Number.isFinite));
  const near = blocks.filter((b) => !(b.textX - left > 100));
  const far = blocks.filter((b) => b.textX - left > 100);
  if (near.length < 5 || far.length < 5) return blocks;
  const size = (list) => wordsOf(list.map((b) => b.text).join(' ')).length;
  return size(far) > size(near) ? [...far, ...near] : [...near, ...far];
}

// The same text under the headings the parser knows ("Academic Profile" -> EDUCATION), with plain bullets. A summary with
// no heading above it is given one.
function standardText(header, sections) {
  const names = { summary: 'PROFESSIONAL SUMMARY', experience: 'WORK EXPERIENCE', education: 'EDUCATION', skills: 'SKILLS', projects: 'PROJECTS', certificates: 'CERTIFICATIONS', languages: 'LANGUAGES', interests: 'INTERESTS', references: 'REFERENCES' };
  const prose = header.filter((l) => wordsOf(l).length >= 6 && !/@/.test(l));
  const unlabelled = !sections.summary && wordsOf(prose.join(' ')).length >= 25;
  const out = header.filter((l) => !(unlabelled && prose.includes(l)));
  if (unlabelled) out.push('', names.summary, prose.join(' '));
  Object.entries(sections).forEach(([key, part]) => {
    if (names[key]) out.push('', names[key], ...part.lines.map((l) => l.replace(/^\s*[♦◆◇►▸➤✓✔]\s*/, '- ')));
  });
  // A job title in capitals that wrapped onto two lines is one title.
  return out.join('\n').replace(/^([A-Z][A-Z &/]+)\n(?=[A-Z][A-Z &/]* \| )/gm, (all, first) => (headingKey(first) ? all : `${first} `));
}

// What findErrors needs, read back out of the file's text.
function recordsFrom(input, lines, contactText) {
  const parsed = parseResumeBlocks(typeof input === 'string' ? textToBlocks(input) : input) || {};
  const when = (month, year) => (Number(year) ? Number(year) * 12 + (Number(month) || 1) : null);
  // The line naming the school or employer, with a place after a divider ("University · New Brunswick, Canada").
  const placedOnLine = (name) => {
    const line = name && lines.find((l) => l.includes(name));
    return Boolean(line && /[·|,–-]\s*\p{Lu}/u.test(line.slice(line.indexOf(name) + name.length)));
  };
  return {
    // null: this country has no postal codes, so there is nothing to ask for.
    postalCode: needsPostalCode([parsed.personal?.city, parsed.personal?.province, parsed.personal?.streetAddress].join(' '))
      ? Boolean(parsed.personal?.postalCode) || hasPostalCode(contactText) : null,
    summary: parsed.summary,
    bullets: [...(parsed.experiences || []), ...(parsed.educations || [])].map((e) => e.achievements),
    jobs: (parsed.experiences || []).map((j) => ({ name: j.employer || j.title, placed: Boolean(j.location || j.remote) || placedOnLine(j.employer), when: when(j.startMonth, j.startYear) })),
    schools: (parsed.educations || parsed.education || []).filter((e) => e.institution).map((e) => ({ name: e.institution, placed: Boolean(e.location) || placedOnLine(e.institution), when: when(e.gradMonth, e.gradYear) })),
    prose: [parsed.summary, ...(parsed.experiences || []).map((j) => j.achievements), ...(parsed.educations || []).map((e) => e.achievements), (parsed.skills || []).map((s) => (typeof s === 'string' ? s : s.text)).join(', ')],
  };
}

export function analyzeResume({ records = null, speller = null, text, jobText = '', jobTitle = '', jobKeywords = null, blocks = null, layout = null, now = new Date() } = {}) {
  const switches = columnSwitches(blocks);
  const source = String((switches > 0 ? blocksToText(orderColumns(blocks)) : text) || '').replace(/\r/g, '');
  // An address broken after the "@" is joined to be read, and reported below.
  const splitEmail = /[a-z0-9._%+-]@[ \t]*\n\s*[a-z0-9-]+\.[a-z]{2,}/i.test(source);
  const raw = source.replace(/([a-z0-9._%+-]@)[ \t]*\n\s*(?=[a-z0-9-]+\.[a-z]{2,})/gi, '$1');
  const lines = raw.split('\n');
  const plain = stripMarkup(raw);
  const words = wordsOf(plain).length;
  const givenTerms = Array.isArray(jobKeywords) ? jobKeywords.filter((k) => k && String(k.term || '').trim()) : [];
  const hasJob = String(jobText || '').trim().length >= 40 || givenTerms.length > 0;

  // Almost nothing came out of the file: a scan or a picture. A short resume that does have words is still scored (and told it is short).
  if (words < 15) {
    return { readable: false, score: 0, label: scoreLabel(0), mode: hasJob ? 'job' : 'resume', parts: [], fixFirst: [], strengths: [], keywords: null, qualifications: null, stats: { words } };
  }

  const { header, sections } = splitSections(lines);
  const headerText = [...header, ...(sections.contact ? sections.contact.lines : [])].join('\n');
  const head = lines.filter((l) => l.trim()).slice(0, 14).join('\n');

  /* ---- contact ---- */
  const firstLine = (header.find((l) => l.trim()) || lines.find((l) => l.trim()) || '').trim();
  const nameOk = /^[\p{L}][\p{L}'’.-]*(?:\s+[\p{L}][\p{L}'’.-]*){1,3}$/u.test(firstLine) && !/\d|@/.test(firstLine);
  const phoneOk = (`${head}\n${sections.contact ? sections.contact.lines.join('\n') : ''}`.match(/(?:\+?\d[\d\s().-]{7,}\d)/g) || []).some((p) => p.replace(/\D/g, '').length >= 9 && p.replace(/\D/g, '').length <= 15 && !new RegExp(`^\\s*${YEAR}`).test(p));
  const emailOk = EMAIL_RE.test(head) || EMAIL_RE.test(headerText);
  const linkOrPlace = LINK_RE.test(`${head}\n${headerText}`) || LOCATION_RE.test(`${head}\n${headerText}`);
  const contact = makePart('contact', 'Contact details', [
    check('name', 'Your name at the top', nameOk ? 1 : 0, nameOk ? firstLine : 'No name found on the first line', 'Put your full name on the first line, with nothing else on it.', 2),
    check('email', 'Email address', emailOk ? (splitEmail ? 0.5 : 1) : 0, !emailOk ? 'No email found' : splitEmail ? 'Your email is broken across two lines' : 'Found', splitEmail ? 'Keep your email address on one line, or an ATS may save only half of it.' : 'Add an email address in the body of the page, written out in full. Many ATS skip the page header.', 3),
    check('phone', 'Phone number', phoneOk ? 1 : 0, phoneOk ? 'Found in the header' : 'No phone number found near the top', 'Add a phone number in the body of the page. Many ATS skip the page header.', 3),
    check('where', 'Town or a profile link', linkOrPlace ? 1 : 0, linkOrPlace ? 'A town or link is there' : 'No town, LinkedIn or portfolio link found', 'Add your town or city, and a LinkedIn link if you have one.', 1),
  ]);

  /* ---- sections ---- */
  const skillItems = (sections.skills ? sections.skills.lines : [])
    .flatMap((l) => l.replace(BULLET_LEAD, '').split(/[,;|•·]|\s{2,}/))
    .map((s) => stripMarkup(s).trim())
    .filter((s) => s.length >= 2 && s.length <= 40 && wordsOf(s).length <= 5);
  const hasExp = Boolean(sections.experience && sections.experience.lines.some((l) => l.trim()));
  const hasEdu = Boolean(sections.education && sections.education.lines.some((l) => l.trim()));
  const hasSkills = Boolean(sections.skills) && skillItems.length > 0;
  const hasSummary = Boolean(sections.summary && wordsOf(sections.summary.lines.join(' ')).length >= 15);
  const odd = unknownHeadings(lines);
  // A paragraph under the name with no heading is still a summary, but an ATS may not file it as one.
  const unlabelled = !hasSummary && wordsOf(header.slice(1).filter((l) => wordsOf(l).length >= 6 && !/@/.test(l)).join(' ')).length >= 25;
  const sectionPart = makePart('sections', 'Sections an ATS looks for', [
    check('experience', 'Work experience', hasExp ? 1 : 0, hasExp ? `Found under “${sections.experience.heading}”` : 'No “Work experience” heading found', 'Add a heading called Work Experience (or Employment History) above your jobs.', 9),
    check('education', 'Education', hasEdu ? 1 : 0, hasEdu ? `Found under “${sections.education.heading}”` : 'No “Education” heading found', 'Add a heading called Education above your qualifications.', 6),
    check('skills', 'Skills (five or more)', hasSkills ? clamp01(skillItems.length / 5) : 0, hasSkills ? `${plural(skillItems.length, 'skill')} listed` : 'No “Skills” heading with a list found', 'Add a Skills heading with at least five skills, one after another.', 6),
    check('summary', 'A short summary', hasSummary ? 1 : unlabelled ? 0.5 : 0, hasSummary ? 'Found at the top' : unlabelled ? 'Found, but it has no heading' : 'No summary or profile found', unlabelled ? 'Add a heading called Profile above your opening paragraph.' : 'Add two or three lines at the top about what you do, using words from the job.', 3),
    ...(odd.length ? [check('headings', 'Standard heading names', 0.5, `An ATS may not recognise: ${odd.join(', ')}`, `Rename ${odd[0]} to a standard heading such as Work Experience, Education or Skills.`, 2)] : []),
  ]);

  /* ---- readable text ---- */
  const noise = (raw.match(/[\uE000-\uF8FF\uFFFD]/g) || []).length;
  const icons = (lines.map((l) => l.replace(BULLET_LEAD, '').replace(/^\s*[•♦◆]\s*$/, '')).join('\n').match(/[\p{Extended_Pictographic}\u2190-\u21FF\u2600-\u27BF\u2B00-\u2BFF]/gu) || []).filter((c) => !/[©®™]/.test(c)).length;
  const spaced = lines.filter((l) => /\b(?:[A-Za-z]\s){5,}[A-Za-z]\b/.test(l)).length;
  const layoutKnown = switches !== null || Boolean(layout);
  const tableLayout = Boolean(layout && layout.tableColumns >= 2 && layout.tableShare >= 0.4);
  const inColumns = (switches || 0) > 0 || tableLayout;
  const readableChecks = [
    check('glyphs', 'Plain, readable characters', noise === 0 ? 1 : noise < 6 ? 0.5 : 0, noise === 0 ? 'No unreadable characters' : `${plural(noise, 'unreadable character')} (often icons or odd fonts)`, 'Use a standard font and plain text. Icon fonts come out as boxes or gaps.', 2),
    check('icons', 'No icons or emoji', icons === 0 ? 1 : icons <= 3 ? 0.6 : 0.2, icons === 0 ? 'None found' : `${plural(icons, 'icon or symbol')} found`, 'Replace icons and symbols with words: write “Phone” or “Email”, or just the number.', 1),
    check('spacing', 'Words not spaced out', spaced === 0 ? 1 : 0, spaced === 0 ? 'Words read as words' : 'Some text has gaps between letters, like “P R O F I L E”', 'Remove the letter-spacing from headings so they read as one word.', 1),
  ];
  // Only checked when the file showed its layout (a PDF's positions, a Word file's tables). Pasted text has none to judge.
  if (layoutKnown) {
    readableChecks.push(
      check(
        'columns',
        'One column, no layout tables',
        inColumns ? 0.25 : 1,
        inColumns ? (tableLayout ? 'The page is laid out as a table with columns' : 'The text runs down one column, then another') : 'Reads top to bottom in one column',
        'Move everything into a single column. Many ATS read across a row or skip a column, which mixes up your sections.',
        3
      )
    );
  }
  if (layout) {
    readableChecks.push(check('textboxes', 'No text in text boxes', layout.textBoxes ? 0.3 : 1, layout.textBoxes ? 'Some text sits in text boxes' : 'None found', 'Move the text out of text boxes into the page itself. Many ATS skip what is inside them.', 2));
  }
  const readable = makePart('readable', 'Text an ATS can read', readableChecks);

  /* ---- dates ---- */
  const hasEduSection = Boolean(sections.education);
  const workLines = sections.experience ? sections.experience.lines : lines.filter((l) => !(hasEduSection && sections.education.lines.includes(l)));
  const ranges = dateRanges(workLines, now);
  const styles = ranges.reduce((m, r) => m.set(r.startStyle, (m.get(r.startStyle) || 0) + 1), new Map());
  const topStyle = [...styles.entries()].sort((a, b) => b[1] - a[1])[0];
  const consistent = !ranges.length || ranges.length === 1 || topStyle[1] / ranges.length >= 0.8;
  const monthNamed = ranges.length > 0 && ranges.filter((r) => r.startStyle === 'month name').length / ranges.length >= 0.5;
  // Education and other dates must be written the same way as the job dates. Figures, then full or short month names.
  const dated = lines.join('\n');
  const numbered = (dated.match(/\b(?:0?[1-9]|1[0-2])[\s/.-](?:19|20)\d{2}\b/g) || []).length;
  const long = (dated.match(/\b(?:January|February|March|April|June|July|August|September|October|November|December)\s+(?:19|20)\d{2}\b/g) || []).length;
  const short = (dated.match(/\b(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(?:19|20)\d{2}\b/g) || []).length;
  const mixed = (numbered && (long || short)) || (long && short);
  const datePart = makePart('dates', 'Dates', [
    check('present', 'Dates on your jobs', ranges.length ? 1 : 0, ranges.length ? `${plural(ranges.length, 'date range')} found` : 'No date ranges like “Jan 2021 – Present” found', 'Put a start and end date (month and year) on every job.', 3),
    check('consistent', 'One date format', ranges.length ? (consistent && !mixed ? 1 : 0.4) : 0, !ranges.length ? 'Nothing to compare yet' : consistent && !mixed ? 'The same style throughout' : 'A mix of date styles', 'Use one date style everywhere, such as “Jan 2021 – Mar 2023”.', 2),
    check('monthname', 'Month and year', ranges.length ? (monthNamed ? 1 : 0.5) : 0, !ranges.length ? 'Nothing to compare yet' : monthNamed ? 'Month names used' : 'Mostly years or numbers only', 'Write the month as a word and the year as four digits: “Jan 2021”.', 1),
  ]);

  /* ---- results and verbs ---- */
  const achievementSource = [...(sections.experience ? sections.experience.lines : []), ...(sections.projects ? sections.projects.lines : [])];
  const lineList = (hasExp || sections.projects ? achievementSource : lines)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => ({ bullet: BULLET_LEAD.test(l), text: stripMarkup(l.replace(BULLET_LEAD, '')).trim() }))
    .filter((l) => {
      const wc = wordsOf(l.text).length;
      if (wc < 4) return false;
      if (l.bullet) return true;
      return wc >= 8 && !new RegExp(RANGE_SOURCE, 'i').test(l.text) && !l.text.includes(' | ');
    });
  const withFigure = lineList.filter((l) => hasResultFigure(l.text)).length;
  const figureShare = lineList.length ? withFigure / lineList.length : 0;
  const results = makePart('results', 'Measurable results', [
    check('bullets', 'Achievements, not just duties', lineList.length ? clamp01(lineList.length / 6) : 0, lineList.length ? `${plural(lineList.length, 'achievement line')} found` : 'No achievement lines found under your jobs', 'Write two to four lines under each job about what you did and achieved.', 2),
    check('figures', 'Numbers in your achievements', clamp01(figureShare / 0.4), lineList.length ? `${withFigure} of ${lineList.length} contain a figure` : 'Write achievements to start scoring', 'Add a number to at least a third of your achievements: a percentage, an amount, a team size or a time saved.', 4),
  ]);

  const startsWithVerb = (t) => {
    const first = (t.match(/[A-Za-z]+/) || [''])[0].toLowerCase();
    return ACTION_VERBS.has(first);
  };
  const verbed = lineList.filter((l) => startsWithVerb(l.text)).length;
  const verbShare = lineList.length ? verbed / lineList.length : 0;
  const verbs = makePart('verbs', 'Action verbs', [
    check('verbs', 'Lines that start with a verb', clamp01(verbShare / 0.7), lineList.length ? `${verbed} of ${lineList.length} start with a verb like “Managed” or “Built”` : 'Nothing to check yet', 'Start each achievement with a verb: Managed, Built, Reduced, Delivered.', 1),
  ]);

  /* ---- length ---- */
  const longLines = lineList.filter((l) => wordsOf(l.text).length > 40).length;
  const lengthBase = words >= 300 && words <= 900 ? 1 : words >= 200 && words < 300 ? 0.7 : words > 900 && words <= 1200 ? 0.7 : words > 1200 ? 0.4 : 0.3;
  const length = makePart('length', 'Length', [
    check('words', 'A sensible length', lengthBase, `${words} words${words > 900 ? ' (about three pages or more)' : words < 300 ? ' (quite short)' : ''}`, words > 900 ? 'Cut it back to two pages: keep your last ten years and the lines that match the job.' : 'Add more detail to your jobs and skills. A strong resume runs 300 to 900 words.', 3),
    check('long', 'Short, scannable lines', lineList.length ? 1 - clamp01(longLines / Math.max(1, lineList.length) / 0.3) : 1, longLines ? `${plural(longLines, 'line')} run past 40 words` : 'Lines are easy to scan', 'Split any line over 40 words into two achievements.', 1),
  ]);

  /* ---- wording ---- */
  const normText = norm(plain.replace(/['’]s\b/g, ''));
  const firstPerson = (plain.match(/\b(?:I|my|me|myself)\b/g) || []).length;
  const weak = WEAK_PHRASES.filter((p) => ` ${normText} `.includes(` ${norm(p)} `));
  const blanks = [...new Set(plain.match(PLACEHOLDER_RE) || [])];
  const wording = makePart('wording', 'Wording', [
    // Listed only when there is one, so a clean resume is scored as before.
    ...(blanks.length ? [check('blanks', 'No unfilled blanks', 0, `Still in your text: ${blanks.join(', ')}`, `Replace ${blanks.join(', ')} with your real figure, or remove that part of the sentence.`, 3)] : []),
    check('weak', 'No filler phrases', weak.length === 0 ? 1 : 1 - Math.min(0.75, weak.length * 0.25), weak.length ? `Found: ${weak.map((w) => `“${w}”`).join(', ')}` : 'None found', `Replace ${weak.length ? `“${weak[0]}”` : 'filler phrases'} with something you did, with a result.`, 1),
    check('person', 'Not written as “I” and “my”', firstPerson >= 3 ? 0.5 : 1, firstPerson >= 3 ? `${plural(firstPerson, 'first-person word')} found` : 'Written the usual way', 'Drop “I” and “my”. Start lines with the verb instead: “Managed a team of 8”.', 1),
  ]);

  /* ---- the advert ---- */
  const parts = { contact, sections: sectionPart, readable, dates: datePart, results, verbs, length, wording };
  let keywords = null;
  let qualifications = null;
  let title = '';

  if (hasJob) {
    const skillsNorm = skillItems.map(norm).filter(Boolean);
    // The builder already knows the job's keywords (the person confirmed them), so they are used as given.
    const terms = givenTerms.length ? givenTerms.map((k) => ({ term: String(k.term).trim(), must: k.must === true, count: 1 })) : extractJobKeywords(jobText);
    const covered = [];
    const missing = [];
    let have = 0;
    let total = 0;
    terms.forEach((kw) => {
      const weight = kw.must ? 3 : 1;
      total += weight;
      const found = matchTerm(kw.term, normText, { skills: skillsNorm });
      if (found === 'full') {
        have += weight;
        covered.push(kw);
      } else if (found === 'partial') {
        have += weight * 0.5;
        missing.push({ ...kw, partial: true });
      } else missing.push(kw);
    });
    const keywordValue = total ? have / total : 0;
    keywords = { pct: pct(keywordValue), covered, missing, mustMissing: missing.filter((k) => k.must) };

    title = String(jobTitle || '').trim() || guessJobTitle(jobText);
    const wanted = coreTitle(title);
    let titleValue = 0;
    if (wanted) {
      if (` ${normText} `.includes(` ${wanted} `)) titleValue = 1;
      else {
        const w = wanted.split(' ').filter((x) => x.length >= 3);
        const hit = w.filter((x) => normText.split(' ').includes(x)).length;
        titleValue = w.length ? (hit / w.length) * 0.6 : 0;
      }
    }

    parts.keywords = {
      id: 'keywords',
      label: 'Keywords from the job',
      value: keywordValue,
      checks: [
        check('kw', 'Keywords found on your resume', keywordValue, terms.length ? `${covered.length} of ${terms.length} found${missing.some((k) => k.partial) ? ` (${missing.filter((k) => k.partial).length} only as “Microsoft Office”)` : ''}` : 'No clear skills or tools found in the advert', keywords.mustMissing.length ? `Work in the required ones you really have: ${keywords.mustMissing.slice(0, 4).map((k) => k.term).join(', ')}.` : `Add the missing keywords you genuinely have: ${missing.slice(0, 4).map((k) => k.term).join(', ')}.`, 1),
      ],
    };
    parts.title = {
      id: 'title',
      label: 'Job title',
      value: titleValue,
      checks: [
        check('title', 'The job’s title on your resume', titleValue, !wanted ? 'No job title found in the advert' : titleValue >= 1 ? `“${title}” appears on your resume` : `“${title}” is not on your resume`, `Use “${title}” in your headline or summary if it describes you.`, 1),
      ],
    };

    // The years and the level of education the advert asks for, judged against the resume.
    const need = advertRequirements(jobText);
    qualifications = [];
    if (need.years) {
      const years = yearsWorked(ranges);
      const shown = years >= 1 ? `about ${Math.round(years * 2) / 2} years` : years > 0 ? 'under a year' : 'no dates found';
      const ok = years >= need.years - 0.25;
      qualifications.push({
        kind: 'experience',
        required: `${need.years}+ years of experience`,
        have: ranges.length ? `${shown} on your dates` : 'no job dates found',
        status: !ranges.length ? 'unknown' : ok ? 'met' : 'short',
        note: !ranges.length ? 'Add start and end dates to your jobs so the years can be counted.' : ok ? 'Your dates cover it.' : `Your dates add up to ${shown}, which is short of ${need.years}. Apply if the rest fits, and show related experience or projects.`,
      });
    }
    if (need.level) {
      const eduPool = hasEduSection ? sections.education.lines.join('\n') : plain;
      const mine = levelsIn(eduPool);
      const best = mine.length ? mine.reduce((a, b) => (b.rank > a.rank ? b : a)) : null;
      qualifications.push({
        kind: 'education',
        required: need.level.name,
        have: best ? best.name : 'none found',
        status: !best ? 'unknown' : best.rank >= need.level.rank ? 'met' : 'short',
        note: !best ? 'No qualification found under Education. Add yours, with the year you finished.' : best.rank >= need.level.rank ? 'Your education meets it.' : `The advert asks for ${need.level.name} and your highest is ${best.name}. If you are studying towards it, add that with the expected year.`,
      });
    }
  }

  /* ---- put it together ---- */
  const weights = hasJob ? WEIGHTS_JOB : WEIGHTS_RESUME;
  const ordered = Object.keys(weights).map((id) => ({ ...parts[id], weight: weights[id] }));
  let score = Math.round(ordered.reduce((s, p) => s + p.weight * clamp01(p.value), 0));
  // A layout the ATS may scramble keeps the score out of "Excellent", whatever else is right.
  const COLUMN_CAP = 84;
  let capped = inColumns && score > COLUMN_CAP ? 'columns' : '';
  if (capped) score = COLUMN_CAP;
  // A resume with "[X]" still in it is not ready to send.
  const BLANK_CAP = 69;
  if (blanks.length && score > BLANK_CAP) {
    score = BLANK_CAP;
    capped = 'blanks';
  }

  let fixFirst = ordered
    .map((p) => ({ p, gain: p.weight * (1 - clamp01(p.value)) }))
    .filter(({ p, gain }) => p.value < 0.85 && gain >= 0.8)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, 5)
    .map(({ p, gain }) => {
      const worst = [...p.checks].filter((c) => c.ok < 1).sort((a, b) => (b.pts || 1) * (1 - b.ok) - (a.pts || 1) * (1 - a.ok))[0];
      return { id: p.id, label: p.label, gain: Math.round(gain), text: worst ? worst.fix : '' };
    });
  if (blanks.length) {
    const c = wording.checks[0];
    const gain = Math.max(1, Math.round((weights.wording * c.pts) / wording.checks.reduce((n, x) => n + x.pts, 0)));
    fixFirst = [{ id: 'blanks', label: c.label, gain, text: c.fix }, ...fixFirst.filter((f) => f.id !== 'wording')].slice(0, 5);
  }
  // Errors a reviewer would mark: each takes its points off the total.
  const facts = records || (hasExp || hasEdu ? recordsFrom(switches > 0 || !blocks ? standardText(header, sections) : blocks, lines, `${head}\n${headerText}`) : null);
  const errors = facts ? findErrors({ ...facts, speller }) : [];
  if (errors.length) {
    const lost = Math.min(15, errors.reduce((n, e) => n + e.points, 0));
    score = Math.max(0, score - lost);
    ordered.push({ id: 'errors', label: 'Errors to fix', weight: 0, penalty: lost, value: 1 - lost / 15, checks: errors.map((e) => check(e.id, e.label, 0, e.detail, e.fix, e.points)) });
    fixFirst = [...fixFirst, ...errors.map((e) => ({ id: `errors.${e.id}`, label: e.label, gain: e.points, text: e.fix }))].slice(0, 10);
    // Biggest first, after any unfilled blank.
    fixFirst.sort((x, y) => (y.id === 'blanks') - (x.id === 'blanks') || y.gain - x.gain);
  }
  const strengths = ordered.filter((p) => p.value >= 0.85).map((p) => p.label);

  return {
    readable: true,
    score,
    label: scoreLabel(score),
    mode: hasJob ? 'job' : 'resume',
    capped,
    parts: ordered,
    fixFirst,
    strengths,
    keywords,
    qualifications,
    title,
    stats: {
      words,
      bullets: lineList.length,
      bulletsWithFigures: withFigure,
      skills: skillItems.length,
      years: Math.round(yearsWorked(ranges) * 10) / 10,
      sections: Object.keys(sections),
    },
  };
}
