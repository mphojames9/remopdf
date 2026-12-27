/*
  CV verdict: reads a CV the way a careful recruiter or a good friend would, and says where it stands.

    reviewCv(resumeData, options?) -> {
      ready,        false when too little is written to judge (then `missing` says what to add and `score` is null)
      score,        1 to 10, or null
      headline,     "Verdict: a strong CV for Manufacturing manager roles, roughly 8/10."
      note,         what the review can and cannot judge (the content, not the layout)
      works:    [string],     what already works, so the person knows what to leave alone
      fixes:    [finding],    "What to fix, in order of impact" (high impact first)
      cleanups: [finding],    "Small clean-ups"
      missing:  [string],
      country,      { code, label, source: 'chosen' | 'job' | 'cv' | 'none', assumed }: the country the advice was judged for, and why
    }

    finding = {
      id, impact: 'high' | 'medium' | 'low',
      title, body,        what is wrong, with the CV's own names and dates
      fix,                what to do about it
      where, step,        the builder step to do it in ("Work history step", 1)
      examples?: [{ line, ask }]   the person's own lines that show the problem, each with a question
    }

    options = { now?: Date, ignore?: string[], country?: string, ats?: object }
      ignore    findings whose id is in this list are left out and do not cost points (the ATS finding below cannot be ignored)
      ats       the ATS match result for the job the person is targeting (scoreMatch / scoreResume: { score, keywords, parts }), when there is one.
                The verdict and the ATS score are two views of the same CV, so they have to agree: a CV cannot be "an excellent
                10/10 for Sales manager roles" while its match for that very job is 45/100. With `ats`:
                  - the verdict score is held under a ceiling set by the ATS band (85+ no ceiling, 70-84 at most 8, 45-69 at most 6, under 45 at most 5),
                    so it rises as the ATS score rises;
                  - below 85 a finding with id "ats" (action "ats") tells the person to open the ATS score and says what is still to win;
                  - `advice` is one sentence saying the same, for the collapsed bar;
                  - `contentScore` is the score before the ceiling, `ats` says what was used.
                Without it (no job target, not Premium) nothing changes.
      country   a code from COUNTRY_CHOICES ("ZA", "GB", ... or "OTHER"): the country of the job, when the person says so. Without it
                the country is read from the job they saved (its address and advert), and failing that guessed from where they live.

  It sits next to resumeDoctor.js (data that is broken: a note imported as a job, a mistyped email) and resumeReview.js (the CV
  against one advert). This one needs no advert: it judges the CV on its own, and it works while the person is still writing,
  because it is plain counting on the device. It costs nothing, works offline, is never out of date, and sends nothing anywhere.

  Honesty is part of the design, because this text tells a real person what to put on a real CV:
    - everything it says about the CV (a gap, a missing date, a line with no figure, a section said twice) is worked out from
      the CV itself, with the CV's own names and dates;
    - it never writes an achievement, never suggests a figure, and never says a skill, a tool or a qualification is missing
      without saying "if you have it" (or "only if you have used it");
    - a question about a line (examples) is a question: the answer is the person's to give;
    - where something is a matter of taste (age on a CV, voice in a summary) it says so.
*/

import { PLACEHOLDER_RE } from '../../../utils/placeholders.js';
import { norm, stripMarkup, hasResultFigure, needsFigure, scoreLabel, labelFor } from './atsScore.js';
import { normLine, sameThing } from './similarLines.js';

const asList = (v) => (Array.isArray(v) ? v : []);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v.trim() : '');
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
const clip = (s, max = 80) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const quote = (s) => `“${s}”`;
const inSentence = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s); // "Front-end developer" -> "front-end developer", "UX designer" stays
const join = (items) => {
  const list = items.filter(Boolean);
  return list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
};

// What the editor stores (**bold**, "- " bullets, sometimes tags) as plain lines.
const plain = (v) =>
  stripMarkup(String(v || '').replace(/<br\s*\/?>|<\/(?:p|li|div)>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
// The same rule the score uses for "a line that says something": at least 12 characters.
const linesOf = (v) =>
  plain(v)
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 12);

/* ------------------------------ steps ------------------------------ */

const STEP = { heading: 0, work: 1, education: 2, skills: 3, summary: 4, finalize: 5 };
const WHERE = ['Heading step', 'Work history step', 'Education step', 'Skills step', 'Summary step', 'Finalize step'];

/* ------------------------------ dates ------------------------------ */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return 0;
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 12 ? n : 0;
  }
  return MONTHS.map((m) => m.toLowerCase()).indexOf(s.slice(0, 3).toLowerCase()) + 1;
};
const yearOf = (v) => {
  const m = /\b(?:19|20)\d{2}\b/.exec(String(v ?? ''));
  return m ? Number(m[0]) : 0;
};
const label = (index) => `${MONTHS[((index % 12) + 12) % 12]} ${Math.floor(index / 12)}`;
const lengthOf = (months) => {
  if (months < 24) return `${plural(months, 'month')}`;
  const years = Math.round((months / 12) * 2) / 2;
  return `${years} years`;
};

// A job as month indexes. start: null with no start year. end: null when it has ended with no end year.
const spanOf = (job, nowIndex) => {
  const sy = yearOf(job.startYear);
  const start = sy ? sy * 12 + (monthOf(job.startMonth) || 1) - 1 : null;
  if (job.current) return { start, end: nowIndex };
  const ey = yearOf(job.endYear);
  return { start, end: ey ? ey * 12 + (monthOf(job.endMonth) || 12) - 1 : null };
};

/* ------------------------------ what a CV is made of ------------------------------ */

const jobName = (job) => {
  const title = text(job.title);
  const employer = text(job.employer);
  return employer || title || 'an untitled job';
};

