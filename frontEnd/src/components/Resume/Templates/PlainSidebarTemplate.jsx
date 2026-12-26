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
// BORDEAUX ELITE: a deep bordeaux sidebar with gold details, and a cream main page with dashed rules.
//  - TWO columns. Sidebar: photo, contact, personal details, expertise (skills), languages, interests.
//    Main: name and profession, then summary, experience, projects, education, certifications, references.
//  - the accent colour picked in the builder is the SIDEBAR colour (default deep bordeaux). The rose used for dates,
//    locations and rules is worked out from it, so a different accent gives a matching set of colours.
//    The gold details stay fixed (GOLD below).
//  - skills are a thin gold bar (no words); a skill with no level shows its name only
//  - each column is measured and split into pages on its own, so a long column simply continues on the next page
// Change the tokens below first; then the blocks further down.
const DEFAULT_SIDEBAR = '#2A141A'; // used only if no accent colour is passed in
const GOLD = '#D4AF37';            // sidebar headings, bullets, skill bars
const CREAM = '#FDFBF7';           // main page background
const RULE = '#E5E0D8';            // dashed rules and the line under the name
const SIDE_TEXT = '#F3EFEA';       // sidebar text
const BODY = '#5A5A5A';            // main paragraphs and bullets
const BODY_DARK = '#4A4A4A';       // summary and company names
const SIDEBAR_W = 262;             // px, the whole sidebar (33% of the page), border included
const SIDE_BORDER = 4;             // px, the rose line on the right of the sidebar
const SIDE_PAD = 32;               // px, padding inside the sidebar
const MAIN_PAD = 40;               // px, padding inside the main column
const SIDE_CONTENT_W = SIDEBAR_W - SIDE_PAD * 2 - SIDE_BORDER; // px -> 194. The hidden measuring boxes must match the real columns.
const MAIN_W = 794 - SIDEBAR_W - MAIN_PAD * 2;                 // px -> 452

// These sections live in the sidebar. Every other section goes in the main column.
const SIDE_SECTIONS = ['skills', 'languages', 'hobbies'];

/* --------------------------------- Colours -------------------------------- */
const parseHex = (hex) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};

// 0 (black) to 1 (white). The gold and the light text need a dark sidebar, so a bright accent is darkened.
const luminance = (hex) => {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => v / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};

const rgbToHsl = ([r, g, b]) => {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
};

