/*
  Live ATS score for the builder.

  The free checker page (utils/atsChecker.js) scores a finished resume out of 100. This file lets the builder do the same
  while the person is still typing: it turns the builder's data into the plain text an ATS would read, runs the same
  analyzeResume on it, and works out what changed since the last run so a screen can show a feed ("Dates: +3").

    resumeToCheckerText(data, { hiddenSections })  -> the resume as plain text, with the standard headings
    columnLayoutFor(templateId)                    -> a layout hint for analyzeResume, or null for a one-column template
    jobTextFromTarget(jobTarget)                   -> advert-like text built from the saved job target, or ''
    analyzeBuilder({ data, template, hiddenSections, now })
                                                   -> analyzeResume's result, plus { checks } (a flat id -> ok map)
    diffAnalysis(prev, next)                       -> [{ id, kind, label, delta, text }] newest feed items, biggest first

  Nothing leaves the device. The same text goes through the same rules as the checker page, so the two never disagree.
*/

import { analyzeResume } from './atsChecker.js';
import { needsPostalCode } from './resumeErrors.js';
import { stripMarkup, hasJobTarget, norm, matchTerm, hasResultFigure } from '../components/Resume/Sections/atsScore.js';
import { formatDate } from '../components/Resume/Sections/dateFormat.js';

// Templates drawn as two columns. The checker caps the score at 84 for these, as it does for a two-column PDF.
const COLUMN_TEMPLATES = new Set([
  'parchment', 'gold-executive', 'horizon', 'visionary', 'apex-executive', 'atlas-sidebar', 'atlas-banner', 'pinnacle',
  'slate-rail', 'banner-rail', 'velvet', 'professional-dark', 'nova-standard', 'prestige-ivory', 'prestige-ivory-alt',
  'corporate-legacy', 'bordeaux-elite', 'sa-sidebar', 'plain-sidebar',
]);

export const columnLayoutFor = (templateId) =>
  COLUMN_TEMPLATES.has(String(templateId || '')) ? { tableColumns: 2, tableShare: 1, textBoxes: 0 } : null;

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

// "05" + "2021" -> "May 2021"; a lone year stays a year; anything unrecognised is kept as typed.
const when = (month, year) => {
  const m = str(month);
  const y = str(year);
  if (!m && !y) return '';
  if (m && y) return formatDate(`${m} ${y}`) || `${m} ${y}`;
  return y || m;
};

const range = (a, b, current) => {
  const start = a;
  const end = current ? 'Present' : b;
  if (start && end) return `${start} – ${end}`;
  return start || end || '';
};

// The builder keeps achievements as lines with "- " bullets. A line without one is still a bullet on the page.
const bulletLines = (text) =>
  stripMarkup(String(text || ''))
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `- ${l.replace(/^[-•]\s*/, '')}`);

const textOf = (v) => (typeof v === 'string' ? stripMarkup(v).trim() : '');

