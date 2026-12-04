import React from 'react';
import { renderAchievements, renderInline, parseBlocks } from '../Sections/richText';
import { languageLevelInfo } from '../Sections/LanguageLevelSelect';
import { getSkillLevelLabel } from '../Sections/SkillsField';
import { formatRange } from '../Sections/dateFormat';
import ResumePhoto from '../Sections/ResumePhoto';
import {
  tint,
  jobDates,
  usePaginatedBlocks,
  A4Page,
  padLast,
  stripMb,
  markSection,
  skillRating,
} from './templateShared';

/* ------------------------------ Design tokens ------------------------------ */
// CORPORATE LEGACY: a charcoal page with gold details and a dated timeline.
//  - TWO columns. Sidebar: photo, name and profession, about me, contact, personal details, languages, interests.
//    Main: experience, education, skills, projects, certifications, references, all on one vertical timeline
//    with the dates in a column on the left of the text.
//  - the accent colour picked in the builder is the SIDEBAR colour (default charcoal); the main page is a darker
//    shade of it, and the gold details stay fixed (GOLD below)
//  - skills are a thin gold bar with the level word next to it; a skill with no level shows its name only
//  - each column is measured and split into pages on its own, so a long column simply continues on the next page
//  - the glow behind the photo is a soft radial gradient (not a CSS blur), so the PDF export draws it the same way
// Change the tokens below first; then the blocks further down.
const DEFAULT_SIDEBAR = '#1A1C20'; // used only if no accent colour is passed in
const GOLD = '#D4AF37';            // dots, section icons, company names, last name, bullets
const GOLD_RING = 'rgba(212, 175, 55, 0.5)';  // photo ring
const GOLD_EDGE = 'rgba(212, 175, 55, 0.3)';  // contact icon circles
const GOLD_FILL = 'rgba(212, 175, 55, 0.05)'; // contact icon circles
const WHITE = '#FFFFFF';           // names, headings, titles
const TEXT = '#E0E2E5';            // skill and language names
const MUTED = '#9BA0A6';           // paragraphs, bullets, contact lines
const DIM = '#8A8F96';             // dates, locations, language levels
const LINE = 'rgba(255, 255, 255, 0.1)';   // the timeline and hairlines
const BOX_EDGE = 'rgba(255, 255, 255, 0.2)'; // section icon boxes
const SIDEBAR_W = 278;             // px, the whole sidebar (35% of the page), border included
const SIDE_PAD = { top: 48, right: 40, bottom: 32, left: 40 }; // px
const MAIN_PAD = { top: 48, right: 48, bottom: 32, left: 48 }; // px
const SIDE_CONTENT_W = SIDEBAR_W - SIDE_PAD.left - SIDE_PAD.right - 1; // px -> 197 (1px border). The hidden measuring boxes must match the real columns.
const MAIN_W = 794 - SIDEBAR_W - MAIN_PAD.left - MAIN_PAD.right;       // px -> 420
const DATE_COL = 108;              // px, the date column on the left of the timeline text
const NAME_COL = 150;              // px, the skill name column
const TIMELINE = { marginLeft: 12, paddingLeft: 24, borderLeft: `1px solid ${LINE}` }; // the vertical line every main row carries

// These sections live in the sidebar. Every other section goes in the main column.
const SIDE_SECTIONS = ['summary', 'languages', 'hobbies'];

/* --------------------------------- Colours -------------------------------- */
// 0 (black) to 1 (white). The gold and the light text need a dark background, so a bright accent is darkened.
const luminance = (hex) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return 0;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

/* ---------------------------------- Icons --------------------------------- */
const ICON_PATHS = {
  mail: ['M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75'],
  phone: ['M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3'],
  pin: ['M15 10.5a3 3 0 11-6 0 3 3 0 016 0z', 'M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z'],
  globe: ['M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-3.6-9m3.6 9a9 9 0 003.6-9m-3.6-9a9 9 0 00-3.6 9m3.6-9a9 9 0 013.6 9'],
  link: ['M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244'],
  dot: [],
  user: ['M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z'],
  cap: ['M12 14l9-5-9-5-9 5 9 5z', 'M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z', 'M12 14l9-5-9-5-9 5 9 5zm0 0l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14zm-4 6v-7.5l4-2.222'],
  sparkles: ['M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z'],
  code: ['M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4'],
  badge: ['M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z'],
  users: ['M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z'],
};