const hslToHex = (h, s, l) => {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rgb;
  if (h < 60) rgb = [c, x, 0];
  else if (h < 120) rgb = [x, c, 0];
  else if (h < 180) rgb = [0, c, x];
  else if (h < 240) rgb = [0, x, c];
  else if (h < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return `#${rgb.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`;
};

// The same hue as the sidebar at a chosen lightness: the "rose" of a bordeaux, the "sky" of a navy, and so on.
const sameHue = (hex, lightness) => {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const [h, s] = rgbToHsl(rgb);
  return hslToHex(h, Math.min(0.45, s + 0.05), lightness);
};

const withAlpha = (hex, alpha) => {
  const rgb = parseHex(hex);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : hex;
};

/* ---------------------------------- Icons --------------------------------- */
const ICON_PATHS = {
  mail: ['M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75'],
  phone: ['M10.5 1.5H8.25A2.25 2.25 0 006 3.75v16.5a2.25 2.25 0 002.25 2.25h7.5A2.25 2.25 0 0018 20.25V3.75a2.25 2.25 0 00-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3'],
  pin: ['M15 10.5a3 3 0 11-6 0 3 3 0 016 0z', 'M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z'],
  globe: ['M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-3.6-9m3.6 9a9 9 0 003.6-9m-3.6-9a9 9 0 00-3.6 9m3.6-9a9 9 0 013.6 9'],
  link: ['M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244'],
  dot: [],
  briefcase: ['M20.25 14.15v4.25c0 1.094-.787 2.036-1.872 2.18-2.087.277-4.216.42-6.378.42s-4.291-.143-6.378-.42c-1.085-.144-1.872-1.086-1.872-2.18v-4.25m16.5 0a2.18 2.18 0 00.75-1.661V8.706c0-1.081-.768-2.015-1.837-2.175a48.114 48.114 0 00-3.413-.387m4.5 8.006c-.194.165-.42.295-.673.38A23.978 23.978 0 0112 15.75c-2.648 0-5.195-.429-7.577-1.22a2.016 2.016 0 01-.673-.38m0 0A2.18 2.18 0 013 12.489V8.706c0-1.081.768-2.015 1.837-2.175a48.111 48.111 0 013.413-.387m7.5 0V5.25A2.25 2.25 0 0013.5 3h-3a2.25 2.25 0 00-2.25 2.25v.894m7.5 0a48.667 48.667 0 00-7.5 0M12 12.75h.008v.008H12v-.008z'],
  tools: ['M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z'],
  cap: ['M4.26 10.147a60.436 60.436 0 00-.491 6.347A48.627 48.627 0 0112 20.904a48.627 48.627 0 018.232-4.41 60.46 60.46 0 00-.491-6.347m-15.482 0a50.57 50.57 0 00-2.658-.813A59.905 59.905 0 0112 3.493a59.902 59.902 0 0110.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0112 13.489a50.702 50.702 0 017.74-3.342M6.75 15a.75.75 0 100-1.5.75.75 0 000 1.5zm0 0v-3.675A55.378 55.378 0 0112 8.443m-7.007 11.55A5.981 5.981 0 006.75 15.75v-1.5'],
  check: ['M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z'],
  users: ['M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z'],
};

const Icon = ({ name, size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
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

// Lets an email or link wrap after "@" and "/" (instead of in the middle of a word) when it is too long for the line.
const withBreaks = (text) => String(text).split(/([@/])/).map((part, i) => (
  i % 2 === 1 ? <React.Fragment key={`b-${i}`}>{part}<wbr /></React.Fragment> : part
));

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

const BordeauxEliteTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, accentColor, sectionOrder, edit } = props;

  const accent = accentColor || DEFAULT_SIDEBAR;
  const sideBg = luminance(accent) > 0.1 ? tint(accent, -0.7) : accent; // dark enough for the gold and the light text
  const ROSE = sameHue(sideBg, 0.39);        // dates, locations and the sidebar edge (reads well on the cream page)
  const ROSE_SOFT = sameHue(sideBg, 0.68);   // small labels on the dark sidebar
  const SIDE_RULE = withAlpha(ROSE, 0.5);    // line under the sidebar headings
  const TRACK = tint(sideBg, -0.4);          // empty part of a skill bar
  const INK = sideBg;                        // name, headings and titles on the cream page

  /* -------------------------------- Headings -------------------------------- */
  // Every entry is a FLAT list of elements: no <section>, no wrapper divs, so the paginator can break between them.
  // Headings (and entry headers) are <h3>, which the paginator never leaves alone at the bottom of a page.
  const sideHeading = (key, text) => (
    <h3 key={`${key}-h`} className="font-serif text-[12px] font-bold uppercase pb-2 mb-4" style={{ letterSpacing: '0.25em', color: GOLD, borderBottom: `1px solid ${SIDE_RULE}` }}>
      {text}
    </h3>
  );
  const mainHeading = (key, text, icon) => (
    <h3 key={`${key}-h`} className="font-serif flex items-center gap-4 mb-4 text-[20px] font-medium uppercase tracking-widest" style={{ color: INK }}>
      <span style={{ color: ROSE }}><Icon name={icon} size={20} /></span>
      {text}
    </h3>
  );
  const sideGroup = (nodes) => padLast(nodes, 'mb-8');

  // Formatted (bold / italic / bullet) lines in this template's colours. Same atoms; the bullet becomes a gold diamond.
  // The gap under each line is a class (not inline style), because padLast() swaps the last line's mb-* for the group spacing.
  const richText = (text, keyPrefix, { size = 13.5, line = 1.625, color = BODY, spacing = 'mb-2', style = {} } = {}) =>
    renderAchievements(text, keyPrefix).map((node) => {
      const className = `${stripMb(node.props.className)} ${spacing}`;
      const nodeStyle = { fontSize: size, lineHeight: line, color, ...style };
      const kids = node.props.children;
      if (node.type === 'div' && Array.isArray(kids) && kids.length === 2) {
        return React.cloneElement(
          node,
          { className, style: nodeStyle },
          <span key="marker" aria-hidden="true" className="shrink-0 select-none" style={{ color: GOLD, fontSize: 14, lineHeight: 1, marginTop: 4 }}>♦</span>,
          kids[1],
        );
      }
      return React.cloneElement(node, { className, style: nodeStyle });
    });

  /* ------------------------------- MAIN: entries ------------------------------- */
  // The first row of an entry: the title on the left and the date (or link) on the right, over a dashed rule.
  const entryHeader = ({ key, title, side, titleClass = 'text-[16px] font-semibold uppercase tracking-wide', sideClass = 'uppercase tracking-wider' }) => (
    <h3 key={key} className="flex justify-between items-end gap-2 pb-1" style={{ borderBottom: `1px dashed ${RULE}` }}>
      <span className={`min-w-0 ${titleClass}`} style={{ color: INK }}>{title}</span>
      {side && <span className={`shrink-0 ml-2 text-[12px] font-medium ${sideClass}`} style={{ color: ROSE }}>{side}</span>}
    </h3>
  );

  // The second row: the company or school on the left, the place on the right.
  // It is an <h3> like the first row, so the paginator carries both to the next page together with the first bullet.
  const entrySubRow = (key, main, place, mainColor = BODY_DARK) => (
    <h3 key={key} className="flex justify-between items-baseline gap-2 pt-2 pb-1.5">
      <span className="min-w-0 text-[14px] font-medium" style={{ color: mainColor }}>{main}</span>
      {place && <span className="shrink-0 text-[11px] font-medium uppercase" style={{ color: ROSE }}>{place}</span>}
    </h3>
  );

  const projectItems = (projects?.items || []).filter((p) => p.title || p.description);
  const referenceItems = (references?.items || []).filter((r) => r.name);
  const certificateItems = (certificates?.items || []).filter((c) => c.name || c.issuer);
  const referenceRows = referenceItems.reduce((rows, r, i) => {
    if (i % 2 === 0) rows.push([r]);
    else rows[rows.length - 1].push(r);
    return rows;
  }, []);

  const mainMap = {
    summary: summary ? padLast([
      mainHeading('summary', 'Profile', 'cap'),
      ...richText(summary, 'summary', { size: 14, line: 1.65, color: BODY_DARK, style: { textAlign: 'justify' } }),
    ], 'mb-6',
    ) : [],
    experience: jobs.length > 0 ? [
      mainHeading('experience', 'Professional Experience', 'briefcase'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(', ');
        // Job title first when there is one; otherwise the employer takes the bold position.
        const hasTitle = Boolean(job.title);
        return padLast([
          entryHeader({ key: `job-${job.id}-h`, title: job.title || job.employer, side: jobDates(job) }),
          (hasTitle ? job.employer : place) && entrySubRow(`job-${job.id}-sub`, hasTitle ? job.employer : place, hasTitle ? place : ''),
          ...richText(job.achievements, `job-${job.id}-ach`),
        ], 'mb-6');
      }),
    ] : [],
    projects: projects?.enabled && projectItems.length > 0 ? [
      mainHeading('projects', 'Key Projects', 'tools'),
      ...projectItems.flatMap((p) => padLast([
        entryHeader({ key: `project-${p.id}-h`, title: p.title || p.link, side: p.title ? p.link : '', sideClass: 'tracking-wide break-all text-right' }),
        ...richText(p.description, `project-${p.id}-desc`, { spacing: 'mb-2' }).map((node, i) => (i === 0 ? React.cloneElement(node, { style: { ...node.props.style, marginTop: 6 } }) : node)),
      ], 'mb-6')),
    ] : [],
    education: educations.length > 0 ? [
      mainHeading('education', 'Academic Profile', 'cap'),
      ...educations.flatMap((ed) => {
        const degree = [ed.degree, ed.field].filter(Boolean).join(', ');
        return padLast([
          entryHeader({ key: `education-${ed.id}-h`, title: degree || ed.institution, side: ed.date, titleClass: 'text-[15px] font-semibold' }),
          ((degree ? ed.institution : '') || ed.location) && entrySubRow(`education-${ed.id}-sub`, degree ? ed.institution : '', ed.location, BODY),
          ...richText(ed.achievements, `education-${ed.id}-ach`),
        ], 'mb-6');
      }),
    ] : [],
    certificates: certificates?.enabled && certificateItems.length > 0 ? [
      mainHeading('certificates', 'Certifications', 'check'),
      ...certificateItems.flatMap((c) => padLast([
        entryHeader({ key: `certificate-${c.id}-h`, title: c.name || c.issuer, side: c.date ? formatRange(c.date) : '', titleClass: 'text-[15px] font-semibold' }),
        c.name && c.issuer && <h3 key={`certificate-${c.id}-issuer`} className="pt-1.5 pb-1 text-[14px] font-medium" style={{ color: BODY }}>{c.issuer}</h3>,
        c.link && <p key={`certificate-${c.id}-link`} className="pb-1 text-[12px] break-all" style={{ color: ROSE }}>{c.link}</p>,
        ...richText(c.description, `certificate-${c.id}-desc`).map((node, i) => (i === 0 ? React.cloneElement(node, { style: { ...node.props.style, marginTop: 6 } }) : node)),
      ], 'mb-6')),
    ] : [],
    references: references?.enabled && (references.availableUponRequest || referenceItems.length > 0) ? [
      mainHeading('references', 'References', 'users'),
      ...(references.availableUponRequest
        ? [<p key="references-note" className="mb-6 text-[13.5px] font-light" style={{ color: BODY }}>Available upon request.</p>]
        : referenceRows.map((row, rowIndex) => (
          <div key={`reference-row-${rowIndex}`} className="grid grid-cols-2 gap-6 mb-6">
            {row.map((r) => (
              <div key={`reference-${r.id}`} className="min-w-0 flex flex-col gap-0.5">
                <p className="text-[15px] font-semibold" style={{ color: INK }}>{r.name}</p>
                {r.relationship && <p className="text-[13px] font-medium" style={{ color: ROSE }}>{r.relationship}</p>}
                {r.contact && <p className="mt-1 text-[12.5px] font-light break-words" style={{ color: BODY }}>{r.contact}</p>}
              </div>
            ))}
          </div>
        ))),
    ] : [],
  };

  /* ------------------------------- SIDEBAR column ------------------------------- */
  const languageItems = (languages?.items || []).filter((l) => l.name);
  const hasLanguages = Boolean(languages?.enabled && languageItems.length > 0);
  const hasHobbies = Boolean(hobbies?.enabled && hobbies.text && String(hobbies.text).trim());
  const hobbyItems = hasHobbies ? parseBlocks(hobbies.text).flatMap((block) => splitList(block.text)) : [];

  const sideMap = {
    skills: namedSkills.length > 0 ? sideGroup([
      sideHeading('skills', 'Expertise'),
      ...namedSkills.map((s, i) => {
        const rating = skillRating(s);
        return (
          <div key={`skill-${s.id || i}`} className="mb-4" title={rating ? getSkillLevelLabel(rating) : undefined}>
            <p className="text-[13px] font-medium tracking-wide" style={{ color: SIDE_TEXT }}>{s.text}</p>
            {rating > 0 && (
              <div className="mt-1.5 w-full overflow-hidden rounded-full" style={{ height: 2, backgroundColor: TRACK }}>
                <div className="h-full rounded-full" style={{ width: `${(rating / 5) * 100}%`, backgroundColor: GOLD }} />
              </div>
            )}
          </div>
        );
      }),
    ]) : [],
    languages: hasLanguages ? sideGroup([
      sideHeading('languages', 'Languages'),
      ...languageItems.map((l, i) => {
        const { label } = languageLevelInfo(l);
        return (
          <div key={`language-${l.id || i}`} className="flex flex-col gap-0.5 mb-4">
            <span className="text-[13px] font-medium tracking-wide" style={{ color: SIDE_TEXT }}>{l.name}</span>
            {label && <span className="text-[11px] uppercase tracking-widest" style={{ color: ROSE_SOFT }}>{label}</span>}
          </div>
        );
      }),
    ]) : [],
    hobbies: hobbyItems.length > 0 ? sideGroup([
      sideHeading('hobbies', 'Interests'),
      ...hobbyItems.map((item, i) => (
        <div key={`hobby-${i}`} className="flex items-center gap-3 mb-4 text-[13px] font-light tracking-wide" style={{ color: SIDE_TEXT }}>
          <span className="shrink-0 text-[14px] leading-none" style={{ color: GOLD }}>♦</span>
          <span className="min-w-0 break-words">{renderInline(item, `hobby-${i}`)}</span>
        </div>
      )),
    ]) : [],
  };

  // Photo, contact and personal details open the sidebar, as flat blocks at the top of page 1.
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

  const photoBlocks = personal?.photo ? [
    <div key="side-photo" className="flex justify-center mb-6">
      <ResumePhoto src={personal.photo} style={personal.photoStyle} borderColor={ROSE} />
    </div>,
  ] : [];

  const contactBlocks = contactLines.length > 0 ? [
    sideHeading('contact', 'Contact'),
    ...contactLines.map((line, i) => (
      <div key={`contact-${i}`} className="flex items-center gap-3 mb-4 text-[13px]">
        <span style={{ color: GOLD }}><Icon name={contactIcons[i]} size={16} /></span>
        <span className={`min-w-0 break-words font-light ${contactIcons[i] === 'mail' ? '' : 'tracking-wide'}`} style={{ color: SIDE_TEXT, fontSize: contactIcons[i] === 'mail' && line.length > 22 ? 11.5 : undefined }}>{withBreaks(line.replace(/^https?:\/\//i, ''))}</span>
      </div>
    )),
  ] : [];

  const detailBlocks = detailLines.length > 0 ? [
    sideHeading('details', 'Details'),
    ...detailLines.map((line, i) => {
      const m = line.trim().match(/^([^:]+):\s*(.+)$/);
      return (
        <div key={`detail-${i}`} className="flex flex-col gap-0.5 mb-4">
          {m && <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: ROSE_SOFT }}>{detailLabel(m[1])}</span>}
          <span className="text-[13px] font-light" style={{ color: SIDE_TEXT }}>{m ? m[2] : line.trim()}</span>
        </div>
      );
    }),
  ] : [];

  const sideHead = [
    ...photoBlocks,
    ...(contactBlocks.length > 0 ? sideGroup(contactBlocks) : []),
    ...(detailBlocks.length > 0 ? sideGroup(detailBlocks) : []),
  ];

  /* ------------------------------- Main header ------------------------------- */
  // Name and profession open the main column, as one flat block at the top of page 1.
  const displayName = (fullName || 'Your Name').trim();
  // Large capitals: a longer name gets a smaller size, and may wrap onto a second line.
  const nameSize = displayName.length <= 14 ? 48 : displayName.length <= 18 ? 40 : displayName.length <= 24 ? 34 : 30;
  const professionParts = (personal?.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

  const headerBlocks = markSection(edit, 'personal', [
    <div key="page-header" className="flex flex-col gap-2 pb-6 mb-6" style={{ borderBottom: `1px solid ${RULE}` }}>
      <h1 className="font-serif font-light uppercase break-words" style={{ fontSize: nameSize, lineHeight: 1.1, letterSpacing: '-0.025em', color: INK }}>
        {displayName}
      </h1>
      {professionParts.length > 0 && (
        <p className="mt-1 text-[15px] font-medium uppercase" style={{ letterSpacing: '0.2em', color: ROSE }}>
          {professionParts.join(' | ')}
        </p>
      )}
    </div>,
  ], false);

  const mainBlocks = [
    ...headerBlocks,
    ...sectionOrder
      .filter((key) => !SIDE_SECTIONS.includes(key))
      .flatMap((key) => markSection(edit, key, mainMap[key] || [])),
  ];
  const sideBlocks = [
    ...markSection(edit, 'personal', sideHead, false),
    ...sectionOrder
      .filter((key) => SIDE_SECTIONS.includes(key))
      .flatMap((key) => markSection(edit, key, sideMap[key] || [])),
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
          <div className="relative flex w-full h-full text-left font-sans" style={{ color: BODY, backgroundColor: CREAM }}>
            <div
              ref={index === 0 ? side.firstBodyRef : undefined}
              className="shrink-0 h-full overflow-hidden"
              style={{
                width: SIDEBAR_W,
                padding: SIDE_PAD,
                backgroundColor: sideBg,
                color: SIDE_TEXT,
                borderRight: `${SIDE_BORDER}px solid ${ROSE}`,
              }}
            >
              {side.pages[index]}
            </div>

            <div
              ref={index === 0 ? main.firstBodyRef : undefined}
              className="flex-1 min-w-0 h-full overflow-hidden"
              style={{ padding: MAIN_PAD }}
            >
              {main.pages[index]}
              {isEmpty && index === 0 && (
                <p className="text-xs text-slate-400 italic mt-10">Nothing entered yet — fill in a few steps to see them appear here.</p>
              )}
            </div>
          </div>
        </A4Page>
      ))}
    </>
  );
};

export default BordeauxEliteTemplate;
