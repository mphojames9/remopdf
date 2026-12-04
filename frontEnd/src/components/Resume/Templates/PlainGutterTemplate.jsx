import React from 'react';
import { parseBlocks, renderInline } from '../Sections/richText';
import { languageLevelInfo } from '../Sections/LanguageLevelSelect';
import { getSkillLevelLabel } from '../Sections/SkillsField';
import { formatRange } from '../Sections/dateFormat';
import ResumePhoto, { normalizePhotoStyle, PHOTO_SIZES } from '../Sections/ResumePhoto';
import {
  PAGE_HEIGHT_PX,
  DEFAULT_ACCENT,
  tint,
  jobDates,
  skillRating,
  usePaginatedBlocks,
  A4Page,
  padLast,
  editAttrs,
  markSection,
  SectionControls,
} from './templateShared';

/**
 * Cyber Matrix (id: cyber-matrix). A soft paper page with a deep plum ink and one accent colour (dusty rose by default).
 *
 *   page 1 header   a slightly tilted photo frame, the name (first name in plum, last name in the accent, light),
 *                   the profession over a short accent rule, and the contact lines in plum icon badges on the right
 *   under it        the Professional Summary, full width (page 1 only)
 *   left (58%)      Experience as a timeline, Projects, References
 *   right (42%)     Details (date of birth, nationality ...), Skills (bars), Education, Certificates, Languages, Hobbies
 *
 * Every section heading is a plum icon badge + title + a hairline that runs to the edge of the column.
 * The accent drives the last name, rules, timeline, bars, bullets, company names and labels. It is darkened a
 * little where it is used as TEXT on the pale page if the chosen colour would be hard to read there; the plum
 * stays fixed, like the near-black ink of the other templates.
 *
 * Both columns are FLAT lists of plain elements, measured and split into pages on their own (like the Sidebar
 * template), so either one simply continues on the next page. The columns sit under the header and summary, so
 * page 1 measures the room they really have. Entry heads are <h3>, which the paginator keeps together with the
 * line below them. The experience timeline line is drawn per element (padding, not margin, between them), so it
 * runs unbroken across lines and carries on across a page break.
 *
 * Register: id 'cyber-matrix' in Templates/index.js, DEFAULT_ACCENT (#BD707E), TEMPLATE_CARDS in TemplateThumbs.jsx
 * and in TemplateShowcase.jsx, SKILL_LEVEL_DISPLAY in templateSkillLevels.js. A missing accent key falls back
 * to FALLBACK_ACCENT.
 */

/* ------------------------------ Design tokens ------------------------------ */
const FALLBACK_ACCENT = '#BD707E';
const INK = '#341931'; // plum: names, titles, icon badges
const PAPER = '#FCF9F9';
const BODY = '#475569'; // body copy
const SLATE = '#64748B'; // dates, secondary lines
const BODY_FONT = `'Inter', 'Segoe UI', system-ui, -apple-system, Arial, sans-serif`;
const DISPLAY_FONT = `'Montserrat', 'Outfit', 'Inter', 'Segoe UI', system-ui, -apple-system, Arial, sans-serif`;

// Geometry (px). The hidden measuring boxes must be exactly as wide as the real column bodies.
const PAGE_PAD_X = 48;
const COLS_W = 794 - PAGE_PAD_X * 2; // 698
const MAIN_COL_W = 405; // 58%
const ASIDE_COL_W = COLS_W - MAIN_COL_W; // 293, 42%
const COL_PAD = 32; // space on each side of the divider
const MAIN_CONTENT_W = MAIN_COL_W - COL_PAD - 1; // right padding + 1px divider
const ASIDE_CONTENT_W = ASIDE_COL_W - COL_PAD;
const COLS_PAD_TOP = 48; // pages 2+; on page 1 the columns start right under the header / summary
const COLS_PAD_BOTTOM = 32; // the paginator keeps a further 48px clear above it for the page number
const MAX_HEIGHT = PAGE_HEIGHT_PX - COLS_PAD_TOP - COLS_PAD_BOTTOM; // pages 2+; page 1 is measured for real
const CONTACT_W = 240; // contact block incl. its left rule and padding
const HEADER_GAP = 24;

// Which sections live in which column. Summary is the full-width band under the header.
const MAIN_KEYS = ['experience', 'projects', 'references'];
const ASIDE_KEYS = ['skills', 'education', 'certificates', 'languages', 'hobbies'];