// What to ask about a line that states no figure. A question only: the answer is the person's to give.
const ASKS = [
  [/\b(manag|led|lead|supervis|oversaw|coordinat|train|mentor)/i, 'How many people did this cover?'],
  [/\b(sales|sold|selling|revenue|target|quota|commission)/i, 'What were the sales figures or targets?'],
  [/\b(customer|client|patient|student|guest|caller)/i, 'How many a day, a week or a month?'],
  [/\b(budget|cost|saving|expens|invoice|payment|financ)/i, 'What size was the budget or the amount?'],
  [/\b(improv|reduc|increas|streamlin|speed|faster|efficien|audit|defect|quality)/i, 'By how much, or how much time did it save?'],
  [/\b(project|deliver|install|build|construct|produc|manufactur|fabricat)/i, 'How many, how big, or how long did it take?'],
];
const GENERIC_ASK = 'How many, how often, how much or how fast?';
// The first question that fits the line and has not been asked of another line yet, so three lines do not get the same question.
const askFor = (line, used = new Set()) => {
  const own = line.replace(/[“"][^”"]*[”"]/g, ' '); // quoted words are an example, not what the person did
  const fits = ASKS.filter(([pattern]) => pattern.test(own)).map(([, ask]) => ask);
  const ask = fits.find((a) => !used.has(a)) || (used.has(GENERIC_ASK) ? fits[0] || GENERIC_ASK : GENERIC_ASK);
  used.add(ask);
  return ask;
};

const WEAK_OPENER = /^(?:was |were )?(?:responsible for|duties (?:included|include)|helped (?:with|to)|worked on|involved in|tasked with|assisted (?:with|in)|in charge of)\b/i;
const SENIOR_TITLE = /\b(senior|head|chief|director|manager|lead|supervisor|principal|foreman)\b/i;
const PROMOTION_WORDS = /\b(promot|progress|rose|advanc|assistant|previous role|started as|began as|moved up)/i;

const jobsOf = (data, nowIndex) =>
  asList(data.experiences)
    .filter((j) => isObj(j) && (text(j.title) || text(j.employer)))
    .map((j) => {
      const span = spanOf(j, nowIndex);
      const lines = linesOf(j.achievements);
      return {
        kind: 'job',
        name: jobName(j),
        title: text(j.title),
        employer: text(j.employer),
        start: span.start,
        end: span.end,
        // false when only the year was typed: the month is then an assumption and is never shown.
        startExact: Boolean(monthOf(j.startMonth)),
        endExact: Boolean(j.current) || Boolean(monthOf(j.endMonth)),
        months: span.start !== null && span.end !== null && span.end >= span.start ? span.end - span.start + 1 : 0,
        current: Boolean(j.current),
        lines,
        text: `${text(j.title)} ${text(j.employer)} ${lines.join(' ')}`,
      };
    });

const projectsOf = (data) => {
  const projects = isObj(data.projects) ? data.projects : {};
  if (!projects.enabled) return [];
  return asList(projects.items)
    .filter((p) => isObj(p) && (text(p.title) || plain(p.description)))
    .map((p) => {
      const lines = linesOf(p.description);
      const description = plain(p.description);
      return {
        kind: 'project',
        name: text(p.title) || 'an untitled project',
        title: text(p.title),
        lines,
        description,
        text: `${text(p.title)} ${description}`,
        dated: /\b(?:19|20)\d{2}\b/.test(`${text(p.title)} ${description}`),
      };
    });
};

const educationOf = (data) =>
  asList(data.education)
    .filter((e) => isObj(e) && (text(e.institution) || text(e.degree)))
    .map((e) => ({
      name: [text(e.degree), text(e.field)].filter(Boolean).join(/\bin$/i.test(text(e.degree)) ? ' ' : ' in ') || text(e.institution),
      degree: text(e.degree),
      institution: text(e.institution),
      field: text(e.field),
      year: yearOf(e.gradYear),
      text: `${text(e.degree)} ${text(e.field)} ${text(e.institution)} ${plain(e.achievements)}`,
    }));

const skillsOf = (data) => asList(data.skills).map((s) => text(isObj(s) ? s.text : s)).filter(Boolean);

/* ------------------------------ which country is the job in? ------------------------------ */

/*
  What a CV is expected to hold differs from country to country, and so does the advice: an NQF level and a matric
  certificate only mean something in South Africa; a date of birth is normal on a German or Indian CV and unwelcome on an
  American or British one. So the review first works out which country the JOB is in, and only then says anything that
  depends on it. Where it cannot tell, it says less and says why. It trusts, in this order:

    1. the person's own choice (options.country),
    2. the job they are applying for (the address, requirements and duties saved from the advert),
    3. where the person lives, as a guess only (their address and phone number): the advice then says it is a guess.

  Per country:  dob       'expected'  common on a CV there: nothing is said
                          'optional'  fine either way: a gentle note
                          'avoid'     not expected there: it is suggested to leave it out
                personal  'avoid'     gender and marital status are not needed
                          'ignore'    normal there: nothing is said
                levels    true when a qualification level (NQF) and a school-leaving certificate (matric) are asked for
*/
const COUNTRIES = {
  ZA: {
    label: 'South Africa', in: 'South Africa', dob: 'optional', personal: 'avoid', levels: true,
    phone: /^\+?27\d{8,9}$|^0[1-8]\d{8}$/,
    where: /\b(south africa|south african|gauteng|johannesburg|joburg|sandton|pretoria|tshwane|centurion|midrand|soshanguve|soweto|ekurhuleni|boksburg|germiston|benoni|randburg|roodepoort|cape town|western cape|stellenbosch|paarl|durban|kwazulu[- ]?natal|pietermaritzburg|eastern cape|gqeberha|port elizabeth|east london|bloemfontein|free state|limpopo|polokwane|mpumalanga|mbombela|nelspruit|north west|rustenburg|northern cape|kimberley)\b|\bZAR\b|\bR\s?\d{1,3}[ ,]\d{3}\b/i,
    // Words only a South African advert uses.
    only: /\b(nqf|matric|national senior certificate|b-?bbee|seta)\b/i,
  },
  GB: {
    label: 'United Kingdom', in: 'the United Kingdom', dob: 'avoid', personal: 'avoid', levels: false,
    phone: /^\+?44\d{9,10}$|^0[1-37]\d{9}$/,
    where: /\b(united kingdom|great britain|england|scotland|wales|northern ireland|london|manchester|birmingham|leeds|glasgow|edinburgh|bristol|liverpool|sheffield|cardiff|belfast|nottingham|newcastle|leicester|aberdeen)\b|\bUK\b|£|\bGBP\b/i,
    only: /\b(right to work in the uk|dbs check|a-?levels?|gcses?)\b/i,
  },
  IE: {
    label: 'Ireland', in: 'Ireland', dob: 'avoid', personal: 'avoid', levels: false,
    phone: /^\+?353\d{7,9}$/,
    where: /\b(ireland|republic of ireland|dublin|cork|galway|limerick|waterford)\b/i,
  },
  US: {
    label: 'United States', in: 'the United States', dob: 'avoid', personal: 'avoid', levels: false,
    phone: /^\+?1[2-9]\d{9}$/,
    where: /\b(united states|usa|u\.s\.a?\.?|new york|los angeles|san francisco|chicago|houston|austin|seattle|boston|atlanta|dallas|denver|miami|california|texas|florida|washington dc|virginia|massachusetts|illinois|ohio|colorado|arizona|north carolina)\b|\bUSD\b/i,
    only: /\b(authori[sz]ed to work in the (?:us|united states)|eeo|equal opportunity employer|w-?2)\b/i,
  },
  CA: {
    label: 'Canada', in: 'Canada', dob: 'avoid', personal: 'avoid', levels: false,
    phone: /^\+?1(?:204|226|236|249|250|263|289|306|343|365|367|403|416|418|431|437|438|450|506|514|519|548|579|581|587|604|613|639|647|672|705|709|778|780|807|819|825|867|873|902|905)\d{7}$/,
    where: /\b(canada|canadian|ontario|toronto|vancouver|british columbia|alberta|calgary|edmonton|montreal|quebec|ottawa|manitoba|winnipeg|saskatchewan|nova scotia)\b|\bCAD\b/i,
  },
  AU: {
    label: 'Australia', in: 'Australia', dob: 'avoid', personal: 'avoid', levels: false,
    phone: /^\+?61\d{9}$/,
    where: /\b(australia|australian|sydney|melbourne|brisbane|perth|adelaide|canberra|queensland|new south wales|nsw|tasmania|gold coast)\b|\bAUD\b/i,
  },
  NZ: {
    label: 'New Zealand', in: 'New Zealand', dob: 'avoid', personal: 'avoid', levels: false,
    phone: /^\+?64\d{8,9}$/,
    where: /\b(new zealand|auckland|wellington|christchurch|hamilton nz|dunedin)\b|\bNZD\b/i,
  },
  DE: {
    label: 'Germany', in: 'Germany', dob: 'expected', personal: 'ignore', levels: false,
    phone: /^\+?49\d{9,12}$/,
    where: /\b(germany|deutschland|berlin|munich|münchen|hamburg|frankfurt|köln|cologne|stuttgart|düsseldorf|leipzig|dresden)\b/i,
  },
  AE: {
    label: 'United Arab Emirates', in: 'the United Arab Emirates', dob: 'expected', personal: 'ignore', levels: false,
    phone: /^\+?971\d{8,9}$/,
    where: /\b(united arab emirates|uae|dubai|abu dhabi|sharjah|ajman)\b|\bAED\b/i,
  },
  IN: {
    label: 'India', in: 'India', dob: 'expected', personal: 'ignore', levels: false,
    phone: /^\+?91\d{10}$/,
    where: /\b(india|bengaluru|bangalore|mumbai|delhi|new delhi|hyderabad|chennai|pune|kolkata|gurgaon|gurugram|noida)\b|\bINR\b/i,
  },
};
// Country not in the list, or the person does not want to say: nothing country-specific is claimed.
const OTHER = { label: 'Another country', in: 'your target country', dob: 'optional', personal: 'avoid', levels: false };

export const COUNTRY_CHOICES = [...Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.label })), { code: 'OTHER', name: OTHER.label }];

