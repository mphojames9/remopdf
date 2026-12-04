import React from 'react';
import { renderAchievements, renderInline, parseBlocks } from '../Sections/richText';
import { languageLevelInfo } from '../Sections/LanguageLevelSelect';
import { formatRange } from '../Sections/dateFormat';
import {
  tint,
  jobDates,
  usePaginatedBlocks,
  A4Page,
  padLast,
  stripMb,
  markSection,
} from './templateShared';

/* ------------------------------ Design tokens ------------------------------ */
// LEGACY ELITE: the classic one-column resume. A centred serif name, one contact line and black ruled section headings.
//  - ONE column, in the order the user sets in the builder. Every section, the summary included, has a ruled heading.
//  - the accent colour picked in the builder is the INK colour (default black): the name, the section headings and
//    their rules, and the job and degree titles. The body text stays black.
//  - skills, languages and hobbies are plain comma-separated lines; skills show no levels
//  - no photo, no bars, no boxes: everything is real text (reads cleanly to an ATS)
//  - the font is PT Serif when the app loads it, and Georgia or Times otherwise (no web font is fetched, so the page
//    can never change size after it has been measured)
// Change the tokens below first; then the blocks further down.
const DEFAULT_INK = '#000000';  // used only if no accent colour is passed in
const PAPER = '#FFFFFF';        // page background
const BLACK = '#000000';        // body text
const G800 = '#1F2937';         // contact line
const G700 = '#374151';         // profession and personal details
const G600 = '#4B5563';         // reference contact lines
const FONT = "'PT Serif', Georgia, Cambria, 'Times New Roman', Times, serif";
const PAD_X = 56;               // px, left and right page padding
const PAD_TOP = 48;             // px, top page padding
const PAD_BOTTOM = 56;          // px, bottom page padding
const MAIN_W = 794 - PAD_X * 2; // px -> 682. The hidden measuring box must match the real page body.

/* --------------------------------- Colours -------------------------------- */
// 0 (black) to 1 (white). The ink is used as text on white, so a bright accent is darkened until it is readable.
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
// The solid icons of the original. Websites get a simple globe (the original used the GitHub mark for every link).
const ICONS = {
  phone: 'M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z',
  mail: 'M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z',
  pin: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  linkedin: 'M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z',
  github: 'M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12',
};

const Icon = ({ name, size = 14 }) => {
  if (name === 'globe') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9S14.5 18.5 12 21c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z" />
      </svg>
    );
  }
  if (!ICONS[name]) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0">
      <path d={ICONS[name]} />
    </svg>
  );
};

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

  if (s.includes('linkedin')) return 'linkedin';
  if (s.includes('github')) return 'github';
  if (value.includes('@') || /e-?mail/.test(label) || MAIL_HOST.test(value)) return 'mail';
  if (/^(tel|telephone|phone|mobile|cell|whatsapp|fax)\b/.test(label) || /^[+()\d\s.-]{7,}$/.test(value)) return 'phone';
  if (/web|site|portfolio|url|link/.test(label) || /(https?:\/\/|www\.|\.(com|dev|io|net|org|me|site|co|app)\b)/.test(value)) return 'globe';
  if (/address|location|city|based|residen/.test(label)
    || /\d+\s+.*\b(street|st|road|rd|avenue|ave|drive|dr|lane|ln|blvd|boulevard|close|crescent|way)\b/.test(value)
    || /\bp\.?o\.?\s*box\b/.test(value)
    || value.includes(',')) return 'pin';
  return 'dot';
};