/*
  The resume as ordered blocks: a header (name and contact, no heading) and then one block per section, each with the
  standard heading an ATS looks for. resumeToCheckerText joins them; the panel's "how an ATS reads your resume" shows them.
    -> [{ key, heading, lines }]
*/
export function resumeToBlocks(data, { hiddenSections = [] } = {}) {
  const d = data || {};
  const p = d.personal || {};
  const hidden = new Set(hiddenSections);
  const blocks = [];
  const add = (key, heading, lines) => {
    const clean = lines.filter((l) => typeof l === 'string' && l.trim());
    if (clean.length) blocks.push({ key, heading, lines: clean });
  };

  const name = [str(p.firstName), str(p.lastName)].filter(Boolean).join(' ');
  const place = [str(p.city), str(p.province), str(p.postalCode)].filter(Boolean).join(', ');
  const sites = (Array.isArray(p.websites) ? p.websites : []).map((w) => str(typeof w === 'string' ? w : w && (w.url || w.href || w.value))).filter(Boolean);
  const contact = [place, str(p.email), str(p.phone), ...sites].filter(Boolean).join(' | ');
  add('header', '', [name, contact, str(p.profession)]);

  const summary = textOf(d.summary);
  if (summary && !hidden.has('summary')) add('summary', 'PROFESSIONAL SUMMARY', [summary]);

  const jobs = (Array.isArray(d.experiences) ? d.experiences : []).filter((j) => j && (str(j.title) || str(j.employer)));
  add('experience', 'WORK EXPERIENCE', jobs.flatMap((j) => [
    [str(j.title), str(j.employer), j.remote ? 'Remote' : str(j.location)].filter(Boolean).join(' | '),
    range(when(j.startMonth, j.startYear), when(j.endMonth, j.endYear), j.current),
    ...bulletLines(j.achievements),
  ]));

  const schools = (Array.isArray(d.education) ? d.education : []).filter((e) => e && (str(e.institution) || str(e.degree)));
  add('education', 'EDUCATION', schools.flatMap((e) => [
    [str(e.degree), str(e.field)].filter(Boolean).join(', '),
    [str(e.institution), str(e.location)].filter(Boolean).join(', '),
    when(e.gradMonth, e.gradYear),
    ...bulletLines(e.achievements),
  ]));

  const skills = (Array.isArray(d.skills) ? d.skills : []).map((s) => str(s && (typeof s === 'string' ? s : s.text))).filter(Boolean);
  if (skills.length && !hidden.has('skills')) add('skills', 'SKILLS', [skills.join(', ')]);

  const certs = d.certificates && d.certificates.enabled ? d.certificates.items || [] : [];
  if (!hidden.has('certificates')) add('certificates', 'CERTIFICATIONS', certs.map((c) => [str(c.name), str(c.issuer), str(c.date)].filter(Boolean).join(', ')));

  const projects = d.projects && d.projects.enabled ? d.projects.items || [] : [];
  if (!hidden.has('projects')) add('projects', 'PROJECTS', projects.flatMap((x) => [str(x.name || x.title), ...bulletLines(x.description)]));

  const langs = d.languages && d.languages.enabled ? d.languages.items || [] : [];
  const langLines = langs.map((l) => [str(l.name), str(l.level)].filter(Boolean).join(' - ')).filter(Boolean);
  if (langLines.length && !hidden.has('languages')) add('languages', 'LANGUAGES', [langLines.join(', ')]);

  return blocks;
}

export function resumeToCheckerText(data, opts = {}) {
  const skip = new Set(opts.skipSections || []);
  return resumeToBlocks(data, opts)
    .filter((b) => !skip.has(b.key))
    .map((b) => [b.heading, ...b.lines].filter(Boolean).join('\n'))
    .join('\n\n');
}