const matches = (re, str) => (re ? (str.match(new RegExp(re.source, re.flags.replace('g', '') + 'g')) || []).length : 0);

// The single country a piece of text points to most, or '' when it points nowhere or to two countries equally.
function countryIn(str) {
  const scores = Object.entries(COUNTRIES)
    .map(([code, c]) => [code, matches(c.where, str) + 3 * matches(c.only, str)])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  if (scores.length === 0) return '';
  return scores.length > 1 && scores[0][1] === scores[1][1] ? '' : scores[0][0];
}

const targetOf = (data) => (isObj(data.jobTarget) && !data.jobTarget.skipped && (text(data.jobTarget.title) || text(data.jobTarget.address)) ? data.jobTarget : null);
const adText = (t) => [t.address, t.title, t.company, ...asList(t.requirements), ...asList(t.duties)].map(text).join(' \n ');

// -> { code, label, source: 'chosen' | 'job' | 'cv' | 'none', assumed }   assumed: true when it is only a guess from where the person lives
function resolveCountry(data, chosen) {
  const known = (code) => (code === 'OTHER' ? { code: 'OTHER', ...OTHER } : COUNTRIES[code] ? { code, ...COUNTRIES[code] } : null);
  const give = (code, source) => {
    const c = known(code);
    return { code, label: c.label, in: c.in, source, assumed: source === 'cv' };
  };
  if (typeof chosen === 'string' && known(chosen.toUpperCase())) return give(chosen.toUpperCase(), 'chosen');

  const target = targetOf(data);
  if (target) {
    const fromAddress = countryIn(text(target.address));
    const code = fromAddress || countryIn(adText(target));
    if (code) return give(code, 'job');
  }

  const p = isObj(data.personal) ? data.personal : {};
  const phone = String(p.phone || '').replace(/[\s()-]/g, '');
  const byPhone = Object.entries(COUNTRIES).filter(([, c]) => c.phone && c.phone.test(phone)).map(([code]) => code);
  const byAddress = countryIn([p.city, p.province, p.streetAddress, p.postalCode].map(text).join(' \n '));
  const code = byAddress || (byPhone.length === 1 ? byPhone[0] : '');
  if (code) return give(code, 'cv');
  return { code: '', label: OTHER.label, in: OTHER.in, source: 'none', assumed: false };
}

const profileOf = (country) => COUNTRIES[country.code] || OTHER;

/* ------------------------------ the findings ------------------------------ */

// Points off 10. Small caps, so one kind of problem cannot sink a CV on its own: a CV with a dozen fixable things is still a
// real CV. Each of the four basics that is still missing (a job with what was done, a qualification, skills, a summary) costs a point.
const WEIGHT = { high: 0.8, medium: 0.4, low: 0.1 };
const CAP = { high: 2.4, medium: 1.2, low: 0.4 };
const IMPACT_ORDER = { high: 0, medium: 1, low: 2 };

const finding = (id, impact, rank, step, title, body, fix, extra = {}) => ({ id, impact, rank, step, where: WHERE[step], title, body, fix, ...extra });

// 1. Gaps in the timeline, with whatever study, certificate or project is dated inside each one.

// Everything outside Work history that carries a date and could account for a gap.
function datedExtras(data, education, projects) {
  const certificates = isObj(data.certificates) && data.certificates.enabled !== false ? asList(data.certificates.items).filter(isObj) : [];
  return [
    ...education.filter((e) => e.year).map((e) => ({ kind: 'Education', name: e.name, year: e.year, month: 0 })),
    ...certificates
      .filter((c) => text(c.name) && yearOf(c.date))
      .map((c) => ({ kind: 'Certificates', name: text(c.name), year: yearOf(c.date), month: monthOf(text(c.date).split(/\s+/)[0]) })),
    ...projects.flatMap((p) =>
      (p.text.match(/\b(?:19|20)\d{2}\b/g) || []).map((y) => ({ kind: 'Projects', name: p.name, year: Number(y), month: 0 }))
    ),
  ];
}

// Is this dated entry inside the months with no job? With only a year, at least three of its months must be.
const inside = (item, gap) => {
  const first = gap.from + 1;
  const last = gap.to - 1;
  if (item.month) {
    const at = item.year * 12 + item.month - 1;
    return at >= first && at <= last;
  }
  return Math.min(last, item.year * 12 + 11) - Math.max(first, item.year * 12) + 1 >= 3;
};