const Icon = ({ name, size = 14, strokeWidth = 2 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    {(ICON_PATHS[name] || []).map((d) => <path key={d} d={d} />)}
    {name === 'dot' && <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />}
  </svg>
);

/* ------------------------------ Text helpers ------------------------------ */
// The contact list is plain text, so the icon is picked from what the line looks like.
// An email typed without its "@" (e.g. "name9gmail.com") still gets the mail icon.
const MAIL_HOST = /^(?!www\.)[^\s@/]+(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|proton|protonmail)\.(com|me|co\.za|co\.uk)$/;
const contactIcon = (c) => {
  if (typeof c !== 'string') return 'dot';
  const s = c.trim().toLowerCase();
  // Split off a leading "Label:" (but not the "https:" of a URL) so "Tel: +27 ..." is still recognised.
  const m = s.match(/^([a-z][a-z .\/&-]{1,28}):(?!\/\/)\s*/);
  const label = m ? m[1] : '';
  const value = m ? s.slice(m[0].length) : s;

  if (s.includes('linkedin')) return 'link';
  if (value.includes('@') || /e-?mail/.test(label) || MAIL_HOST.test(value)) return 'mail';
  if (/^(tel|telephone|phone|mobile|cell|whatsapp|fax)\b/.test(label) || /^[+()\d\s.-]{7,}$/.test(value)) return 'phone';
  if (/web|site|portfolio|url|link/.test(label) || /(https?:\/\/|www\.|\.(com|dev|io|net|org|me|site|co|app)\b)/.test(value)) return 'globe';
  if (/address|location|city|based|residen/.test(label)
    || /\d+\s+.*\b(street|st|road|rd|avenue|ave|drive|dr|lane|ln|blvd|boulevard|close|crescent|way)\b/.test(value)
    || /\bp\.?o\.?\s*box\b/.test(value)
    || value.includes(',')) return 'pin';
  return 'dot';
};

// Lines the builder adds for the personal details. They get their own "Details" block with a label on top.
const DETAIL_LINE = /^(born|dob|date of birth|nationality|citizenship|gender|sex|marital status|civil status)\s*:|^driver['’]?s?\s+licen[cs]e/i;
const titleCase = (s) => s.trim().toLowerCase().replace(/(^|\s)\w/g, (c) => c.toUpperCase());
const detailLabel = (raw) => (/^(born|dob|date of birth)$/i.test(raw.trim()) ? 'Date of Birth' : titleCase(raw));

// "Rock climbing, chess (blitz, rapid), painting" -> three items. Commas inside brackets do not split.
const splitList = (text) => {
  const out = [];
  let depth = 0;
  let current = '';
  Array.from(String(text || '')).forEach((ch) => {
    if (ch === '(') depth += 1;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  });
  out.push(current);
  return out.map((s) => s.trim()).filter(Boolean);
};

// "Mar 2021 – Present" on two short lines, so the date column stays narrow and never splits in the middle of a date.
const datesLines = (text) => {
  if (!text) return null;
  const parts = String(text).split(/\s+[–-]\s+/);
  return parts.length === 2 ? <>{parts[0]} –<br />{parts[1]}</> : text;
};

// Lets an email or link wrap after "@" and "/" (instead of in the middle of a word) when it is too long for the line.
const withBreaks = (text) => String(text).split(/([@/])/).map((part, i) => (
  i % 2 === 1 ? <React.Fragment key={`b-${i}`}>{part}<wbr /></React.Fragment> : part
));

const CorporateLegacyTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, accentColor, sectionOrder, edit } = props;

  const accent = accentColor || DEFAULT_SIDEBAR;
  const sideBg = luminance(accent) > 0.1 ? tint(accent, -0.7) : accent; // dark enough for the gold and the light text
  const pageBg = tint(sideBg, -0.3);                                    // the main page is a darker shade of the sidebar

  /* -------------------------------- Headings -------------------------------- */
  // Every entry is a FLAT list of elements: no <section>, no wrapper divs, so the paginator can break between them.
  // Headings (and entry headers) are <h3>, which the paginator never leaves alone at the bottom of a page.
  const sideHeading = (key, text) => (
    <h3 key={`${key}-h`} className="flex items-center gap-3 mb-4 text-[11px] font-black uppercase" style={{ letterSpacing: '0.3em', color: WHITE }}>
      <span className="rounded-full shrink-0" style={{ width: 6, height: 6, backgroundColor: GOLD }} />
      {text}
    </h3>
  );
  const mainHeading = (key, text, icon) => (
    <h3 key={`${key}-h`} className="flex items-center gap-3 mb-4 text-[12px] font-black uppercase" style={{ letterSpacing: '0.3em', color: WHITE }}>
      <span className="shrink-0 rounded flex items-center justify-center" style={{ width: 24, height: 24, border: `1px solid ${BOX_EDGE}`, color: GOLD }}>
        <Icon name={icon} size={13} />
      </span>
      {text}
    </h3>
  );
  const sideGroup = (nodes) => padLast(nodes, 'mb-6');
  const mainGroup = (nodes) => padLast(nodes, 'mb-4');

  // Formatted (bold / italic / bullet) lines in this template's colours. Same atoms; the bullet becomes a gold diamond.
  // The gap under each line is a class (not inline style), because padLast() swaps the last line's mb-* for the group spacing.
  const richText = (text, keyPrefix, { size = 12, line = 1.7, color = MUTED, spacing = 'mb-2', style = {} } = {}) =>
    renderAchievements(text, keyPrefix).map((node) => {
      const className = `${stripMb(node.props.className)} ${spacing}`;
      const nodeStyle = { fontSize: size, lineHeight: line, color, ...style };
      const kids = node.props.children;
      if (node.type === 'div' && Array.isArray(kids) && kids.length === 2) {
        return React.cloneElement(
          node,
          { className, style: nodeStyle },
          <span key="marker" aria-hidden="true" className="shrink-0 select-none" style={{ color: GOLD, fontSize: 8, marginTop: 6 }}>◆</span>,
          kids[1],
        );
      }
      return React.cloneElement(node, { className, style: nodeStyle });
    });

  /* ------------------------------ MAIN: timeline rows ------------------------------ */
  // Every main row carries the vertical line as its left border, so the line stays unbroken from one row to the next.
  // That is why the gaps between rows are bottom PADDING (padding keeps the line; margin would break it).

  // Swaps the bottom padding of the LAST row of an entry, which carries the gap before the next entry.
  const endEntry = (nodes, pad = 'pb-6') => {
    const rows = nodes.filter(Boolean);
    return rows.map((node, i) => (i === rows.length - 1
      ? React.cloneElement(node, { className: `${String(node.props.className || '').replace(/(^|\s)pb-\S+/g, '')} ${pad}` })
      : node));
  };

  // The first row of an entry: the dates in their column, then the title, with a dot on the line.
  const entryHeader = ({ key, dates, title, filled }) => (
    <h3 key={key} className="flex relative pt-2 pb-1" style={TIMELINE}>
      <span
        aria-hidden="true"
        className="absolute rounded-full"
        style={filled
          ? { left: -5, top: 14, width: 10, height: 10, backgroundColor: GOLD, boxShadow: '0 0 8px rgba(212, 175, 55, 0.6)' }
          : { left: -5, top: 14, width: 10, height: 10, backgroundColor: 'rgba(255, 255, 255, 0.2)', border: `2px solid ${pageBg}` }}
      />
      <span className="shrink-0 text-[12px] font-medium" style={{ width: DATE_COL, letterSpacing: '0.05em', color: DIM }}>{datesLines(dates)}</span>
      <span className="flex-1 min-w-0 text-[15px] font-bold" style={{ letterSpacing: '0.025em', color: WHITE }}>{title}</span>
    </h3>
  );

  // A later row: an empty date column, then the content.
  const entryRow = (key, content, pad = 'pb-2') => (
    <div key={key} className={`flex relative ${pad}`} style={TIMELINE}>
      <span className="shrink-0" style={{ width: DATE_COL }} />
      <div className="flex-1 min-w-0">{content}</div>
    </div>
  );

  // Paragraphs and bullets, lined up with the title text (the date column is blank padding on their left).
  const entryText = (text, keyPrefix) => richText(text, keyPrefix, {
    spacing: 'pb-2',
    style: { ...TIMELINE, paddingLeft: TIMELINE.paddingLeft + DATE_COL },
  });

  const projectItems = (projects?.items || []).filter((p) => p.title || p.description);
  const referenceItems = (references?.items || []).filter((r) => r.name);
  const certificateItems = (certificates?.items || []).filter((c) => c.name || c.issuer);

  const mainMap = {
    experience: jobs.length > 0 ? mainGroup([
      mainHeading('experience', 'Experience', 'user'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(', ');
        // Job title first when there is one; otherwise the employer takes the bold position.
        const hasTitle = Boolean(job.title);
        return endEntry([
          entryHeader({ key: `job-${job.id}-h`, dates: jobDates(job), title: job.title || job.employer, filled: true }),
          (hasTitle ? (job.employer || place) : place) && entryRow(
            `job-${job.id}-company`,
            <p className="text-[13px] font-medium" style={{ color: hasTitle ? GOLD : DIM }}>
              {hasTitle ? job.employer : place}
              {hasTitle && place && <span className="font-light ml-1" style={{ color: DIM }}>• {place}</span>}
            </p>,
          ),
          ...entryText(job.achievements, `job-${job.id}-ach`),
        ]);
      }),
    ]) : [],
    education: educations.length > 0 ? mainGroup([
      mainHeading('education', 'Education', 'cap'),
      ...educations.flatMap((ed) => {
        const degree = [ed.degree, ed.field].filter(Boolean).join(', ');
        const school = degree ? ed.institution : '';
        return endEntry([
          entryHeader({ key: `education-${ed.id}-h`, dates: ed.date, title: degree || ed.institution, filled: false }),
          (school || ed.location) && entryRow(
            `education-${ed.id}-school`,
            <p className="text-[13px] font-medium" style={{ color: GOLD }}>
              {school}
              {ed.location && <span className="font-light ml-1" style={{ color: DIM }}>{school ? '• ' : ''}{ed.location}</span>}
            </p>,
          ),
          ...entryText(ed.achievements, `education-${ed.id}-ach`),
        ]);
      }),
    ]) : [],
    skills: namedSkills.length > 0 ? mainGroup([
      mainHeading('skills', 'Skills', 'sparkles'),
      ...namedSkills.map((s, i) => {
        const rating = skillRating(s);
        const label = rating ? getSkillLevelLabel(rating) : '';
        return (
          <div key={`skill-${s.id || i}`} className="flex items-center relative pb-4" style={TIMELINE}>
            <div className="shrink-0 text-[13px] font-medium" style={{ width: NAME_COL, letterSpacing: '0.025em', color: TEXT }}>{s.text}</div>
            {rating > 0 && (
              <div className="flex-1 min-w-0 flex items-center gap-4">
                <div className="flex-1 relative overflow-hidden rounded" style={{ height: 2, backgroundColor: LINE }}>
                  <div className="absolute top-0 left-0 h-full" style={{ width: `${(rating / 5) * 100}%`, backgroundImage: `linear-gradient(to right, rgba(212, 175, 55, 0.5), ${GOLD})` }} />
                </div>
                <span className="text-[11px] font-medium text-right shrink-0" style={{ width: 68, color: DIM }}>{label}</span>
              </div>
            )}
          </div>
        );
      }),
    ]) : [],
    projects: projects?.enabled && projectItems.length > 0 ? mainGroup([
      mainHeading('projects', 'Projects', 'code'),
      ...projectItems.flatMap((p) => endEntry([
        entryHeader({ key: `project-${p.id}-h`, dates: '', title: p.title || p.link, filled: false }),
        p.title && p.link && entryRow(`project-${p.id}-link`, <p className="text-[12px] break-all" style={{ color: DIM }}>{p.link}</p>),
        ...entryText(p.description, `project-${p.id}-desc`),
      ])),
    ]) : [],
    certificates: certificateItems.length > 0 && certificates?.enabled ? mainGroup([
      mainHeading('certificates', 'Certifications', 'badge'),
      ...certificateItems.flatMap((c) => endEntry([
        entryHeader({ key: `certificate-${c.id}-h`, dates: c.date ? formatRange(c.date) : '', title: c.name || c.issuer, filled: false }),
        c.name && c.issuer && entryRow(`certificate-${c.id}-issuer`, <p className="text-[13px] font-medium" style={{ color: GOLD }}>{c.issuer}</p>, 'pb-1'),
        c.link && entryRow(`certificate-${c.id}-link`, <p className="text-[12px] break-all" style={{ color: DIM }}>{c.link}</p>),
        ...entryText(c.description, `certificate-${c.id}-desc`),
      ])),
    ]) : [],
    references: references?.enabled && (references.availableUponRequest || referenceItems.length > 0) ? mainGroup([
      mainHeading('references', 'References', 'users'),
      ...(references.availableUponRequest
        ? endEntry([entryRow('references-note', <p className="text-[13px] font-light" style={{ color: MUTED }}>Available upon request.</p>)], 'pb-2')
        : referenceItems.flatMap((r) => endEntry([
          entryHeader({ key: `reference-${r.id}-h`, dates: '', title: r.name, filled: false }),
          r.relationship && entryRow(`reference-${r.id}-role`, <p className="text-[13px] font-medium" style={{ color: GOLD }}>{r.relationship}</p>, 'pb-1'),
          r.contact && entryRow(`reference-${r.id}-contact`, <p className="text-[13px] font-light break-words" style={{ color: MUTED }}>{r.contact}</p>),
        ]))),
    ]) : [],
  };

  /* ------------------------------- SIDEBAR column ------------------------------- */
  const languageItems = (languages?.items || []).filter((l) => l.name);
  const hasLanguages = Boolean(languages?.enabled && languageItems.length > 0);
  const hasHobbies = Boolean(hobbies?.enabled && hobbies.text && String(hobbies.text).trim());
  const hobbyItems = hasHobbies ? parseBlocks(hobbies.text).flatMap((block) => splitList(block.text)) : [];

  const sideMap = {
    summary: summary ? sideGroup([
      sideHeading('summary', 'About Me'),
      ...richText(summary, 'summary', { line: 1.8 }),
    ]) : [],
    languages: hasLanguages ? sideGroup([
      sideHeading('languages', 'Languages'),
      ...languageItems.map((l, i) => {
        const { label } = languageLevelInfo(l);
        return (
          <div key={`language-${l.id || i}`} className="flex justify-between items-baseline gap-2 mb-3">
            <span className="text-[12px] font-medium" style={{ letterSpacing: '0.025em', color: TEXT }}>{l.name}</span>
            {label && <span className="text-[10px] uppercase text-right" style={{ letterSpacing: '0.1em', color: DIM }}>{label}</span>}
          </div>
        );
      }),
    ]) : [],
    hobbies: hobbyItems.length > 0 ? sideGroup([
      sideHeading('hobbies', 'Interests'),
      ...hobbyItems.map((item, i) => (
        <div key={`hobby-${i}`} className="flex items-center gap-4 text-[12px] font-light mb-3" style={{ letterSpacing: '0.025em', color: MUTED }}>
          <span className="rounded-full shrink-0" style={{ width: 4, height: 4, backgroundColor: 'rgba(212, 175, 55, 0.5)' }} />
          <span className="min-w-0 break-words">{renderInline(item, `hobby-${i}`)}</span>
        </div>
      )),
    ]) : [],
  };

  // Photo, name and profession open the sidebar. Contact and personal details follow the "About Me" text, as in the original.
  const displayName = (fullName || 'Your Name').trim();
  const nameParts = displayName.split(/\s+/);
  // The sidebar is narrow, so a long name gets a smaller size instead of breaking in the middle of a word.
  const longestWord = Math.max(...displayName.split(/[\s-]+/).map((w) => w.length), 1);
  const nameSize = Math.max(16, Math.min(28, Math.floor(185 / (0.86 * longestWord))));
  const professionParts = (personal?.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

  const photoBlocks = personal?.photo ? [
    <div key="side-photo" className="flex justify-center mb-6">
      <div className="relative">
        {/* The glow is a soft radial gradient, which the PDF export draws the same way as the screen. */}
        <div
          aria-hidden="true"
          className="absolute rounded-full"
          style={{ top: -16, right: -16, bottom: -16, left: -16, backgroundImage: 'radial-gradient(circle, rgba(212,175,55,0.22) 0%, rgba(212,175,55,0.08) 55%, rgba(212,175,55,0) 72%)' }}
        />
        <div className="relative">
          <ResumePhoto src={personal.photo} style={personal.photoStyle} borderColor={GOLD_RING} />
        </div>
      </div>
    </div>,
  ] : [];

  const nameBlocks = [
    <h1 key="side-name" className="font-serif uppercase text-center break-words mb-4" style={{ fontSize: nameSize, lineHeight: 1.25, letterSpacing: '0.1em', fontWeight: 300, color: WHITE }}>
      {nameParts.map((word, i) => (
        <React.Fragment key={`name-${i}`}>
          {i > 0 && ' '}
          {i === nameParts.length - 1 && nameParts.length > 1
            ? <span style={{ color: GOLD, fontWeight: 600 }}>{word}</span>
            : word}
        </React.Fragment>
      ))}
    </h1>,
    professionParts.length > 0 && (
      <p key="side-profession" className="text-[11px] font-bold text-center uppercase pb-6" style={{ letterSpacing: '0.4em', color: DIM, borderBottom: `1px solid ${LINE}` }}>
        {professionParts.join(' | ')}
      </p>
    ),
  ].filter(Boolean);

  const lines = (contactList || []).filter((line) => typeof line === 'string' && line.trim());
  const detailLines = lines.filter((line) => DETAIL_LINE.test(line.trim()));
  const contactLines = lines.filter((line) => !DETAIL_LINE.test(line.trim()));

  // A resume has one location, so only the first address-like line gets the pin; any later one gets a dot.
  const contactIcons = (() => {
    let pinUsed = false;
    return contactLines.map((line) => {
      const icon = contactIcon(line);
      if (icon !== 'pin') return icon;
      if (pinUsed) return 'dot';
      pinUsed = true;
      return 'pin';
    });
  })();

  const contactBlocks = contactLines.length > 0 ? [
    sideHeading('contact', 'Contact'),
    ...contactLines.map((line, i) => (
      <div key={`contact-${i}`} className="flex items-center gap-3 mb-3 text-[12px]">
        <span className="shrink-0 rounded-full flex items-center justify-center" style={{ width: 28, height: 28, border: `1px solid ${GOLD_EDGE}`, backgroundColor: GOLD_FILL, color: GOLD }}>
          <Icon name={contactIcons[i]} size={14} strokeWidth={1.5} />
        </span>
        <span className="min-w-0 break-words font-light" style={{ letterSpacing: '0.01em', color: MUTED }}>{withBreaks(line.replace(/^https?:\/\//i, ''))}</span>
      </div>
    )),
  ] : [];

  const detailBlocks = detailLines.length > 0 ? [
    sideHeading('details', 'Details'),
    ...detailLines.map((line, i) => {
      const m = line.trim().match(/^([^:]+):\s*(.+)$/);
      return (
        <div key={`detail-${i}`} className="mb-2.5">
          {m && <span className="block mb-0.5 text-[9px] font-bold uppercase" style={{ letterSpacing: '0.2em', color: GOLD }}>{detailLabel(m[1])}</span>}
          <span className="block text-[12px] font-light leading-snug" style={{ letterSpacing: '0.02em', color: MUTED }}>{m ? m[2] : line.trim()}</span>
        </div>
      );
    }),
  ] : [];

  const sideHead = [...photoBlocks, ...padLast(nameBlocks, 'mb-6')];
  const sideContact = [
    ...(contactBlocks.length > 0 ? sideGroup(contactBlocks) : []),
    ...(detailBlocks.length > 0 ? sideGroup(detailBlocks) : []),
  ];

  const mainKeys = sectionOrder.filter((key) => !SIDE_SECTIONS.includes(key));
  const sideKeys = sectionOrder.filter((key) => SIDE_SECTIONS.includes(key));
  // Contact goes right after "About Me" (or first, when there is no summary).
  const contactAt = sideKeys.includes('summary') ? sideKeys.indexOf('summary') + 1 : 0;
  const sideSection = (key) => markSection(edit, key, sideMap[key] || []);

  const mainBlocks = mainKeys.flatMap((key) => markSection(edit, key, mainMap[key] || []));
  const sideBlocks = [
    ...markSection(edit, 'personal', sideHead, false),
    ...sideKeys.slice(0, contactAt).flatMap(sideSection),
    ...markSection(edit, 'personal', sideContact, false),
    ...sideKeys.slice(contactAt).flatMap(sideSection),
  ];

  /* ------------------------------- Pagination ------------------------------- */
  // Each column is measured and split on its own; the page count is the larger of the two.
  const main = usePaginatedBlocks(mainBlocks, 1020);
  const side = usePaginatedBlocks(sideBlocks, 1020);
  const pageCount = Math.max(main.pages.length, side.pages.length);

  return (
    <>
      <div ref={main.measureContainerRef} className="absolute top-[-9999px] left-[-9999px] pointer-events-none font-sans" style={{ width: MAIN_W }}>
        {main.measureContent}
      </div>
      <div ref={side.measureContainerRef} className="absolute top-[-9999px] left-[-9999px] pointer-events-none font-sans" style={{ width: SIDE_CONTENT_W }}>
        {side.measureContent}
      </div>

      {Array.from({ length: pageCount }, (_, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pageCount}>
          <div className="relative flex w-full h-full text-left font-sans" style={{ color: TEXT, backgroundColor: pageBg }}>
            <div
              ref={index === 0 ? side.firstBodyRef : undefined}
              className="relative shrink-0 h-full overflow-hidden"
              style={{
                width: SIDEBAR_W,
                padding: `${SIDE_PAD.top}px ${SIDE_PAD.right}px ${SIDE_PAD.bottom}px ${SIDE_PAD.left}px`,
                backgroundColor: sideBg,
                borderRight: '1px solid rgba(255, 255, 255, 0.05)',
              }}
            >
              {side.pages[index]}
              {/* A soft fade into the page colour at the foot of the sidebar */}
              <div aria-hidden="true" className="absolute bottom-0 left-0 w-full pointer-events-none" style={{ height: 128, backgroundImage: `linear-gradient(to top, ${pageBg}, rgba(0, 0, 0, 0))`, opacity: 0.5 }} />
            </div>

            <div
              ref={index === 0 ? main.firstBodyRef : undefined}
              className="relative flex-1 min-w-0 h-full overflow-hidden"
              style={{ padding: `${MAIN_PAD.top}px ${MAIN_PAD.right}px ${MAIN_PAD.bottom}px ${MAIN_PAD.left}px` }}
            >
              {main.pages[index]}
              {isEmpty && index === 0 && (
                <p className="text-xs italic mt-10" style={{ color: DIM }}>Nothing entered yet — fill in a few steps to see them appear here.</p>
              )}
            </div>
          </div>
        </A4Page>
      ))}
    </>
  );
};

export default CorporateLegacyTemplate;
