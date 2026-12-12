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
import { stripMarkup, hasJobTarget } from '../components/Resume/Sections/atsScore.js';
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

export function resumeToCheckerText(data, { hiddenSections = [] } = {}) {
  const d = data || {};
  const p = d.personal || {};
  const hidden = new Set(hiddenSections);
  const out = [];

  const name = [str(p.firstName), str(p.lastName)].filter(Boolean).join(' ');
  if (name) out.push(name);
  const place = [str(p.city), str(p.province)].filter(Boolean).join(', ');
  const sites = (Array.isArray(p.websites) ? p.websites : []).map((w) => str(typeof w === 'string' ? w : w && (w.url || w.href || w.value))).filter(Boolean);
  const contact = [place, str(p.email), str(p.phone), ...sites].filter(Boolean).join(' | ');
  if (contact) out.push(contact);
  if (str(p.profession)) out.push(str(p.profession));

  const summary = textOf(d.summary);
  if (summary && !hidden.has('summary')) out.push('', 'PROFESSIONAL SUMMARY', summary);

  const jobs = (Array.isArray(d.experiences) ? d.experiences : []).filter((j) => j && (str(j.title) || str(j.employer)));
  if (jobs.length) {
    out.push('', 'WORK EXPERIENCE');
    jobs.forEach((j) => {
      out.push([str(j.title), str(j.employer), j.remote ? 'Remote' : str(j.location)].filter(Boolean).join(' | '));
      const dates = range(when(j.startMonth, j.startYear), when(j.endMonth, j.endYear), j.current);
      if (dates) out.push(dates);
      out.push(...bulletLines(j.achievements));
    });
  }

  const schools = (Array.isArray(d.education) ? d.education : []).filter((e) => e && (str(e.institution) || str(e.degree)));
  if (schools.length) {
    out.push('', 'EDUCATION');
    schools.forEach((e) => {
      out.push([str(e.degree), str(e.field)].filter(Boolean).join(', '));
      out.push([str(e.institution), str(e.location)].filter(Boolean).join(', '));
      const done = when(e.gradMonth, e.gradYear);
      if (done) out.push(done);
      out.push(...bulletLines(e.achievements));
    });
  }

  const skills = (Array.isArray(d.skills) ? d.skills : []).map((s) => str(s && (typeof s === 'string' ? s : s.text))).filter(Boolean);
  if (skills.length && !hidden.has('skills')) out.push('', 'SKILLS', skills.join(', '));

  const certs = d.certificates && d.certificates.enabled ? d.certificates.items || [] : [];
  const certLines = certs.map((c) => [str(c.name), str(c.issuer), str(c.date)].filter(Boolean).join(', ')).filter(Boolean);
  if (certLines.length && !hidden.has('certificates')) out.push('', 'CERTIFICATIONS', ...certLines);

  const projects = d.projects && d.projects.enabled ? d.projects.items || [] : [];
  const projectLines = projects.flatMap((x) => [str(x.name || x.title), ...bulletLines(x.description)]).filter(Boolean);
  if (projectLines.length && !hidden.has('projects')) out.push('', 'PROJECTS', ...projectLines);

  const langs = d.languages && d.languages.enabled ? d.languages.items || [] : [];
  const langLines = langs.map((l) => [str(l.name), str(l.level)].filter(Boolean).join(' - ')).filter(Boolean);
  if (langLines.length && !hidden.has('languages')) out.push('', 'LANGUAGES', langLines.join(', '));

  return out.join('\n');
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

export function analyzeBuilder({ data, template, hiddenSections = [], now = new Date() } = {}) {
  const text = resumeToCheckerText(data, { hiddenSections });
  const target = data && data.jobTarget;
  const jobText = jobTextFromTarget(target);
  const targeted = hasJobTarget(target);

  // Sort the advert's keywords. Only skills and ways of working are scored; the rest become advice (see keywordKind).
  const all = targeted ? target.keywords.map((k) => ({ ...k, kind: keywordKind(k.term) })) : [];
  const scored = all.filter((k) => SCORED_KINDS.has(k.kind));
  const title = pickTitle(target && target.title, text);

  const result = analyzeResume({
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