function timelineFinding(data, jobs, education, projects, nowIndex) {
  const dated = jobs.filter((j) => j.start !== null && j.end !== null && j.end >= j.start).sort((a, b) => a.start - b.start);
  if (dated.length === 0) return null;

  const gaps = [];
  let reach = dated[0];
  for (const job of dated.slice(1)) {
    if (job.start > reach.end + 1) {
      gaps.push({ from: reach.end, to: job.start, months: job.start - reach.end - 1, before: reach, after: job });
    }
    if (job.end > reach.end) reach = job;
  }
  // Nothing listed since the last job ended.
  if (!reach.current && nowIndex - reach.end >= 6) {
    gaps.push({ from: reach.end, to: nowIndex, months: nowIndex - reach.end, before: reach, after: null });
  }
  const real = gaps.filter((g) => g.months >= 6);
  if (real.length === 0) return null;

  const extras = datedExtras(data, education, projects);
  real.forEach((g) => {
    g.cover = extras.find((item) => inside(item, g));
  });

  const shown = real.slice(0, 3);
  const sentences = shown.map((g) => {
    const from = g.before.endExact ? label(g.from) : String(Math.floor(g.from / 12));
    const to = g.after && !g.after.startExact ? String(Math.floor(g.to / 12)) : label(g.to);
    const length = `${g.before.endExact && (!g.after || g.after.startExact) ? 'about' : 'at least'} ${lengthOf(g.months)}`;
    const first = g.after
      ? `${g.before.name} ends in ${from} and ${g.after.name} starts in ${to}, ${length} with nothing listed.`
      : `${g.before.name} ended in ${from} and nothing is listed since, ${length}.`;
    const c = g.cover;
    if (!c) return first;
    if (c.kind === 'Projects') return `${first} Your project ${quote(clip(c.name, 60))} is dated ${c.year}, inside that period.`;
    return `${first} Your ${quote(clip(c.name, 60))} (${c.year}) falls in that period, but it sits under ${c.kind} with nothing linking it to the gap.`;
  });
  const more = real.length > shown.length ? ` There ${real.length - shown.length === 1 ? 'is 1 more gap' : `are ${real.length - shown.length} more gaps`}.` : '';

  const g = shown[0];
  const y1 = Math.floor(g.from / 12);
  const y2 = Math.floor(g.to / 12);
  const example = y1 === y2 ? `${y1}` : `${y1}–${y2}`;

  // This is a rough reading of dates, so it is only urgent when nothing on the CV could account for the time.
  const covered = real.every((x) => x.cover);
  const undatedWork = projects.some((p) => !p.dated);
  const mayBeCovered = undatedWork || real.some((x) => x.cover);
  const long = real.some((x) => x.months >= 12) || real.length >= 2;
  const impact = covered ? 'low' : mayBeCovered || !long ? 'medium' : 'high';
  const unsure = !covered && undatedWork ? ' Your projects have no dates, so this review cannot tell whether they fill the time.' : '';

  return finding(
    'timeline',
    impact,
    10,
    STEP.work,
    real.length === 1 ? 'The timeline has a gap' : 'The timeline has gaps',
    `${sentences.join(' ')}${more}${unsure} This is worked out from dates alone, so treat it as something to check: a recruiter does the same sum and guesses at what is not explained.`,
    `If you were studying or building projects, say so in one line (for example ${quote(`Independent study and projects, ${example}`)}) and put the same years on your projects. If it was something else, a short honest line works better than a silent gap.`
  );
}

// 2. The long, senior part of the career with no figures in it, next to a part that has them.
function evidenceFinding(jobs, projects) {
  const figures = (e) => e.lines.filter(hasResultFigure).length;
  // The lines where a figure is a fair thing to ask for (technical design lines are not).
  const open = (j) => j.lines.filter((l) => needsFigure(l, j.title));
  const strong = [...jobs, ...projects].filter((e) => e.lines.length > 0 && figures(e) > 0);
  // A stint of under six months (an internship, a contract) is not asked for figures; an undated job is (months is 0).
  const weak = jobs.filter((j) => open(j).length >= 2 && figures(j) === 0 && (j.months === 0 || j.months >= 6)).sort((a, b) => b.months - a.months);
  if (weak.length === 0) return null;
  if (strong.length === 0 && jobs.filter((j) => j.lines.length >= 2).length < 1) return null;

  const main = weak[0];
  const longest = jobs.reduce((m, j) => (j.months > m ? j.months : m), 0);
  const impact = main.months >= 36 || main.months === longest || weak.length >= 2 ? 'high' : 'medium';
  const lineCount = weak.reduce((n, j) => n + open(j).length, 0);

  let title;
  let body;
  if (strong.length > 0) {
    const better = strong.sort((a, b) => figures(b) / b.lines.length - figures(a) / a.lines.length)[0];
    title = `${main.name} is much weaker than ${better.name}`;
    body = `${weak.length === 1 ? `${quote(main.name)} has ${plural(open(main).length, 'line')} and none of them contains a number` : `${join(weak.slice(0, 3).map((j) => quote(j.name)))} have ${plural(lineCount, 'line')} between them and none contains a number`}, while ${quote(better.name)} states real figures. It reads as busy but unproven${main.months >= 36 ? `, and it is ${main.months === longest ? 'the longest part of your career' : 'a large part of your career'}` : ''}.`;
  } else {
    title = 'Nothing on your CV is measured';
    body = `None of the ${plural(lineCount, 'line')} under Work history contains a number: a team size, a volume, a target, a result. A CV that only lists duties is easy to skip.`;
  }

  const promotion =
    SENIOR_TITLE.test(main.title) && main.months >= 60 && jobs.filter((j) => j.employer && j.employer.toLowerCase() === main.employer.toLowerCase()).length === 1 && !PROMOTION_WORDS.test(main.lines.join(' '))
      ? ` If you were promoted within ${main.employer || 'the company'}, list each step so the progression from your first title to ${quote(main.title)} is visible.`
      : '';

  const asked = new Set();
  const examples = open(main)
    .filter((l) => !hasResultFigure(l))
    .slice(0, 3)
    .map((line) => ({ line: clip(line, 140), ask: askFor(line, asked) }));

  return finding(
    'weak-evidence',
    impact,
    20,
    STEP.work,
    title,
    body,
    `Add the figures you know to lines you already have: team size, volume, targets met, audit or defect results. Where you do not have a number, leave the line as it is.${promotion}`,
    { examples }
  );
}

// 3. A product the person built, with no word on who uses it.
const BUILT = /\b(founder|founded|co-?founder|launched|built|developed|created|designed|owner)\b/i;
const PRODUCT = /\b(app|application|platform|saas|website|web ?app|marketplace|software|startup)\b/i;
const OWNS_IT = /\b(founder|co-?founder|owner|self[- ]employed|freelanc)/i; // an employee who built software for a company is not asked about users
const TRACTION_NOUN = '(?:users?|customers?|subscribers?|downloads?|clients?|visitors?|sign-?ups?|installs?|members?|people|students|teachers|teams|businesses|companies|organi[sz]ations|schools|households|readers)';
// "1,200 users", "40 paying subscribers", "users: 300", "used by 1,200 people", "paying ... 40", "revenue of ..."
const HAS_TRACTION = new RegExp(
  `\\d[\\d,.]*\\s*[km+]?\\s*(?:\\w+\\s+){0,2}${TRACTION_NOUN}\\b|\\b${TRACTION_NOUN}\\b[^.\\n]{0,25}\\d|\\b(?:used by|trusted by|adopted by|serving|served|reaching|reached)\\b[^.\\n]{0,25}\\d|\\b(?:paying|revenue|mrr)\\b[^.\\n]{0,25}\\d`,
  'i'
);