// The builder keeps the job as keywords, requirements and duties, not the advert itself. Rebuild something the checker can read.
export function jobTextFromTarget(target) {
  if (!hasJobTarget(target)) return '';
  const keywords = (target.keywords || []).map((k) => k.term).filter(Boolean);
  const must = (target.keywords || []).filter((k) => k.must).map((k) => k.term);
  const text = [
    target.title ? `Job title: ${target.title}` : '',
    ...(target.requirements || []),
    ...(target.duties || []),
    must.length ? `Requirements: ${must.join(', ')}` : '',
    keywords.length ? `Skills and tools: ${keywords.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return text.length >= 40 ? text : '';
}


/*
  Not every phrase in a job advert is a skill. "Updated CV" and "GitHub profile" are things to do, "IT qualifications" is
  something you either hold or do not, and "healthcare applications" is a field you either worked in or did not. Scoring
  them as keywords tells the person to add words that may not be true, so they are sorted out first:

    technical       tools, languages and methods              scored
    soft            analytical, problem-solving ...          scored
    qualification   degrees, certificates, bootcamps          not scored: checked against Education and Certificates
    domain          an industry or field                      not scored: only if the person really worked in it
    profile         a GitHub or portfolio link                not scored: a contact-details tip
    document        "updated CV"                              not scored: not a skill at all
*/
const DOCUMENT = /\b(?:updated?|current|latest|tailored|attached|your)\s+(?:cv|resume|r[eé]sum[eé])\b|^(?:cv|resume|r[eé]sum[eé])$/i;
const PROFILE = /\b(?:github|gitlab|linkedin|bitbucket|behance|dribbble|stack\s?overflow|portfolio|personal\s+website)\b.*\b(?:profile|account|link|page|url|site)\b|^portfolio$/i;
const QUALIFICATION = /\b(?:qualifications?|certificates?|certifications?|certified|degree|diploma|bootcamp|matric|nqf|national\s+certificate|honours?|bsc|bcom|training)\b/i;
const DOMAIN = /\b(?:healthcare|health\s?care|medical|fintech|banking|insurance|retail|e-?commerce|logistics|mining|telecoms?|education|government|legal|real\s+estate)\b.*\b(?:applications?|solutions?|industry|sector|systems?|software|domain|products?)\b/i;
const SOFT = /^(?:analytical|analytic|problem[\s-]?solving|communication|teamwork|team\s?player|collaboration|leadership|time\s+management|attention\s+to\s+detail|critical\s+thinking|adaptab\w+|creativ\w+|initiative|self[\s-]?motivated)$/i;

export const keywordKind = (term) => {
  const t = String(term || '').trim();
  if (DOCUMENT.test(t)) return 'document';
  if (PROFILE.test(t)) return 'profile';
  if (QUALIFICATION.test(t)) return 'qualification';
  if (DOMAIN.test(t)) return 'domain';
  if (SOFT.test(t)) return 'soft';
  return 'technical';
};

const SCORED_KINDS = new Set(['technical', 'soft']);

// "Junior Software Developer / Full-Stack Developer Intern" is two titles. Match the one the resume already has.
const LEVEL = /\b(?:junior|senior|jr|sr|intern(?:ship)?|graduate|trainee|entry[\s-]level|lead|principal)\b/gi;
const compact = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const titleAlternatives = (title) =>
  String(title || '')
    .split(/\s*(?:\/|\||\bor\b|,)\s*/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

const pickTitle = (title, text) => {
  const alts = titleAlternatives(title);
  if (alts.length < 2) return { chosen: title || '', alts, matched: false };
  const hay = compact(text);
  const hit = alts.find((a) => {
    const core = compact(a.replace(LEVEL, ' '));
    return core.length >= 6 && hay.includes(core);
  });
  return { chosen: hit || alts[0], alts, matched: Boolean(hit) };
};

// Wording the panel shows instead of the checker page's, where the checker's is too blunt for someone who is paying for advice.
const FIX_FIGURES = 'Add a real figure wherever you have one: a percentage, an amount, a team size or the time saved. Use only numbers you can back up. Where you have none, say how big or how often (“weekly reports for 12 branches”) or leave the number out.';
const FIX_COLUMNS = 'Two columns can scramble the reading order in some applicant tracking systems, mainly older ones and some online application forms. It is not a rule for every employer. For an online form or a large company’s portal, use a one-column template; for a person reading it directly, columns are fine.';

const flatChecks = (result) => {
  const map = {};
  (result.parts || []).forEach((part) => (part.checks || []).forEach((c) => { const total = (part.checks || []).reduce((n, x) => n + (x.pts || 1), 0) || 1;
    map[`${part.id}.${c.id}`] = { ok: c.ok, label: c.label, detail: c.detail, fix: c.fix, part: part.label, share: (part.weight * (c.pts || 1)) / total }; }));
  return map;
};


// ---- C. practical help with achievement lines, from the person's own lines -------------------------------------------------
const WEAK_OPENER = /^(?:responsible\s+for|duties\s+(?:included?|were)|tasked\s+with|in\s+charge\s+of|involved\s+in|worked\s+(?:on|with)|helped(?:\s+with)?|assisted\s+(?:with|in)|handled)\b/i;

export const BEFORE_AFTER = {
  before: 'Responsible for managing production.',
  after: 'Managed daily production activities and coordinated three assistant managers to keep output on schedule.',
  why: 'It starts with what you did, says who or what it covered and how big it was, and shows impact without inventing a financial result.',
};

export function achievementHelp(data) {
  const lines = [];
  (Array.isArray(data && data.experiences) ? data.experiences : []).forEach((j) => bulletLines(j && j.achievements).forEach((l) => lines.push(l.replace(/^-\s*/, ''))));
  const weak = lines.filter((l) => WEAK_OPENER.test(l)).slice(0, 3).map((line) => ({ line, ask: 'Start with the verb for what you did (Managed, Built, Handled…), then say who or what it covered and how many or how often.' }));
  const plain = lines.filter((l) => !WEAK_OPENER.test(l) && !hasResultFigure(l) && l.split(/\s+/).length >= 4).slice(0, Math.max(0, 3 - weak.length)).map((line) => ({ line, ask: 'Is there a real number here: how many people, items, customers or how often? Add it only if you know it.' }));
  return { example: BEFORE_AFTER, lines: [...weak, ...plain], total: lines.length };
}

// ---- D. found / needs verification / not demonstrated -----------------------------------------------------------------------
/*
  Found                 the skill is shown in the work: it appears in a job, a project, the summary or a qualification.
  Needs verification   it is only listed under Skills, or only partly matched (like "Microsoft Office" for Excel): mentioned, not shown.
  Not demonstrated     nothing on the resume mentions it. That is not the same as the person not having the skill.
*/
export function keywordStatuses(keywords, data, hiddenSections) {
  const evidence = norm(resumeToCheckerText(data, { hiddenSections, skipSections: ['skills', 'header'] }).replace(/['’]s\b/g, ''));
  const everything = norm(resumeToCheckerText(data, { hiddenSections }).replace(/['’]s\b/g, ''));
  const skills = (Array.isArray(data && data.skills) ? data.skills : []).map((s) => norm(str(s && (typeof s === 'string' ? s : s.text)))).filter(Boolean);
  return keywords.map((k) => {
    const shown = matchTerm(k.term, evidence, { skills: [] });
    const anywhere = shown === 'full' ? 'full' : matchTerm(k.term, everything, { skills });
    const status = shown === 'full' ? 'found' : anywhere === 'full' || anywhere === 'partial' || shown === 'partial' ? 'verify' : 'absent';
    return { term: k.term, must: Boolean(k.must), kind: k.kind, status, why: status === 'verify' ? (anywhere === 'partial' || shown === 'partial' ? 'Only a related term appears, not this one.' : 'It is in your Skills list, but no job or project shows it in use.') : '' };
  });
}

// ---- E. what an ATS reads, in the order it reads it -------------------------------------------------------------------------
export function readingOrder(data, hiddenSections) {
  const wordsIn = (lines) => (lines.join(' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’+#./-]*/gu) || []).length;
  return resumeToBlocks(data, { hiddenSections }).map((b) => ({
    key: b.key,
    heading: b.heading || 'Header',
    words: wordsIn(b.lines),
    lines: b.lines.length,
    preview: b.lines.slice(0, 3).map((l) => (l.length > 110 ? `${l.slice(0, 107)}…` : l)),
  }));
}

// The same facts the checker reads out of a file, taken straight from the builder's fields.
function builderRecords(data, hiddenSections) {
  const d = data || {};
  const hidden = new Set(hiddenSections);
  const at = (month, year) => (Number(year) ? Number(year) * 12 + (Number(month) || 1) : null);
  const jobs = (Array.isArray(d.experiences) ? d.experiences : []).filter((j) => j && (str(j.title) || str(j.employer)));
  const schools = (Array.isArray(d.education) ? d.education : []).filter((e) => e && (str(e.institution) || str(e.degree)));
  return {
    postalCode: needsPostalCode([d.personal?.city, d.personal?.province, d.personal?.country].join(' ')) ? Boolean(str(d.personal?.postalCode)) : null,
    summary: hidden.has('summary') ? '' : textOf(d.summary),
    bullets: [...jobs, ...schools].map((e) => textOf(e.achievements)),
    jobs: jobs.map((j) => ({ name: str(j.employer) || str(j.title), placed: Boolean(str(j.location) || j.remote), when: at(j.startMonth, j.startYear) })),
    schools: schools.map((e) => ({ name: str(e.institution) || str(e.degree), placed: Boolean(str(e.location)), when: at(e.gradMonth, e.gradYear) })),
    prose: [hidden.has('summary') ? '' : textOf(d.summary), ...jobs.map((j) => textOf(j.achievements)), ...schools.map((e) => textOf(e.achievements)),
      hidden.has('skills') ? '' : (Array.isArray(d.skills) ? d.skills : []).map((s) => str(s && (typeof s === 'string' ? s : s.text))).join(', ')],
  };
}

export function analyzeBuilder({ data, template, hiddenSections = [], speller = null, now = new Date() } = {}) {
  const text = resumeToCheckerText(data, { hiddenSections });
  const target = data && data.jobTarget;
  const jobText = jobTextFromTarget(target);
  const targeted = hasJobTarget(target);

  // Sort the advert's keywords. Only skills and ways of working are scored; the rest become advice (see keywordKind).
  const all = targeted ? target.keywords.map((k) => ({ ...k, kind: keywordKind(k.term) })) : [];
  const scored = all.filter((k) => SCORED_KINDS.has(k.kind));
  const title = pickTitle(target && target.title, text);

  const result = analyzeResume({
    records: builderRecords(data, hiddenSections),
    speller,
    text,
    jobText,
    jobTitle: title.chosen,
    jobKeywords: targeted ? scored : null,
    layout: columnLayoutFor(template),
    now,
  });
  if (!result.readable) return { ...result, checks: {}, text };

  // Wording for the panel (the checker page keeps its own).
  const reword = new Map();
  result.parts.forEach((part) =>
    part.checks.forEach((c) => {
      let fix = null;
      if (part.id === 'results' && c.id === 'figures') fix = FIX_FIGURES;
      else if (part.id === 'readable' && c.id === 'columns') fix = FIX_COLUMNS;
      else if (part.id === 'keywords' && c.id === 'kw' && result.keywords) {
        const ask = result.keywords.missing.filter((k) => k.must).concat(result.keywords.missing.filter((k) => !k.must)).slice(0, 4).map((k) => k.term);
        if (ask.length) fix = `Add the ones you genuinely have, in your Skills list or in a line about the work: ${ask.join(', ')}. Skip any you have not used; a keyword you cannot talk about in an interview costs more than it earns.`;
      } else if (part.id === 'title' && c.id === 'title' && title.alts.length > 1 && !title.matched) {
        fix = `The job is advertised as ${title.alts.map((t) => `“${t}”`).join(' or ')}. If one of these describes you, use it in your headline or summary. If you are not an intern or a junior, do not claim it; a close title you really hold is better.`;
      }
      if (fix) { reword.set(c.fix, fix); c.fix = fix; }
    })
  );
  result.fixFirst.forEach((f) => { if (reword.has(f.text)) f.text = reword.get(f.text); });
  if (title.alts.length > 1 && title.matched) {
    const t = result.parts.find((p) => p.id === 'title');
    if (t) t.checks.forEach((c) => { c.detail = `You use “${title.chosen}”, one of the titles the job accepts`; });
  }

  // The keywords that were kept out of the score, each with what to do about it.
  const hasLink = (re) => {
    const sites = (data && data.personal && Array.isArray(data.personal.websites) ? data.personal.websites : []).map((w) => (typeof w === 'string' ? w : w && (w.url || w.href || w.value) || '')).join(' ');
    return re.test(`${sites} ${text.split('\n').slice(0, 4).join(' ')}`);
  };
  const advice = (k) => {
    if (k.kind === 'document') return { ...k, note: 'Not a skill. Just make sure your CV is up to date before you send it.' };
    if (k.kind === 'profile') {
      const re = /github/i.test(k.term) ? /github/i : /linkedin/i.test(k.term) ? /linkedin/i : /gitlab/i.test(k.term) ? /gitlab/i : /behance/i.test(k.term) ? /behance/i : /portfolio|website|https?:\/\/|www\./i;
      return { ...k, note: hasLink(re) ? 'Already in your contact details.' : 'Not a skill: a link. If it shows real work, add it to your contact details.' };
    }
    if (k.kind === 'qualification') return { ...k, note: 'Checked against what you actually hold, not by wording. List only qualifications you have or are working towards, with the year.' };
    return { ...k, note: 'A field, not a skill. Mention it only if you have really worked in it (a project, an internship). Do not add it to match the advert.' };
  };
  const notScored = all.filter((k) => !SCORED_KINDS.has(k.kind)).map(advice);
  const missing = result.keywords ? result.keywords.missing.map((k) => ({ ...k, kind: keywordKind(k.term) })) : [];
  const covered = result.keywords ? result.keywords.covered.map((k) => ({ ...k, kind: keywordKind(k.term) })) : [];

  return {
    ...result,
    checks: flatChecks(result),
    text,
    title: (target && target.title) || result.title,
    help: achievementHelp(data),
    reading: readingOrder(data, hiddenSections),
    columns: Boolean(columnLayoutFor(template)),
    keywordStatus: targeted ? keywordStatuses(scored, data, hiddenSections) : null,
    keywordGroups: targeted ? { technical: missing.filter((k) => k.kind === 'technical'), soft: missing.filter((k) => k.kind === 'soft'), covered, notScored } : null,
  };
}

/*
  What changed between two runs, as feed items. A check that went from not-ok to ok is "fixed", the other way is "slipped",
  and a score that moved gets one summary line first. Points are the check's share of its area's weight, so they add up to
  roughly what the score moved.
*/
export function diffAnalysis(prev, next) {
  if (!prev || !next || !prev.readable || !next.readable) return [];
  const items = [];
  Object.entries(next.checks).forEach(([id, now]) => {
    const was = prev.checks[id];
    if (!was) return;
    const delta = now.ok - was.ok;
    if (Math.abs(delta) < 0.25) return;
    const points = Math.round(Math.abs(delta) * now.share * 10) / 10;
    items.push({
      id,
      kind: delta > 0 ? 'fixed' : 'slipped',
      label: now.label,
      delta: delta > 0 ? points : -points,
      text: delta > 0 ? (now.ok >= 1 ? now.detail : `Better: ${now.detail}`) : now.fix,
    });
  });
  items.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  return items.slice(0, 4);
}