/* ------------------------------ Colour helpers ----------------------------- */
const rgbOf = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const alpha = (hex, a) => {
  const c = rgbOf(hex);
  return c ? `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${a})` : hex;
};

const luminance = (hex) => {
  const c = rgbOf(hex);
  if (!c) return 0;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// The accent, darkened step by step until it reaches `min`:1 contrast on the page. A colour that already reads
// well is returned untouched.
const readableOn = (hex, background, min) => {
  if (!rgbOf(hex)) return hex;
  for (let step = 0; step <= 10; step += 1) {
    const candidate = tint(hex, -step * 0.1);
    if (contrast(candidate, background) >= min) return candidate;
  }
  return tint(hex, -1);
};

/* ------------------------------ Contact lines ------------------------------ */
// The builder hands over one flat list of strings. Personal details ("Born: ...", "Nationality: ...") become
// label / value pairs under DETAILS; everything else is a contact line with an icon.
const DETAIL_RULES = [
  [/^(born|date of birth|dob)\s*:/i, 'Date of Birth'],
  [/^(nationality|citizenship)\s*:/i, 'Nationality'],
  [/^(gender|sex)\s*:/i, 'Gender'],
  [/^(marital status|civil status)\s*:/i, 'Marital Status'],
  [/^(driver'?s?|driving)\s+licen[cs]e\b/i, 'License'],
];

const parseDetail = (line) => {
  const text = String(line).trim();
  const rule = DETAIL_RULES.find(([re]) => re.test(text));
  if (!rule) return null;
  const m = /^[^:]+:\s*(.+)$/.exec(text);
  return { label: rule[1], value: m ? m[1].trim() : 'Yes' };
};

// An email typed without its "@" (e.g. "name9gmail.com") still gets the mail icon.
const MAIL_HOST = /^(?!www\.)[^\s@/]+(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|proton|protonmail)\.(com|me|co\.za|co\.uk)$/;

const contactKind = (raw) => {
  const s = String(raw).trim().toLowerCase();
  const m = s.match(/^([a-z][a-z ./&-]{1,28}):(?!\/\/)\s*/); // a leading "Label:" (not the "https:" of a URL)
  const label = m ? m[1] : '';
  const value = m ? s.slice(m[0].length) : s;

  if (s.includes('linkedin')) return 'linkedin';
  if (s.includes('github')) return 'link';
  if (value.includes('@') || /e-?mail/.test(label) || MAIL_HOST.test(value)) return 'mail';
  if (/^(tel|telephone|phone|mobile|cell|whatsapp|fax)\b/.test(label) || /^[+()\d\s.-]{7,}$/.test(value)) return 'phone';
  if (/web|site|portfolio|url|link/.test(label) || /(https?:\/\/|www\.|\.(com|dev|io|net|org|me|site|co|app)\b)/.test(value)) return 'globe';
  if (/address|location|city|based|residen/.test(label)
    || /\d+\s+.*\b(street|st|road|rd|avenue|ave|drive|dr|lane|ln|blvd|boulevard|close|crescent|way)\b/.test(value)
    || /\bp\.?o\.?\s*box\b/.test(value)
    || value.includes(',')) return 'pin';
  return 'dot';
};

// A resume has one location: only the first address-like line gets the pin, any later one a neutral dot.
const resolveContactKinds = (lines) => {
  let pinSeen = false;
  return lines.map(contactKind).map((kind) => {
    if (kind !== 'pin') return kind;
    if (pinSeen) return 'dot';
    pinSeen = true;
    return 'pin';
  });
};

// The header lists contact lines in this order, whatever order they were entered in.
const KIND_ORDER = ['phone', 'mail', 'pin', 'globe', 'linkedin', 'link', 'dot'];

/* ---------------------------------- Icons ---------------------------------- */
const GLYPHS = {
  phone: [
    'M20 15.5c-1.2 0-2.4-.2-3.6-.6-.3-.1-.7 0-1 .2l-2.2 2.2c-2.8-1.4-5.1-3.8-6.6-6.6l2.2-2.2c.3-.3.4-.7.2-1-.4-1.2-.6-2.4-.6-3.6 0-.6-.4-1-1-1H4c-.6 0-1 .4-1 1 0 9.4 7.6 17 17 17 .6 0 1-.4 1-1v-3.5c0-.6-.4-1-1-1zM19 12h2a9 9 0 00-9-9v2c3.9 0 7.1 3.2 7.1 7.1z',
    'M15 12h2c0-2.8-2.2-5-5-5v2c1.7 0 3 1.3 3 3z',
  ],
  mail: ['M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z'],
  pin: ['M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5c-1.4 0-2.5-1.1-2.5-2.5s1.1-2.5 2.5-2.5 2.5 1.1 2.5 2.5-1.1 2.5-2.5 2.5z'],
  globe: ['M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z'],
  linkedin: ['M19 3a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h14m-.5 15.5v-5.3a3.26 3.26 0 00-3.26-3.26c-.85 0-1.84.52-2.32 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 011.4 1.4v4.93h2.79M6.88 8.56a1.68 1.68 0 001.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 00-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z'],
  link: ['M10.586 13.414a1 1 0 01-1.414 0 4 4 0 010-5.656l2.828-2.829a4 4 0 015.656 5.656l-1.414 1.414a1 1 0 11-1.414-1.414l1.414-1.414a2 2 0 10-2.828-2.828l-2.828 2.828a2 2 0 000 2.828 1 1 0 010 1.414zm2.828-2.828a1 1 0 011.414 0 4 4 0 010 5.656l-2.828 2.829a4 4 0 01-5.656-5.656l1.414-1.414a1 1 0 111.414 1.414l-1.414 1.414a2 2 0 102.828 2.828l2.828-2.828a2 2 0 000-2.828 1 1 0 010-1.414z'],
  dot: ['M12 8a4 4 0 100 8 4 4 0 000-8z'],
  user: ['M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z'],
  briefcase: ['M20 6h-4V4c0-1.11-.89-2-2-2h-4c-1.11 0-2 .89-2 2v2H4c-1.11 0-1.99.89-1.99 2L2 19c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V8c0-1.11-.89-2-2-2zm-6 0h-4V4h4v2z'],
  check: ['M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-9 14l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z'],
  people: ['M16.5 12c1.38 0 2.49-1.12 2.49-2.5S17.88 7 16.5 7C15.12 7 14 8.12 14 9.5s1.12 2.5 2.5 2.5zM9 11c1.66 0 2.99-1.34 2.99-3S10.66 5 9 5C7.34 5 6 6.34 6 8s1.34 3 3 3zm7.5 3c-1.83 0-5.5.92-5.5 2.75V19h11v-2.25c0-1.83-3.67-2.75-5.5-2.75zM9 13c-2.33 0-7 1.17-7 3.5V19h7v-2.25c0-.85.33-2.34 2.37-3.47C10.5 13.1 9.7 13 9 13z'],
  code: ['M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z'],
  cap: ['M12 3L1 9l11 6 9-4.91V17h2V9L12 3zm6.83 6L12 12.8 5.17 9 12 5.28 18.83 9z'],
  shield: ['M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z'],
  language: ['M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm6.93 6h-2.95c-.32-1.25-.78-2.45-1.38-3.56 1.84.63 3.37 1.91 4.33 3.56zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2 0 .68.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56-1.84-.63-3.37-1.9-4.33-3.56zm2.95-8H5.08c1.96-1.66 3.49-2.93 5.33-3.56C9.81 5.55 9.35 6.75 9.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2 0-.68.07-1.35.16-2h4.68c.09.65.16 1.32.16 2 0 .68-.07 1.34-.16 2zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95c-.96 1.65-2.49 2.93-4.33 3.56zM16.36 14c.08-.66.14-1.32.14-2 0-.68-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z'],
  heart: ['M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'],
};

const Glyph = ({ name, size }) => (
  <svg aria-hidden="true" width={size} height={size} fill="currentColor" viewBox="0 0 24 24">
    {(GLYPHS[name] || GLYPHS.dot).map((d, i) => <path key={i} d={d} />)}
  </svg>
);

// The small plum rounded square that carries an icon (section headings and contact lines).
const Badge = ({ name, box, icon }) => (
  <span
    aria-hidden="true"
    className="flex shrink-0 items-center justify-center rounded text-white shadow-sm"
    style={{ width: box, height: box, backgroundColor: INK }}
  >
    <Glyph name={name} size={icon} />
  </span>
);

const chunk = (list, n) => list.reduce((rows, item, i) => {
  if (i % n === 0) rows.push([]);
  rows[rows.length - 1].push(item);
  return rows;
}, []);

/* -------------------------------- Template -------------------------------- */
const CyberMatrixTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;
  const personal = props.personal || {};
  const accent = props.accentColor || DEFAULT_ACCENT['cyber-matrix'] || FALLBACK_ACCENT;
  const accentText = readableOn(accent, PAPER, 3); // accent used as text on the pale page
  const lineSoft = alpha(accent, 0.3); // timeline, contact rule
  const order = Array.isArray(sectionOrder) ? sectionOrder : [];

  /* ------------------------------- Shared bits ------------------------------ */
  // Heading atom: icon badge, title, hairline to the edge of the column. An <h3>, so the paginator keeps it with
  // the line below it. In edit mode the pencil / bin (added by markSection) sit on the hairline.
  const sectionHeading = (key, title, glyph) => (
    <h3 key={`${key}-h`} className="mb-4 flex items-center gap-3">
      <Badge name={glyph} box={28} icon={15} />
      <span className="uppercase" style={{ fontFamily: DISPLAY_FONT, fontSize: 14, fontWeight: 700, letterSpacing: '0.1em', color: INK }}>{title}</span>
      <span aria-hidden="true" className="flex-1" style={{ borderBottom: `1px solid ${alpha(accent, 0.4)}` }} />
    </h3>
  );

  // Formatted lines (bold / italic / "- " bullets). `indent` is the left padding in px; `bullet` draws the › mark.
  const textLines = (text, keyPrefix, { size = 11, indent = 0, color = BODY, gap = 'pb-1' } = {}) => parseBlocks(text).map((block, i) => {
    const key = `${keyPrefix}-${i}`;
    const style = { fontSize: size, lineHeight: 1.6, color, paddingLeft: indent };
    return block.bullet ? (
      <div key={key} className={`relative ${gap}`} style={{ ...style, paddingLeft: indent + 14 }}>
        <span aria-hidden="true" className="absolute font-bold" style={{ left: indent, top: 0, fontSize: 14, lineHeight: 1, color: accentText }}>›</span>
        <div className="break-words">{renderInline(block.text, key)}</div>
      </div>
    ) : (
      <p key={key} className={`break-words ${gap}`} style={style}>{renderInline(block.text, key)}</p>
    );
  });

  /* ------------------------------ Left column ------------------------------- */
  const projectItems = (projects?.items || []).filter((p) => p.title || p.description);
  const referenceItems = (references?.items || []).filter((r) => r.name);

  // Experience is a timeline: a dot at each entry's head and a hairline down the left edge. Every element draws its
  // own piece of the line and the gaps between them are padding (inside the line), so it never breaks. The very
  // last element of the last entry has no line below it.
  const timelineLine = (key, top) => (
    <span key={key} aria-hidden="true" className="absolute" style={{ left: 9, top, bottom: 0, width: 1, backgroundColor: lineSoft }} />
  );

  const experienceBlocks = () => {
    if (jobs.length === 0) return [];
    const blocks = [sectionHeading('experience', 'Experience', 'briefcase')];
    jobs.forEach((job, ji) => {
      const lastJob = ji === jobs.length - 1;
      const lines = parseBlocks(job.achievements);
      const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(' · ');
      const dates = jobDates(job);
      blocks.push(
        <h3 key={`job-${job.id}-head`} className="relative pb-2 font-normal" style={{ paddingLeft: 24 }}>
          <span aria-hidden="true" className="absolute rounded-sm" style={{ left: 7, top: 6, width: 6, height: 6, backgroundColor: accent }} />
          {(lines.length > 0 || !lastJob) && timelineLine('line', 12)}
          <div className="flex items-start justify-between">
            <span className="min-w-0 break-words font-bold" style={{ fontSize: 13, lineHeight: 1.35, color: INK }}>{job.title || job.employer}</span>
            {dates && <span className="ml-2 shrink-0 font-semibold" style={{ fontSize: 10.5, color: SLATE }}>{dates}</span>}
          </div>
          {(job.title && job.employer) || place ? (
            <div className="break-words font-semibold" style={{ fontSize: 11.5, marginTop: 2, color: accentText }}>
              {job.title ? job.employer : ''}
              {place && <span className="font-medium" style={{ color: SLATE }}>{job.title && job.employer ? ' · ' : ''}{place}</span>}
            </div>
          ) : null}
        </h3>,
      );
      lines.forEach((block, i) => {
        const lastLine = i === lines.length - 1;
        const key = `job-${job.id}-ach-${i}`;
        const gap = lastLine ? (lastJob ? '' : 'pb-5') : 'pb-1.5';
        blocks.push(
          <div key={key} className={`relative ${gap}`} style={{ fontSize: 11, lineHeight: 1.6, color: BODY, paddingLeft: 40, paddingRight: 8 }}>
            {!(lastLine && lastJob) && timelineLine('line', 0)}
            {block.bullet && <span aria-hidden="true" className="absolute font-bold" style={{ left: 24, top: 0, fontSize: 14, lineHeight: 1, color: accentText }}>›</span>}
            <div className="break-words">{renderInline(block.text, key)}</div>
          </div>,
        );
      });
    });
    return padLast(blocks, 'mb-6');
  };

  const projectBlocks = () => (projects?.enabled && projectItems.length > 0 ? padLast([
    sectionHeading('projects', 'Projects', 'check'),
    ...projectItems.flatMap((p) => padLast([
      <h3 key={`project-${p.id}-head`} className="mb-1 flex items-start justify-between gap-2 font-normal" style={{ paddingLeft: 40, paddingRight: 8 }}>
        <span className="min-w-0 break-words font-bold" style={{ fontSize: 12, color: INK }}>{p.title || 'Project'}</span>
        {p.link && <span className="shrink-0 break-all font-semibold" style={{ fontSize: 10, color: SLATE }}>{p.link}</span>}
      </h3>,
      ...textLines(p.description, `project-${p.id}-desc`, { indent: 40, gap: 'pb-0.5' }).map((node) => React.cloneElement(node, { className: `${node.props.className} pr-2` })),
    ], 'mb-4')),
  ], 'mb-6') : []);

  const referenceCell = (r) => (
    <div key={`reference-${r.id ?? r.name}`} className="min-w-0" style={{ fontSize: 11, color: BODY }}>
      <p className="break-words font-bold" style={{ color: INK }}>{r.name}</p>
      {r.relationship && <p className="break-words font-semibold" style={{ marginTop: 2, color: accentText }}>{r.relationship}</p>}
      {r.contact && <p className="break-all italic" style={{ fontSize: 10.5, marginTop: 4, lineHeight: 1.35 }}>{r.contact}</p>}
    </div>
  );

  const referenceBlocks = () => (references?.enabled && (references.availableUponRequest || referenceItems.length > 0) ? padLast([
    sectionHeading('references', 'References', 'people'),
    ...(references.availableUponRequest
      ? [<p key="references-note" style={{ fontSize: 11, lineHeight: 1.5, paddingLeft: 40, color: BODY }}>Available upon request.</p>]
      : chunk(referenceItems, 2).map((pair, i) => (
        <div key={`reference-row-${i}`} className="mb-4 grid grid-cols-2 gap-4" style={{ paddingLeft: 40 }}>{pair.map(referenceCell)}</div>
      ))),
  ], 'mb-6') : []);

  const mainBuilders = { experience: experienceBlocks, projects: projectBlocks, references: referenceBlocks };
  const mainBlocks = order.filter((key) => MAIN_KEYS.includes(key)).flatMap((key) => markSection(edit, key, mainBuilders[key]()));

  /* ------------------------------ Right column ------------------------------ */
  const allLines = (contactList || []).filter((c) => typeof c === 'string' && c.trim());
  const details = [];
  const contacts = [];
  allLines.forEach((line) => {
    const d = parseDetail(line);
    if (d) details.push(d); else contacts.push(line);
  });
  const contactKinds = resolveContactKinds(contacts);
  const contactRows = contacts
    .map((text, i) => ({ text, kind: contactKinds[i], i }))
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.i - b.i);

  const detailBlocks = details.length > 0 ? padLast([
    sectionHeading('details', 'Details', 'user'),
    ...chunk(details, 2).map((pair, i) => (
      <div key={`detail-row-${i}`} className="mb-3 grid grid-cols-2 gap-3" style={{ paddingLeft: 8 }}>
        {pair.map((d) => (
          <div key={d.label} className="flex min-w-0 flex-col">
            <span className="font-bold uppercase" style={{ fontSize: 9, letterSpacing: '0.1em', color: accentText }}>{d.label}</span>
            <span className="break-words font-medium" style={{ fontSize: 11, marginTop: 2, color: BODY }}>{d.value}</span>
          </div>
        ))}
      </div>
    )),
  ], 'mb-5') : [];

  const skillBlocks = () => (namedSkills.length > 0 ? padLast([
    sectionHeading('skills', 'Skills', 'code'),
    ...namedSkills.map((s) => {
      const rating = skillRating(s);
      return (
        <div key={`skill-${s.id}`} className="mb-3.5 w-full" style={{ paddingLeft: 8 }} title={rating > 0 ? getSkillLevelLabel(rating) : undefined}>
          <div className="break-words font-semibold" style={{ fontSize: 11, color: INK, marginBottom: rating > 0 ? 6 : 0 }}>{s.text}</div>
          {rating > 0 && (
            <div className="w-full overflow-hidden rounded-full" style={{ height: 4, backgroundColor: alpha(accent, 0.2) }}>
              <div className="h-full rounded-full" style={{ width: `${(rating / 5) * 100}%`, backgroundColor: accent }} />
            </div>
          )}
        </div>
      );
    }),
  ], 'mb-6') : []);

  const educationBlocks = () => (educations.length > 0 ? padLast([
    sectionHeading('education', 'Education', 'cap'),
    ...educations.flatMap((ed) => {
      const degree = [ed.degree, ed.field].filter(Boolean).join(', ');
      const school = degree ? [ed.institution, ed.location].filter(Boolean).join(' · ') : ed.location;
      return padLast([
        <h3 key={`education-${ed.id}-head`} className="mb-1 font-normal" style={{ paddingLeft: 8 }}>
          <div className="break-words font-bold" style={{ fontSize: 12, lineHeight: 1.35, color: INK, marginBottom: 2 }}>{degree || ed.institution}</div>
          {(school || ed.date) && (
            <div className="flex items-start justify-between">
              <span className="min-w-0 break-words font-semibold" style={{ fontSize: 10.5, color: accentText }}>{school}</span>
              {ed.date && <span className="ml-2 shrink-0 text-right font-semibold" style={{ fontSize: 10, color: SLATE }}>{ed.date}</span>}
            </div>
          )}
        </h3>,
        ...textLines(ed.achievements, `education-${ed.id}-ach`, { size: 10.5, indent: 8, gap: 'pb-0.5' }),
      ], 'mb-3');
    }),
  ], 'mb-6') : []);

  const certificateItems = (certificates?.items || []).filter((c) => c.name || c.issuer);
  const certificateBlocks = () => (certificates?.enabled && certificateItems.length > 0 ? padLast([
    sectionHeading('certificates', 'Certifications', 'shield'),
    ...certificateItems.flatMap((c) => padLast([
      <h3 key={`certificate-${c.id}-head`} className="relative font-normal" style={{ paddingLeft: 16 }}>
        <span aria-hidden="true" className="absolute left-0 font-bold" style={{ top: 0, fontSize: 14, lineHeight: 1, color: accentText }}>›</span>
        <div className="break-words font-semibold" style={{ fontSize: 11, lineHeight: 1.3, color: INK }}>{c.name || c.issuer}</div>
        {((c.name && c.issuer) || c.date) && (
          <div className="flex items-start justify-between" style={{ marginTop: 2 }}>
            <span className="min-w-0 break-words font-medium" style={{ fontSize: 10, color: accentText }}>{c.name ? c.issuer : ''}</span>
            {c.date && <span className="ml-2 shrink-0 font-semibold" style={{ fontSize: 9, color: SLATE }}>{formatRange(c.date)}</span>}
          </div>
        )}
        {c.link && <div className="break-all" style={{ fontSize: 9.5, marginTop: 2, color: SLATE }}>{c.link}</div>}
      </h3>,
      ...textLines(c.description, `certificate-${c.id}-desc`, { size: 10.5, indent: 16, gap: 'pb-0.5' }).map((node) => React.cloneElement(node, { style: { ...node.props.style, marginTop: 2 } })),
    ], 'mb-3')),
  ], 'mb-6') : []);

  const languageItems = (languages?.items || []).filter((l) => l.name);
  const languageBlocks = () => (languages?.enabled && languageItems.length > 0 ? padLast([
    sectionHeading('languages', 'Languages', 'language'),
    ...languageItems.map((l) => {
      const { label } = languageLevelInfo(l);
      return (
        <div key={`language-${l.id ?? l.name}`} className="mb-2 flex items-center justify-between gap-2" style={{ paddingLeft: 8 }}>
          <span className="min-w-0 break-words font-bold" style={{ fontSize: 11, color: INK }}>{l.name}</span>
          {label && <span className="shrink-0 font-semibold" style={{ fontSize: 10, color: SLATE }}>{label}</span>}
        </div>
      );
    }),
  ], 'mb-6') : []);

  const hobbyLines = hobbies?.enabled && hobbies.text ? parseBlocks(hobbies.text) : [];
  const hobbyBlocks = () => (hobbyLines.length > 0 ? padLast([
    sectionHeading('hobbies', 'Hobbies', 'heart'),
    ...hobbyLines.map((b, i) => (
      <div key={`hobby-${i}`} className="relative mb-2" style={{ paddingLeft: 16, fontSize: 11, lineHeight: 1.5, color: BODY }}>
        <span aria-hidden="true" className="absolute left-0 font-bold" style={{ top: 0, fontSize: 14, lineHeight: 1, color: accentText }}>›</span>
        <div className="break-words font-medium">{renderInline(b.text, `hobby-${i}`)}</div>
      </div>
    )),
  ], 'mb-6') : []);

  const asideBuilders = { skills: skillBlocks, education: educationBlocks, certificates: certificateBlocks, languages: languageBlocks, hobbies: hobbyBlocks };
  const asideBlocks = [
    ...markSection(edit, 'personal', detailBlocks, false),
    ...order.filter((key) => ASIDE_KEYS.includes(key)).flatMap((key) => markSection(edit, key, asideBuilders[key]())),
  ];

  /* ------------------------------ Pagination ------------------------------- */
  // Each column is measured and split on its own; the page count is the larger of the two.
  const main = usePaginatedBlocks(mainBlocks, MAX_HEIGHT);
  const aside = usePaginatedBlocks(asideBlocks, MAX_HEIGHT);
  const pageCount = Math.max(main.pages.length, aside.pages.length);

  /* --------------------------------- Header -------------------------------- */
  const nameParts = (fullName || 'Your Name').trim().split(/\s+/);
  const lastName = nameParts.length > 1 ? nameParts.pop() : '';
  const firstName = nameParts.join(' ');

  // Size the name so the longest word fits the room beside the photo and the contact block.
  const photoLook = normalizePhotoStyle(personal.photoStyle);
  const photoPx = (PHOTO_SIZES.find((s) => s.value === photoLook.size) || PHOTO_SIZES[1]).px;
  const photoBox = personal.photo ? photoPx + 12 + 32 : 0; // frame (4px padding + 2px border each side) + the 32px gap to the name
  const hasContact = contactRows.length > 0;
  const nameRoom = COLS_W - photoBox - (hasContact ? CONTACT_W + HEADER_GAP : 0);
  const longestWord = Math.max(1, ...`${firstName} ${lastName}`.split(/[\s-]+/).map((w) => w.length));
  const nameSize = Math.max(24, Math.min(52, Math.floor(nameRoom / (longestWord * 0.98))));
  const professionParts = String(personal.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

  const headerBlock = (
    <header {...editAttrs(edit, 'personal')} className="flex w-full shrink-0 items-center justify-between" style={{ gap: HEADER_GAP, padding: `${PAGE_PAD_X}px ${PAGE_PAD_X}px 24px` }}>
      <div className="flex min-w-0 flex-1 items-center" style={{ gap: 32 }}>
        {personal.photo && (
          <div className="shrink-0 rounded-lg bg-white shadow-sm" style={{ padding: 4, border: `2px solid ${accent}`, transform: 'rotate(3deg)' }}>
            <div style={{ transform: 'rotate(-3deg)' }}>
              <ResumePhoto src={personal.photo} style={personal.photoStyle} borderColor={accent} />
            </div>
          </div>
        )}
        <div className="flex min-w-0 flex-col justify-center">
          <h1 className="break-words uppercase" style={{ fontFamily: DISPLAY_FONT, fontSize: nameSize, fontWeight: 700, lineHeight: 1.1, letterSpacing: '0.05em', color: INK }}>
            {firstName}
            {lastName && <> <span style={{ color: accentText, fontWeight: 300 }}>{lastName}</span></>}
          </h1>
          {professionParts.length > 0 && (
            <div className="flex flex-col" style={{ marginTop: 4, gap: 8 }}>
              <p className="break-words font-bold uppercase" style={{ fontSize: 14, lineHeight: 1.5, letterSpacing: '0.25em', color: INK }}>
                {/* "A | B | C": each part stays in one piece and the bar closes the part before it, so a long list wraps between parts. */}
                {professionParts.map((part, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && ' '}
                    <span className="inline-block">
                      {part}
                      {i < professionParts.length - 1 && <span style={{ color: accentText, marginLeft: 8 }}>|</span>}
                    </span>
                  </React.Fragment>
                ))}
              </p>
              <div aria-hidden="true" style={{ width: 64, height: 2, backgroundColor: accent }} />
            </div>
          )}
        </div>
      </div>

      {hasContact && (
        <div className="flex shrink-0 flex-col" style={{ width: CONTACT_W, gap: 10, paddingLeft: 24, borderLeft: `2px solid ${lineSoft}` }}>
          {contactRows.map(({ text, kind, i }) => (
            <div key={`contact-${i}`} className="flex items-center gap-3">
              <Badge name={kind} box={20} icon={12} />
              <span className="min-w-0 font-medium [overflow-wrap:anywhere]" style={{ fontSize: 11, lineHeight: 1.35, color: INK }}>{text}</span>
            </div>
          ))}
        </div>
      )}
    </header>
  );

  // The summary text is passed in even when the user removed the section, so the section order decides.
  const summaryLines = summary && order.includes('summary') ? parseBlocks(summary) : [];
  const summaryBlock = summaryLines.length > 0 ? (
    <section {...editAttrs(edit, 'summary')} className="w-full shrink-0" style={{ padding: `0 ${PAGE_PAD_X}px`, marginBottom: 20 }}>
      <div className="relative mb-3 flex items-center gap-3">
        <Badge name="user" box={28} icon={16} />
        <h2 className="uppercase" style={{ fontFamily: DISPLAY_FONT, fontSize: 14, fontWeight: 700, letterSpacing: '0.1em', color: INK }}>Professional Summary</h2>
        <span aria-hidden="true" className="flex-1" style={{ borderBottom: `1px solid ${alpha(accent, 0.4)}` }} />
        {edit && edit.enabled && <SectionControls label="Summary" onEdit={() => edit.onEdit('summary')} onRemove={() => edit.onRemove('summary')} />}
      </div>
      <div style={{ paddingLeft: 40, paddingRight: 8 }}>
        {summaryLines.map((block, i) => {
          const key = `summary-${i}`;
          const style = { fontSize: 11.5, lineHeight: 1.8, color: BODY };
          return block.bullet ? (
            <div key={key} className="relative" style={{ ...style, paddingLeft: 14 }}>
              <span aria-hidden="true" className="absolute left-0 font-bold" style={{ top: 3, fontSize: 14, lineHeight: 1, color: accentText }}>›</span>
              <div className="break-words">{renderInline(block.text, key)}</div>
            </div>
          ) : (
            <p key={key} className="break-words" style={style}>{renderInline(block.text, key)}</p>
          );
        })}
      </div>
    </section>
  ) : null;

  return (
    <>
      {/* Hidden copies of every block, as wide as the real column bodies. Plain block containers, like the real bodies. */}
      <div ref={main.measureContainerRef} className="pointer-events-none absolute" style={{ top: -9999, left: -9999, width: MAIN_CONTENT_W, fontFamily: BODY_FONT, lineHeight: 1.5 }}>
        {main.measureContent}
      </div>
      <div ref={aside.measureContainerRef} className="pointer-events-none absolute" style={{ top: -9999, left: -9999, width: ASIDE_CONTENT_W, fontFamily: BODY_FONT, lineHeight: 1.5 }}>
        {aside.measureContent}
      </div>

      {Array.from({ length: pageCount }, (_, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pageCount}>
          <div className="relative flex h-full w-full flex-col text-left" style={{ fontFamily: BODY_FONT, lineHeight: 1.5, color: BODY, backgroundColor: PAPER, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}>
            {index === 0 && headerBlock}
            {index === 0 && summaryBlock}

            <div className="flex min-h-0 flex-1" style={{ padding: `${index === 0 ? 0 : COLS_PAD_TOP}px ${PAGE_PAD_X}px ${COLS_PAD_BOTTOM}px` }}>
              <div
                ref={index === 0 ? main.firstBodyRef : undefined}
                className="shrink-0 overflow-hidden"
                style={{ width: MAIN_COL_W, paddingRight: COL_PAD, borderRight: `1px solid ${alpha(accent, 0.2)}` }}
              >
                {main.pages[index]}
                {isEmpty && index === 0 && (
                  <p className="text-xs italic text-slate-400">Nothing entered yet — fill in a few steps to see them appear here.</p>
                )}
              </div>
              <div
                ref={index === 0 ? aside.firstBodyRef : undefined}
                className="shrink-0 overflow-hidden"
                style={{ width: ASIDE_COL_W, paddingLeft: COL_PAD }}
              >
                {aside.pages[index]}
              </div>
            </div>
          </div>
        </A4Page>
      ))}
    </>
  );
};

export default CyberMatrixTemplate;