function tractionFinding(jobs, projects) {
  const mine = [...jobs.filter((j) => OWNS_IT.test(j.title)), ...projects];
  const entry = mine.find((e) => BUILT.test(e.text) && PRODUCT.test(e.text) && !HAS_TRACTION.test(e.text));
  if (!entry) return null;
  // The same product listed as a job and as a project counts as traction only if either one says it.
  const key = norm(entry.kind === 'job' ? entry.employer || entry.title : entry.title);
  const elsewhere = [...jobs, ...projects].some((e) => e !== entry && key && norm(e.text).includes(key) && HAS_TRACTION.test(e.text));
  if (elsewhere) return null;
  const name = entry.kind === 'job' ? entry.employer || entry.title : entry.title;
  return finding(
    'traction',
    'medium',
    30,
    entry.kind === 'job' ? STEP.work : STEP.finalize,
    `Say how ${quote(name)} is doing, if you can`,
    `${quote(name)} reads as something real that you built, and the next question a recruiter asks is who uses it.`,
    'If it has real users, paying subscribers or downloads, give the number. If not, leave it out, but expect to be asked about it in an interview.'
  );
}

// 4. A project described in full under Work history and again under Projects.
function duplicateFinding(jobs, projects) {
  for (const project of projects) {
    const key = norm(project.title);
    let best = null;
    for (const job of jobs) {
      const sameLines = project.lines.filter((pl) => job.lines.some((jl) => sameThing(jl, pl))).length;
      const nameInJob = key.length >= 3 && norm(job.text).includes(key);
      const bothLong = words(project.description).length >= 35 && words(job.lines.join(' ')).length >= 35;
      if (sameLines >= 2 || (nameInJob && bothLong)) {
        if (!best || sameLines > best.sameLines) best = { job, sameLines };
      }
    }
    if (best) {
      const others = projects.filter((p) => p !== project && p.title).slice(0, 2);
      return {
        finding: finding(
          `duplicate`,
          'medium',
          35,
          STEP.finalize,
          `${quote(project.name)} is described twice`,
          `${quote(project.name)} is described in full under Work history (${quote(best.job.title ? `${best.job.title} at ${best.job.employer || project.name}` : best.job.name)}) and again under Projects. A recruiter reads the same paragraph twice, and the space is better used elsewhere.`,
          `Keep the full description under Work history and cut the Projects entry to a line or two: what it is, what it is built with, and the link.${others.length ? ` Use the space you free for ${join(others.map((p) => quote(p.name)))}.` : ''}`
        ),
        project,
        job: best.job,
      };
    }
  }
  return null;
}

// 5. Lines and phrases that appear in more than one place.
function repeatedFinding(data, jobs, projects, skip) {
  const fragments = [];
  // `source` is the kind of section (summary, job, project, extras). Two jobs, or two projects, may say similar things
  // (and each project lists its tools), so only a repeat between different kinds of section counts.
  const TOOL_LIST = /^(?:stack|tech(?:nolog(?:y|ies))?|tools?|built with|skills?|languages?)\s*:/i;
  const add = (source, where, value) => {
    plain(value)
      .split(/\n+/)
      .flatMap((line) => line.split(/(?<=[.!?])\s+|\s[·•|]\s|;\s/))
      .map((f) => f.trim().replace(/^[\s•\-–—*·]+|[\s.;,:]+$/g, ''))
      .filter((f) => words(f).length >= 2 && words(f).length <= 14 && /[a-z]/i.test(f) && !TOOL_LIST.test(f))
      .forEach((f) => fragments.push({ source, where, text: f }));
  };
  add('summary', 'Summary', data.summary);
  if (isObj(data.hobbies) && data.hobbies.enabled) add('hobbies', 'Additional sections', data.hobbies.text);
  jobs.forEach((j) => j.lines.forEach((l) => add('job', 'Work history', l)));
  projects.forEach((p) => {
    if (skip && skip.project === p) return;
    p.lines.forEach((l) => add('project', 'Projects', l));
  });

  const groups = [];
  for (let i = 0; i < fragments.length; i += 1) {
    for (let j = i + 1; j < fragments.length; j += 1) {
      const a = fragments[i];
      const b = fragments[j];
      if (a.source === b.source) continue;
      const exact = normLine(a.text) === normLine(b.text);
      if (!exact && !(words(a.text).length >= 3 && words(b.text).length >= 3 && sameThing(a.text, b.text))) continue;
      const group = groups.find((g) => g.members.includes(a) || g.members.includes(b));
      if (group) {
        if (!group.members.includes(a)) group.members.push(a);
        if (!group.members.includes(b)) group.members.push(b);
      } else {
        groups.push({ members: [a, b] });
      }
    }
  }
  if (groups.length === 0) return null;

  const shown = groups.slice(0, 3);
  const quotes = shown.map((g) => quote(clip(g.members[0].text, 60)));
  const places = [...new Set(shown.flatMap((g) => g.members.map((m) => m.where)))];
  return finding(
    'repeated',
    'low',
    60,
    STEP.summary,
    groups.length === 1 ? 'One line appears twice' : 'Some lines appear twice',
    `${join(quotes)} ${shown.length === 1 && shown[0].members.length === 2 ? 'appears' : 'appear'} in more than one place (${join(places)}). Saying a point twice makes the CV read as padded.`,
    'Say each point once, in the place a recruiter looks first, and use the other space for something new.'
  );
}