// Lines the builder adds for the personal details (this template has no sidebar, so they sit under the contact line).
const DETAIL_LINE = /^(born|dob|date of birth|nationality|citizenship|gender|sex|marital status|civil status)\s*:|^driver['’]?s?\s+licen[cs]e/i;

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

// "English (Native), Spanish (Fluent)": items joined with commas.
const joinWithCommas = (items, key) => items.map((item, i) => (
  <React.Fragment key={`${key}-${i}`}>
    {i > 0 && ', '}
    {item}
  </React.Fragment>
));

const LegacyEliteTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, accentColor, sectionOrder, edit } = props;

  const accent = accentColor || DEFAULT_INK;
  const INK = luminance(accent) > 0.25 ? tint(accent, -0.6) : accent; // dark enough to read as text on white

  /* -------------------------------- Headings -------------------------------- */
  // Every entry is a FLAT list of elements: no <section>, no wrapper divs, so the paginator can break between them.
  // Headings (and entry headers) are <h3>, which the paginator never leaves alone at the bottom of a page.
  // The space above a heading is padding (not margin), so it is always counted when the page is measured.
  const heading = (key, text) => (
    <h3 key={`${key}-h`} className="text-[13px] font-bold uppercase tracking-wide leading-none pt-4 pb-0.5 mb-2.5" style={{ color: INK, borderBottom: `1.5px solid ${INK}` }}>
      {text}
    </h3>
  );

  // Formatted (bold / italic / bullet) lines in black. Bullets keep the app's own dot, indented like a classic list.
  // The gap under each line is a class (not inline style), because padLast() swaps the last line's mb-* for the group spacing.
  const richText = (text, keyPrefix, { size = 11.5, line = 1.55, spacing = 'mb-1', indent = 4, bulletIndent = 10, style = {} } = {}) =>
    renderAchievements(text, keyPrefix).map((node) => {
      const isBullet = node.type === 'div';
      return React.cloneElement(node, {
        className: `${stripMb(node.props.className)} ${spacing}`,
        style: { fontSize: size, lineHeight: line, color: BLACK, marginLeft: isBullet ? bulletIndent : indent, ...style },
      });
    });

  // The first row of an entry: the title on the left and the dates on the right.
  const entryHeader = (key, title, side) => (
    <h3 key={key} className="flex justify-between items-baseline gap-3 mb-0.5">
      <span className="min-w-0 text-[12.5px] font-bold" style={{ color: INK }}>{title}</span>
      {side && <span className="shrink-0 text-[11.5px] font-normal" style={{ color: BLACK }}>{side}</span>}
    </h3>
  );

  // The second row: the company or school on the left, the place on the right.
  // It is an <h3> like the first row, so the paginator carries both to the next page together with the first bullet.
  const entrySubRow = (key, main, place, mb = 'mb-1.5') => (
    <h3 key={key} className={`flex justify-between items-baseline gap-3 ${mb}`}>
      <span className="min-w-0 text-[12.5px] font-normal" style={{ color: BLACK }}>{main}</span>
      {place && <span className="shrink-0 text-[11.5px] font-normal" style={{ color: BLACK }}>{place}</span>}
    </h3>
  );

  /* ------------------------------- Section blocks ------------------------------- */
  const projectItems = (projects?.items || []).filter((p) => p.title || p.description);
  const referenceItems = (references?.items || []).filter((r) => r.name);
  const certificateItems = (certificates?.items || []).filter((c) => c.name || c.issuer);
  const languageItems = (languages?.items || []).filter((l) => l.name);
  const hasLanguages = Boolean(languages?.enabled && languageItems.length > 0);
  const hasHobbies = Boolean(hobbies?.enabled && hobbies.text && String(hobbies.text).trim());
  const hobbyItems = hasHobbies ? parseBlocks(hobbies.text).flatMap((block) => splitList(block.text)) : [];
  const referenceRows = referenceItems.reduce((rows, r, i) => {
    if (i % 2 === 0) rows.push([r]);
    else rows[rows.length - 1].push(r);
    return rows;
  }, []);

  const lineStyle = { fontSize: 11.5, lineHeight: 1.5, color: BLACK };

  const sectionMap = {
    summary: summary ? [
      heading('summary', 'Summary'),
      ...padLast(richText(summary, 'summary', { size: 12, line: 1.6, spacing: 'mb-1.5', indent: 0, style: { textAlign: 'justify' } }), 'mb-2'),
    ] : [],
    skills: namedSkills.length > 0 ? [
      heading('skills', 'Skills'),
      <p key="skills-list" className="mb-3" style={{ ...lineStyle, fontSize: 12 }}>
        {joinWithCommas(namedSkills.map((s) => s.text), 'skill')}
      </p>,
    ] : [],
    experience: jobs.length > 0 ? [
      heading('experience', 'Experience'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(', ');
        // Job title first when there is one; otherwise the employer takes the bold position.
        const hasTitle = Boolean(job.title);
        const bullets = richText(job.achievements, `job-${job.id}-ach`);
        return padLast([
          entryHeader(`job-${job.id}-h`, job.title || job.employer, jobDates(job)),
          (hasTitle ? job.employer : place) && entrySubRow(`job-${job.id}-sub`, hasTitle ? job.employer : place, hasTitle ? place : '', bullets.length > 0 ? 'mb-1.5' : 'mb-0'),
          ...bullets,
        ], 'mb-3');
      }),
    ] : [],
    education: educations.length > 0 ? [
      heading('education', 'Education'),
      ...educations.flatMap((ed) => {
        // "BA Marketing in Communications", as in the original
        const degree = ed.degree ? `${ed.degree}${ed.field ? ` in ${ed.field}` : ''}` : ed.field;
        const notes = richText(ed.achievements, `education-${ed.id}-ach`, { line: 1.5 });
        return padLast([
          entryHeader(`education-${ed.id}-h`, degree || ed.institution, ed.date),
          ((degree ? ed.institution : '') || ed.location) && entrySubRow(`education-${ed.id}-sub`, degree ? ed.institution : '', ed.location, notes.length > 0 ? 'mb-1' : 'mb-0'),
          ...notes,
        ], 'mb-3');
      }),
    ] : [],
    projects: projects?.enabled && projectItems.length > 0 ? [
      heading('projects', 'Projects'),
      ...projectItems.flatMap((p) => padLast([
        entryHeader(`project-${p.id}-h`, p.title || p.link, p.title ? p.link : ''),
        ...richText(p.description, `project-${p.id}-desc`, { line: 1.6 }),
      ], 'mb-3')),
    ] : [],
    certificates: certificates?.enabled && certificateItems.length > 0 ? [
      heading('certificates', 'Certifications'),
      ...certificateItems.flatMap((c) => padLast([
        <div key={`certificate-${c.id}-row`} className="flex items-baseline gap-2" style={{ ...lineStyle, lineHeight: 1.55, marginLeft: 10 }}>
          <span aria-hidden="true">•</span>
          <span className="min-w-0 flex-1">
            <span className="font-bold" style={{ color: INK }}>{c.name || c.issuer}</span>
            {c.name && c.issuer && <span> – {c.issuer}</span>}
          </span>
          {c.date && <span className="shrink-0 ml-2">{formatRange(c.date)}</span>}
        </div>,
        c.link && <p key={`certificate-${c.id}-link`} className="text-[11px] break-all" style={{ color: G600, marginLeft: 22 }}>{c.link}</p>,
        ...richText(c.description, `certificate-${c.id}-desc`, { line: 1.6, indent: 20, bulletIndent: 20 }),
      ], 'mb-2')),
    ] : [],
    languages: hasLanguages ? [
      heading('languages', 'Languages'),
      <p key="languages-list" className="mb-3" style={lineStyle}>
        {joinWithCommas(languageItems.map((l) => {
          const { label } = languageLevelInfo(l);
          return label ? `${l.name} (${label})` : l.name;
        }), 'language')}
      </p>,
    ] : [],
    hobbies: hobbyItems.length > 0 ? [
      heading('hobbies', 'Hobbies'),
      <p key="hobbies-list" className="mb-3" style={lineStyle}>
        {joinWithCommas(hobbyItems.map((item, i) => <React.Fragment key={`hobby-${i}`}>{renderInline(item, `hobby-${i}`)}</React.Fragment>), 'hobby')}
      </p>,
    ] : [],
    references: references?.enabled && (references.availableUponRequest || referenceItems.length > 0) ? [
      heading('references', 'References'),
      ...(references.availableUponRequest
        ? [<p key="references-note" className="mb-3" style={lineStyle}>Available upon request.</p>]
        : referenceRows.map((row, rowIndex) => (
          <div key={`reference-row-${rowIndex}`} className="grid grid-cols-2 gap-4 mb-3" style={lineStyle}>
            {row.map((r) => (
              <div key={`reference-${r.id}`} className="min-w-0">
                <div className="font-bold" style={{ color: INK }}>{r.name}</div>
                {r.relationship && <div className="italic" style={{ color: G800 }}>{r.relationship}</div>}
                {r.contact && <div className="break-words" style={{ color: G600 }}>{r.contact}</div>}
              </div>
            ))}
          </div>
        ))),
    ] : [],
  };

  /* ------------------------------- Page header ------------------------------- */
  // Name, profession, one contact line and the personal details, centred, as one flat block at the top of page 1.
  const displayName = (fullName || 'Your Name').trim();
  const nameSize = displayName.length <= 26 ? 34 : 28;
  const professionParts = (personal?.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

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

  // The items are separated by space (not bars), so a line that wraps never ends or starts with a stray bar.
  const contactRow = contactLines.map((line, i) => (
    <span key={`contact-${i}`} className="flex items-center gap-1">
      <Icon name={contactIcons[i]} size={14} />
      {line.replace(/^https?:\/\//i, '')}
    </span>
  ));

  const headerBlocks = markSection(edit, 'personal', [
    <header key="page-header" className="flex flex-col items-center justify-center w-full mb-4 text-center">
      <h1 className="font-bold uppercase tracking-wider leading-tight break-words" style={{ fontSize: nameSize, color: INK }}>
        {displayName}
      </h1>
      {professionParts.length > 0 && (
        <h2 className="mt-0.5 mb-2 text-[14px] font-normal uppercase tracking-widest" style={{ color: G700 }}>
          {professionParts.join(' | ')}
        </h2>
      )}
      {contactRow.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 mt-0.5 text-[11px]" style={{ color: G800 }}>
          {contactRow}
        </div>
      )}
      {detailLines.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 mt-1.5 text-[11px]" style={{ color: G700 }}>
          {detailLines.map((line, i) => <span key={`detail-${i}`}>{line.trim()}</span>)}
        </div>
      )}
    </header>,
  ], false);

  const mainBlocks = [
    ...headerBlocks,
    ...sectionOrder.flatMap((key) => markSection(edit, key, sectionMap[key] || [])),
  ];

  /* ------------------------------ Pagination ------------------------------- */
  const main = usePaginatedBlocks(mainBlocks, 1020);
  const pageCount = main.pages.length;

  return (
    <>
      <div ref={main.measureContainerRef} className="absolute top-[-9999px] left-[-9999px] pointer-events-none" style={{ width: MAIN_W, fontFamily: FONT }}>
        {main.measureContent}
      </div>

      {Array.from({ length: pageCount }, (_, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pageCount}>
          <div className="relative w-full h-full text-left" style={{ color: BLACK, backgroundColor: PAPER, fontFamily: FONT }}>
            <div
              ref={index === 0 ? main.firstBodyRef : undefined}
              className="w-full h-full overflow-hidden"
              style={{ padding: `${PAD_TOP}px ${PAD_X}px ${PAD_BOTTOM}px` }}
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

export default LegacyEliteTemplate;