// 6. The summary switches between "I" and a sentence with no subject.
const SUBJECTLESS = /^(?:brings|delivers|offers|combines|provides|possesses|holds|has|leads|builds|develops|manages|seeks|specialises|specializes|excels|ensures|demonstrates|focuses|applies|uses|works)\b/i;
const FIRST_PERSON_SENTENCE = /(?:^|[\s(])(?:I|I[’']m|I[’']ve|I[’']d|[Mm]y|[Mm]e)(?=[\s,.;:!?)]|$)/;
function voiceFinding(data) {
  const sentences = plain(data.summary)
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => words(s).length >= 3);
  const first = sentences.find((s) => FIRST_PERSON_SENTENCE.test(s));
  const bare = sentences.find((s) => SUBJECTLESS.test(s));
  if (!first || !bare || first === bare) return null;
  return finding(
    'voice',
    'low',
    55,
    STEP.summary,
    'The summary switches voice',
    `${quote(clip(bare, 70))} has no subject, while ${quote(clip(first, 70))} speaks as “I”. Mixed voices read as if two people wrote it.`,
    'Pick one voice for the whole summary. Most CVs read best without “I”; if you prefer the first person, use it in every sentence.'
  );
}

// 7. Personal details nobody needs, judged by what is normal in the country of the job.
function personalFindings(data, country) {
  const p = isObj(data.personal) ? data.personal : {};
  const profile = profileOf(country);
  const out = [];
  const general = country.code === '' || country.code === 'OTHER';
  if (text(p.gender) && profile.personal !== 'ignore') {
    out.push(
      finding(
        'gender',
        'low',
        70,
        STEP.heading,
        'Gender is not needed',
        `Your personal details list your gender. ${general ? 'In most countries employers' : 'Employers'} do not need it on a CV, and leaving it out keeps the focus on your work.`,
        'Clear the Gender field under Personal details.'
      )
    );
  }
  if (text(p.maritalStatus) && profile.personal !== 'ignore') {
    out.push(
      finding(
        'marital',
        'low',
        71,
        STEP.heading,
        'Marital status is not needed',
        `Your personal details list your marital status. It plays no part in whether you can do the job${general ? ', and most countries do not expect it' : ''}.`,
        'Clear the Marital status field under Personal details.'
      )
    );
  }
  if (text(p.dateOfBirth) && profile.dob !== 'expected') {
    if (profile.dob === 'avoid') {
      out.push(
        finding(
          'dob',
          'low',
          72,
          STEP.heading,
          'Leave out your date of birth',
          `Your date of birth is on the CV. It is not expected on a CV in ${country.in}, and leaving it out keeps the focus on your work.`,
          'Clear the Date of birth field under Personal details.'
        )
      );
    } else {
      out.push(
        finding(
          'dob',
          'low',
          72,
          STEP.heading,
          'Your age is optional',
          country.code === 'ZA'
            ? 'Your date of birth is on the CV. It is common on South African CVs, but it is not required. It is your call.'
            : 'Your date of birth is on the CV. Whether employers expect it depends on the country, so check what is normal where you apply. It is your call.',
          country.code === 'ZA'
            ? 'Keep it if you want to. If you would rather not, clear the Date of birth field under Personal details.'
            : 'Keep it if it is normal where you apply. Otherwise clear the Date of birth field under Personal details.'
        )
      );
    }
  }
  return out;
}

// 8. Things employers in South Africa expect to see. Only for a job in South Africa: elsewhere a matric or an NQF level means nothing.
const SCHOOL_LEVEL = /\b(matric|national senior certificate|nsc|grade\s*12|senior certificate|high school|secondary school|hoerskool|hoërskool)\b/i;
const POST_SCHOOL = /\b(diploma|degree|bachelor|honou?rs|masters?|master['’]s|phd|doctorate|higher certificate|advanced certificate|national certificate|btech|b\.?\s?tech|ndip|n\.?\s?dip)\b/i;
function southAfricaFindings(data, education, country) {
  if (country.code !== 'ZA' || education.length === 0) return [];
  const target = targetOf(data);
  const ad = target ? adText(target) : '';
  // From a guess about where the person lives, these are shown small and say so; from the job or their own choice, plainly.
  const guess = country.assumed ? ' This assumes the job is in South Africa, judged from your address. If it is not, pick the country at the top of the review and this goes away.' : '';
  const out = [];
  if (!education.some((e) => SCHOOL_LEVEL.test(e.text))) {
    out.push(
      finding(
        'matric',
        country.assumed ? 'low' : 'medium',
        40,
        STEP.education,
        'Add your matric',
        `Your CV lists no school-level qualification. Many South African employers look for the National Senior Certificate (matric), even when you hold a diploma or a degree.${/\b(matric|national senior certificate|grade\s*12)\b/i.test(ad) ? ' Your target job mentions it.' : ''}${guess}`,
        'If you have it, add it under Education with the year. Write each qualification name exactly as it appears on your certificate.'
      )
    );
  }
  const nqfText = [...education.map((e) => e.text), ...asList(data.certificates?.items).map((c) => `${text(c?.name)} ${text(c?.issuer)}`)].join(' ');
  const qualification = education.find((e) => POST_SCHOOL.test(`${e.degree} ${e.field}`));
  if (qualification && !/\bnqf\b/i.test(nqfText)) {
    const asked = /\bnqf\b/i.test(ad);
    out.push(
      finding(
        'nqf',
        asked && !country.assumed ? 'medium' : 'low',
        asked && !country.assumed ? 41 : 65,
        STEP.education,
        'State the NQF level',
        `${quote(clip(qualification.name, 70))} has no NQF level next to it. ${asked ? 'Your target job asks for one.' : 'Some South African employers filter on it.'}${guess}`,
        'If you know the NQF level, add it to the qualification line. If you are not sure, check your certificate or the institution.'
      )
    );
  }
  return out;
}

// 9. Words an advert for this kind of role often asks for, none of which the CV has.
function tailorFinding(data, jobs) {
  const profession = text(data.personal?.profession);
  const all = `${profession} ${jobs.map((j) => j.title).join(' ')} ${skillsOf(data).join(' ')} ${[...jobs.map((j) => j.text), ...projectsOf(data).map((p) => p.text)].join(' ')}`;
  const developer = /\b(developer|programmer|software engineer|web engineer|full[- ]?stack|front[- ]?end|back[- ]?end)\b/i.test(`${profession} ${jobs.map((j) => j.title).join(' ')}`);
  if (!developer) return null;
  const frontend = /\b(front[- ]?end|full[- ]?stack|react|angular|vue)\b/i.test(all);
  const backend = /\b(back[- ]?end|full[- ]?stack|node|express|django|flask|laravel|spring)\b/i.test(all);
  const gaps = [];
  if ((backend || frontend) && !/\b(sql|mysql|postgres(?:ql)?|mongodb|sqlite|oracle|database|nosql|firebase|supabase)\b/i.test(all)) gaps.push('a database such as SQL');
  if (frontend && !/\b(redux|context api|zustand|mobx|recoil|state management|pinia|vuex)\b/i.test(all)) gaps.push('state management (Redux or the Context API)');
  if (frontend && !/\b(webpack|babel|vite|rollup|esbuild|parcel|build tool)\b/i.test(all)) gaps.push('build tooling (Webpack or Babel)');
  if (gaps.length === 0) return null;
  return finding(
    'tailor',
    'low',
    50,
    STEP.skills,
    'Tailor it to each advert',
    `Adverts for ${profession ? inSentence(profession) : 'developer'} roles often ask for ${join(gaps)}, and none of them appears in your CV.`,
    'Mention them only if you have genuinely used them, and use the advert’s own words. Read each advert for what it stresses before you send the CV.'
  );
}

// 10. Projects with no year.
function undatedProjectsFinding(projects, hasGap) {
  const undated = projects.filter((p) => !p.dated);
  if (undated.length === 0) return null;
  const names = undated.slice(0, 3).map((p) => quote(p.name));
  return finding(
    'projects-undated',
    hasGap ? 'medium' : 'low',
    45,
    STEP.finalize,
    undated.length === 1 ? '1 project has no date' : `${undated.length} projects have no dates`,
    `${join(names)} ${undated.length === 1 ? 'has' : 'have'} no year. Without dates a recruiter cannot tell whether this is recent work or old practice${hasGap ? ', and cannot see whether it fills the gap in your timeline' : ''}.`,
    'Add the year (or the months) to the title or the first line of each project.'
  );
}

// 11. The basics.
function basicsFindings(data, jobs, education, skills) {
  const out = [];
  const p = isObj(data.personal) ? data.personal : {};
  if (!text(p.email) || !text(p.phone)) {
    out.push(finding('contact', 'high', 5, STEP.heading, !text(p.email) && !text(p.phone) ? 'No way to contact you' : `No ${!text(p.email) ? 'email address' : 'phone number'}`, `Your CV has no ${!text(p.email) && !text(p.phone) ? 'email address or phone number' : !text(p.email) ? 'email address' : 'phone number'}. A recruiter who likes it cannot reach you.`, 'Add both an email address and a phone number under Personal details.'));
  }
  if (jobs.length === 0) {
    out.push(finding('no-work', 'medium', 15, STEP.work, 'No work history yet', 'Work history is the first thing a recruiter reads, and it is empty.', 'Add your jobs, newest first, with what you did. If you have none yet, list internships, part-time work, volunteering or projects.'));
  } else {
    const bare = jobs.filter((j) => j.lines.length === 0);
    if (bare.length > 0) {
      out.push(finding('bare-jobs', bare.length === jobs.length || bare.some((j) => j.months >= 24) ? 'high' : 'medium', 12, STEP.work, bare.length === 1 ? `${bare[0].name} says nothing about what you did` : `${bare.length} jobs say nothing about what you did`, `${join(bare.slice(0, 3).map((j) => quote(j.name)))} ${bare.length === 1 ? 'is' : 'are'} listed with a title and dates only. The recruiter learns where you were, not what you did.`, 'Under each job, add a few lines on what you did and what came of it.'));
    }
  }
  if (education.length === 0) {
    out.push(finding('no-education', 'medium', 42, STEP.education, 'No education listed', 'Your CV lists no qualification or course.', 'Add what you have studied, even if it is a short course or school only.'));
  }
  if (skills.length === 0) {
    out.push(finding('no-skills', 'medium', 43, STEP.skills, 'No skills listed', 'A recruiter scans the skills for the words in the advert, and there are none to find.', 'Add the skills you really use, in the words employers use.'));
  } else if (skills.length < 4) {
    out.push(finding('few-skills', 'low', 62, STEP.skills, 'Only a few skills listed', `${plural(skills.length, 'skill')} is thin for a recruiter scanning for the words in an advert.`, 'Add the other skills you really use, in the words employers use.'));
  }
  const summaryWords = words(plain(data.summary)).length;
  if (summaryWords === 0) {
    out.push(finding('no-summary', 'medium', 44, STEP.summary, 'No summary', 'A short summary tells the recruiter in a few seconds who you are and what you offer.', 'Write two to four sentences on your experience and what you are looking for.'));
  } else if (summaryWords > 120) {
    out.push(finding('summary-long', 'low', 61, STEP.summary, 'The summary is long', `Your summary runs to ${summaryWords} words. Recruiters read the top of a CV in seconds.`, 'Cut it to two to four sentences and let the work history carry the detail.'));
  }
  return out;
}

// 12. Progression, when it is the only thing to say about a long senior job.
function progressionFinding(jobs) {
  const job = jobs.find((j) => SENIOR_TITLE.test(j.title) && j.months >= 60 && jobs.filter((x) => x.employer && x.employer.toLowerCase() === j.employer.toLowerCase()).length === 1 && !PROMOTION_WORDS.test(j.lines.join(' ')));
  if (!job) return null;
  return finding(
    'progression',
    'low',
    58,
    STEP.work,
    'Show your progression',
    `${quote(job.name)} is listed as one job over ${lengthOf(job.months)} under one title.`,
    `If you were promoted along the way, list each step (your first title up to ${quote(job.title)}) so a recruiter sees how you grew. If you held one role throughout, leave it as it is.`
  );
}

/* ------------------------------ the ATS match ------------------------------ */

// The verdict may not run ahead of the ATS band (scoreLabel in atsScore.js: Excellent 85, Strong 70, Getting there 45).
const ATS_CEILING = [[85, 10], [70, 8], [45, 6], [0, 5]];
const atsCeiling = (score) => ATS_CEILING.find(([from]) => score >= from)[1];
const ATS_GOOD = 85;

// What the verdict needs from a scoreMatch() result, or null when there is none to use.
function atsOf(ats) {
  if (!isObj(ats) || !Number.isFinite(ats.score)) return null;
  const keywords = isObj(ats.keywords) ? ats.keywords : {};
  const parts = asList(ats.parts)
    .filter((part) => isObj(part) && Number.isFinite(part.weight) && Number.isFinite(part.value))
    .map((part) => ({ label: text(part.label) || text(part.id), lost: Math.round(part.weight * (1 - Math.max(0, Math.min(1, part.value)))) }))
    .filter((part) => part.lost >= 1)
    .sort((a, b) => b.lost - a.lost);
  const score = Math.max(0, Math.min(100, Math.round(ats.score)));
  return { score, label: scoreLabel(score), missing: asList(keywords.missing).filter((k) => isObj(k) && text(k.term)), parts };
}

// 0. The ATS score is the one number about this CV and this job, and below 85 it still has points to win.
function atsFinding(ats, role) {
  if (!ats || ats.score >= ATS_GOOD) return null;
  const ordered = [...ats.missing.filter((k) => k.must), ...ats.missing.filter((k) => !k.must)];
  const shown = ordered.slice(0, 4).map((k) => quote(labelFor(k.term)));
  const more = ordered.length - shown.length;
  const topParts = ats.parts.slice(0, 2).map((part) => `${part.label.toLowerCase()} (up to ${part.lost} ${part.lost === 1 ? 'point' : 'points'})`);
  const keywordsLeft = ordered.length > 0
    ? `${plural(ordered.length, 'keyword')} from the advert ${ordered.length === 1 ? 'is' : 'are'} not on your CV yet, for example ${more > 0 ? `${shown.join(', ')} and ${more} more` : join(shown)}.`
    : 'Every keyword from the advert is on your CV, so the points still to win are in the other parts of the score.';
  return {
    ...finding(
      'ats',
      ats.score >= 70 ? 'medium' : 'high',
      8,
      STEP.skills,
      `Improve your ATS score${role ? ` for ${inSentence(role)} roles` : ''}: it is ${ats.score}/100`,
      `The review above judges how the CV is written. Your ATS score (${ats.label}) judges how well it matches the advert you are aiming at. ${keywordsLeft}${topParts.length ? ` Most points are still to win in ${join(topParts)}.` : ''}`,
      'Open the ATS score and work through what it lists. Add a keyword only where it is true for you, in the advert’s own words. This verdict rises as the ATS score does.'
    ),
    action: 'ats',
    noIgnore: true,
  };
}

/* ------------------------------ what works ------------------------------ */

function worksOf(data, jobs, projects, education, skills, timelineOk, ats) {
  const out = [];
  if (ats && ats.score >= ATS_GOOD) out.push(`Your ATS score for the job you are aiming at is ${ats.score}/100: the advert’s keywords are well covered.`);
  const p = isObj(data.personal) ? data.personal : {};
  if (timelineOk) out.push('The timeline is continuous: there are no unexplained gaps between your jobs.');
  const recent = [...jobs].filter((j) => j.start !== null).sort((a, b) => (b.end ?? 0) - (a.end ?? 0))[0];
  if (recent && recent.lines.length > 0 && recent.lines.filter(hasResultFigure).length > 0) {
    out.push(`Your most recent role (${recent.name}) states real figures, which is what makes a claim believable.`);
  }
  const links = asList(p.websites).filter((w) => isObj(w) && text(w.url));
  if (links.length > 0) out.push(`${plural(links.length, 'link')} let a recruiter check your work.`);
  if (projects.length > 0 && projects.every((x) => /\b(stack|built with|using|technolog|tools?|react|node|python|java)/i.test(x.text))) {
    out.push('Each project says what it was built with, so a recruiter can see the tools at a glance.');
  }
  if (skills.length >= 6) out.push('Your skills are listed and easy to scan.');
  const summaryWords = words(plain(data.summary)).length;
  if (summaryWords >= 25 && summaryWords <= 110) out.push('Your summary is a good length: long enough to say something, short enough to be read.');
  if (education.length > 0 && education.every((e) => e.year)) out.push('Your qualifications all have dates.');
  if (text(p.email) && text(p.phone) && (text(p.city) || text(p.province))) out.push('Your contact details are complete.');
  const allLines = jobs.flatMap((j) => j.lines);
  if (allLines.length >= 4 && !allLines.some((l) => WEAK_OPENER.test(l))) out.push('Your lines open with what you did, not with “responsible for”.');
  return out.slice(0, 5);
}

/* ------------------------------ the review ------------------------------ */

export function reviewCv(resumeData, options = {}) {
  const data = isObj(resumeData) ? resumeData : {};
  const now = options.now instanceof Date ? options.now : new Date();
  const nowIndex = now.getFullYear() * 12 + now.getMonth();
  const ignore = new Set(asList(options.ignore));

  const jobs = jobsOf(data, nowIndex);
  const projects = projectsOf(data);
  const education = educationOf(data);
  const skills = skillsOf(data);
  const country = resolveCountry(data, options.country);
  const ats = atsOf(options.ats);
  const p = isObj(data.personal) ? data.personal : {};

  // Enough written to judge? At least two of: a job with what was done, a qualification, a few skills, a summary.
  const have = [
    jobs.some((j) => j.lines.length > 0),
    education.length > 0,
    skills.length >= 3,
    words(plain(data.summary)).length >= 15,
  ];
  const missing = [
    !have[0] && 'Add a job and a few lines on what you did in it.',
    !have[1] && 'Add your education.',
    !have[2] && 'Add at least three skills.',
    !have[3] && 'Write a short summary.',
  ].filter(Boolean);
  const ready = have.filter(Boolean).length >= 2;

  const role = text(p.profession) || (jobs.find((j) => j.title) || {}).title || '';
  const note = 'This review judges the content, not how the CV looks.';
  if (!ready) {
    return { ready: false, score: null, headline: 'Too early to score this CV.', note, country, works: [], fixes: [], cleanups: [], missing };
  }

  const found = [];
  const timeline = timelineFinding(data, jobs, education, projects, nowIndex);
  const duplicate = duplicateFinding(jobs, projects);
  const evidence = evidenceFinding(jobs, projects);
  const traction = tractionFinding(jobs, projects);
  [timeline, evidence, traction, duplicate && duplicate.finding].forEach((f) => f && found.push(f));
  [undatedProjectsFinding(projects, Boolean(timeline)), tailorFinding(data, jobs), voiceFinding(data), repeatedFinding(data, jobs, projects, duplicate)].forEach((f) => f && found.push(f));
  found.push(...southAfricaFindings(data, education, country), ...personalFindings(data, country), ...basicsFindings(data, jobs, education, skills));
  if (!evidence) {
    const progression = progressionFinding(jobs);
    if (progression) found.push(progression);
  }

  const kept = found.filter((f) => !ignore.has(f.id));
  // Unfilled blanks cannot be ignored away, and hold the verdict down until they are gone.
  const written = [data.summary, ...jobs.map((j) => j.achievements), ...education.map((e) => e.achievements)].join('\n');
  const blanks = [...new Set(written.match(PLACEHOLDER_RE) || [])];
  if (blanks.length) {
    const where = jobs.some((j) => String(j.achievements || '').match(PLACEHOLDER_RE)) ? STEP.work
      : String(data.summary || '').match(PLACEHOLDER_RE) ? STEP.summary : STEP.education;
    kept.push(finding('blanks', 'high', 0, where, 'Fill in the blanks', `${blanks.join(', ')} is still in your text. An employer will see an unfinished CV.`, 'Put in your real figure, or remove that part of the sentence.', { noIgnore: true }));
  }
  kept.sort((a, b) => IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact] || a.rank - b.rank);

  const penalty = { high: 0, medium: 0, low: 0 };
  kept.forEach((f) => {
    penalty[f.impact] += WEIGHT[f.impact];
  });
  const total = Math.min(penalty.high, CAP.high) + Math.min(penalty.medium, CAP.medium) + Math.min(penalty.low, CAP.low);
  const incomplete = have.filter((done) => !done).length; // 0 or 1 here: below two of the four it is "too early" and not scored
  const contentScore = Math.max(2, Math.min(10, Math.round(10 - total - incomplete)));
  // The ATS finding is not a point cost (the ceiling below is how the ATS score counts), and it is not ignorable: it is a fact about the match.
  const atsItem = atsFinding(ats, role);
  const ceiling = ats ? atsCeiling(ats.score) : 10;
  const score = Math.min(contentScore, ceiling, blanks.length ? 6 : 10);
  if (atsItem) kept.push(atsItem);
  kept.sort((a, b) => IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact] || a.rank - b.rank);

  const quality = score >= 9 ? 'an excellent' : score >= 8 ? 'a strong' : score >= 7 ? 'a solid' : score >= 5 ? 'a decent' : 'an early';
  const strip = (f) => Object.fromEntries(Object.entries(f).filter(([key]) => key !== 'rank')); // rank is only for sorting
  const fixes = kept.filter((f) => f.impact !== 'low').map(strip);
  const cleanups = kept.filter((f) => f.impact === 'low').map(strip);
  const timelineOk = !timeline && jobs.filter((j) => j.start !== null && j.end !== null).length >= 2;

  return {
    ready: true,
    score,
    contentScore,
    headline: `Verdict: ${quality} CV${role ? ` for ${inSentence(role)} roles` : ''}, roughly ${score}/10.`,
    advice: ats ? (ats.score >= ATS_GOOD ? `ATS score ${ats.score}/100: the advert’s keywords are well covered.` : `ATS score ${ats.score}/100: open it to see what to add and lift this verdict.`) : '',
    ats: ats ? { score: ats.score, label: ats.label, keywordsLeft: ats.missing.length, ceiling, held: score < contentScore } : null,
    note,
    country,
    works: worksOf(data, jobs, projects, education, skills, timelineOk, ats),
    fixes: fixes.slice(0, 8),
    cleanups: cleanups.slice(0, 8),
    missing: [],
  };
}
