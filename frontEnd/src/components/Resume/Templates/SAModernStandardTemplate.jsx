import React, { useEffect } from 'react';
import { parseBlocks, renderInline, renderAchievements } from '../Sections/richText';
import ResumePhoto from '../Sections/ResumePhoto';
import { getSkillLevelLabel } from '../Sections/SkillsField';
import { formatRange } from '../Sections/dateFormat';
import {
  PAGE_HEIGHT_PX,
  PAGE_WIDTH_PX,
  tint,
  jobDates,
  skillRating,
  DEFAULT_ACCENT,
  usePaginatedBlocks,
  A4Page,
  padLast,
  endGroup,
  editAttrs,
  markSection,
} from './templateShared';
import { buildPersonalRows, accentTextColor, textOnAccent } from './saShared';

/**
 * SA Modern Standard (id: sa-modern-standard). The South African standard CV, with a modern finish.
 *
 * Where SA Modern uses a tinted panel and dates on the right, this one is laid out like the CVs South African
 * employers are used to reading: a full-width header band with the name, a ruled "label / value" table for Personal
 * Details, a date column on the left of Work Experience, Education and Certificates, and a ruled Name / Position /
 * Contact table for References. The headings are solid bars, every corner is square.
 *
 *   header   CURRICULUM VITAE, name, profession and the photo (if there is one), on a band of the accent colour
 *   body     Career Objective, Personal Details, then the other sections in the user's order
 *   text     one column of real text. No icons and no rating dots: a skill's level is written in brackets and the
 *            languages are written in Personal Details, so an applicant tracking system reads everything.
 *
 * Everything in the body is a FLAT list of plain elements, so long sections split cleanly across pages.
 *
 * Register: id 'sa-modern-standard' in Templates/index.js, DEFAULT_ACCENT in templateShared.jsx, SKILL_LEVEL_DISPLAY
 * in templateSkillLevels.js, the 'sa-traditional' group in TemplateThumbs.jsx and TemplateShowcase.jsx.
 */

/* ------------------------------ Design tokens ------------------------------ */
const SANS = `'Inter', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif`;
const FONT_LINK_ID = 'sa-modern-font-link'; // shared with SA Modern: the font is added once
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';

const INK = '#111827';
const MUTED = '#5b6472';
const FALLBACK_ACCENT = '#17325c';

// Geometry (px). The hidden measuring box must be exactly as wide as the body.
const PAD_X = 48;
const BODY_TOP = 26;     // page 1: space between the header band and the first section
const CONT_TOP = 38;     // pages 2+: space above the first section
const PAD_BOTTOM = 48;
const STRIP_H = 6;       // accent rule across the top of pages 2+
const CONTENT_W = PAGE_WIDTH_PX - PAD_X * 2;
const MAX_HEIGHT = PAGE_HEIGHT_PX - CONT_TOP - PAD_BOTTOM; // pages 2+
const LABEL_W = 176;     // label column of Personal Details
const DATE_W = 124;      // date column of Work Experience, Education and Certificates
const GAP = 18;

const SAModernStandardTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;
  const accent = props.accentColor || DEFAULT_ACCENT['sa-modern-standard'] || FALLBACK_ACCENT;
  const accentText = accentTextColor(accent, 0.1);
  const onAccent = textOnAccent(accent, INK);
  const hair = tint(accent, 0.8);   // hairlines between table rows
  const zebra = tint(accent, 0.95); // every other table row

  // Inter, added once and shared with SA Modern. Arial and Segoe UI take over where it cannot load.
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById(FONT_LINK_ID)) return;
    const link = document.createElement('link');
    link.id = FONT_LINK_ID;
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    document.head.appendChild(link);
  }, []);

  /* ----------------------------- Building blocks ----------------------------- */
  // Solid heading bar. An <h3>, so the paginator keeps it with the element that follows.
  const heading = (key, text) => (
    <h3
      key={`${key}-h`}
      className="shrink-0 mb-3"
      style={{ backgroundColor: accent, color: onAccent, padding: '6px 12px', fontSize: 11.5, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase' }}
    >
      {text}
    </h3>
  );

  // Tertiary / Secondary label inside Education, set in the date column's width so the entries line up under it.
  const subheading = (key, text) => (
    <h3
      key={key}
      className="shrink-0 mb-2"
      style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: accentText }}
    >
      {text}
    </h3>
  );

  // One dated entry: the date in the left column, the title and an accent line in the right one, then the text,
  // pushed in to line up with the right column. The head is an <h3> so it never sits alone at the bottom of a page.
  const entryHead = (key, date, title, meta) => (
    <h3 key={key} className="grid shrink-0 mb-1.5" style={{ gridTemplateColumns: `${DATE_W}px 1fr`, columnGap: GAP, fontWeight: 400 }}>
      <span style={{ fontSize: 11.5, fontWeight: 700, lineHeight: 1.45, color: accentText }}>{date}</span>
      <span className="min-w-0">
        <span className="block break-words" style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.3, color: INK }}>{title}</span>
        {meta ? <span className="mt-0.5 block break-words" style={{ fontSize: 12, fontWeight: 500, color: MUTED }}>{meta}</span> : null}
      </span>
    </h3>
  );

  const indentText = (nodes) => nodes.map((node) => (
    React.isValidElement(node)
      ? React.cloneElement(node, { style: { ...(node.props.style || {}), marginLeft: DATE_W + GAP } })
      : node
  ));

  const entry = (id, date, title, meta, text) => padLast([
    entryHead(`${id}-head`, date, title, meta),
    ...indentText(renderAchievements(text, `${id}-text`)),
  ], 'mb-4');

  // Three items per row, each with a small square bullet (Skills, Interests).
  const bulletCell = (text, key) => (
    <div className="relative min-w-0 break-words" style={{ paddingLeft: 14, fontSize: 12, lineHeight: 1.55, color: INK }}>
      <span aria-hidden="true" className="absolute" style={{ left: 1, top: 7, width: 5, height: 5, backgroundColor: accent }} />
      {renderInline(text, key)}
    </div>
  );
  const bulletRows = (keyPrefix, items) => {
    const rows = [];
    for (let i = 0; i < items.length; i += 3) rows.push(items.slice(i, i + 3));
    return rows.map((row, i) => (
      <div key={`${keyPrefix}-row-${i}`} className="grid shrink-0" style={{ gridTemplateColumns: '1fr 1fr 1fr', columnGap: 20 }}>
        {[0, 1, 2].map((c) => (row[c] ? <React.Fragment key={c}>{bulletCell(row[c], `${keyPrefix}-${i * 3 + c}`)}</React.Fragment> : <div key={c} />))}
      </div>
    ));
  };

  /* ------------------------------ Personal Details ------------------------------ */
  // A ruled table: label on the left, value on the right, every other row lightly shaded.
  const personalRows = buildPersonalRows({ fullName, contactList, languages, sectionOrder });
  const personalBlocks = personalRows.length > 0 ? markSection(edit, 'personal', endGroup([
    heading('personal', 'Personal Details'),
    ...personalRows.map((row, i) => (
      <div
        key={`personal-${i}`}
        className="grid shrink-0"
        style={{
          gridTemplateColumns: `${LABEL_W}px 1fr`,
          columnGap: GAP,
          padding: '4px 12px',
          backgroundColor: i % 2 === 0 ? zebra : 'transparent',
          borderBottom: `1px solid ${hair}`,
          fontSize: 12.5,
          lineHeight: 1.45,
        }}
      >
        <span style={{ fontWeight: 600, color: accentText }}>{row.label}</span>
        <span className="min-w-0 break-words" style={{ fontWeight: row.bold ? 700 : 500, color: INK }}>{row.value}</span>
      </div>
    )),
  ]), false) : [];

  /* -------------------------------- Sections -------------------------------- */
  const summaryBlocks = summary ? parseBlocks(summary) : [];
  const projectItems = (projects?.items || []).filter((p) => p.title || p.description);
  const certificateItems = (certificates?.items || []).filter((c) => c.name || c.issuer);
  const referenceItems = (references?.items || []).filter((r) => r.name);
  const hobbyBlocks = hobbies?.enabled && hobbies.text ? parseBlocks(hobbies.text) : [];

  const skillItems = namedSkills.map((s) => {
    const rating = skillRating(s);
    return rating > 0 ? `${s.text} (${getSkillLevelLabel(rating)})` : s.text;
  });

  // Education is grouped as Tertiary, then Secondary (a matric / school certificate is secondary).
  const isSecondary = (ed) => /national senior certificate|\bnsc\b|matric|grade\s*1[0-2]|senior certificate|high school|secondary school/i.test(
    [ed.degree, ed.field, ed.institution].filter(Boolean).join(' '),
  );
  const educationItems = educations.filter((ed) => ed.degree || ed.field || ed.institution);
  const eduGroups = [
    ['Tertiary', educationItems.filter((ed) => !isSecondary(ed))],
    ['Secondary', educationItems.filter(isSecondary)],
  ].filter(([, items]) => items.length > 0);

  // References as a ruled table: Name | Position | Contact number.
  const refCols = '1.1fr 1.5fr 1fr';
  const referenceTable = () => [
    <div
      key="reference-header"
      className="grid shrink-0"
      style={{ gridTemplateColumns: refCols, columnGap: GAP, padding: '0 12px 5px', borderBottom: `2px solid ${accent}`, fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: MUTED }}
    >
      <span>Name</span>
      <span>Position</span>
      <span>Contact number</span>
    </div>,
    ...referenceItems.map((r, i) => (
      <div
        key={`reference-${r.id}`}
        className="grid shrink-0"
        style={{ gridTemplateColumns: refCols, columnGap: GAP, padding: '6px 12px', backgroundColor: i % 2 === 1 ? zebra : 'transparent', borderBottom: `1px solid ${hair}`, fontSize: 12.5, lineHeight: 1.4 }}
      >
        <span className="min-w-0 break-words" style={{ fontWeight: 700, color: INK }}>{r.name}</span>
        <span className="min-w-0 break-words" style={{ color: MUTED }}>{r.relationship}</span>
        <span className="min-w-0 break-words" style={{ fontWeight: 500, color: INK }}>{r.contact}</span>
      </div>
    )),
  ];

  const sectionMap = {
    summary: summaryBlocks.length > 0 ? endGroup([
      heading('summary', 'Career Objective'),
      ...renderAchievements(summary, 'summary'),
    ]) : [],

    experience: jobs.length > 0 ? endGroup([
      heading('experience', 'Work Experience'),
      ...jobs.flatMap((job) => entry(
        `job-${job.id}`,
        jobDates(job),
        job.title || job.employer,
        [job.title ? job.employer : '', job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(' · '),
        job.achievements,
      )),
    ]) : [],

    education: eduGroups.length > 0 ? endGroup([
      heading('education', 'Education'),
      ...eduGroups.flatMap(([title, items]) => [
        subheading(`education-${title}`, title),
        ...items.flatMap((ed) => entry(
          `education-${ed.id}`,
          formatRange(ed.date),
          [ed.degree, ed.field].filter(Boolean).join(', ') || ed.institution,
          [[ed.degree, ed.field].filter(Boolean).length > 0 ? ed.institution : '', ed.location].filter(Boolean).join(' · '),
          ed.achievements,
        )),
      ]),
    ]) : [],

    skills: skillItems.length > 0 ? endGroup([
      heading('skills', 'Skills'),
      ...bulletRows('skill', skillItems),
    ]) : [],

    certificates: certificates?.enabled && certificateItems.length > 0 ? endGroup([
      heading('certificates', 'Certificates'),
      ...certificateItems.flatMap((c) => entry(
        `certificate-${c.id}`,
        c.date ? formatRange(c.date) : '',
        c.name || c.issuer,
        [c.name ? c.issuer : '', c.link].filter(Boolean).join(' · '),
        c.description,
      )),
    ]) : [],

    projects: projects?.enabled && projectItems.length > 0 ? endGroup([
      heading('projects', 'Projects'),
      ...projectItems.flatMap((p) => entry(`project-${p.id}`, '', p.title || 'Project', p.link || '', p.description)),
    ]) : [],

    hobbies: hobbyBlocks.length > 0 ? endGroup([
      heading('hobbies', 'Interests'),
      ...bulletRows('hobby', hobbyBlocks.map((b) => b.text)),
    ]) : [],

    references: references?.enabled && (references.availableUponRequest || referenceItems.length > 0) ? endGroup([
      heading('references', 'References'),
      ...(references.availableUponRequest
        ? [<p key="references-note" className="shrink-0" style={{ fontSize: 12, color: INK }}>Available on request.</p>]
        : referenceTable()),
    ]) : [],
  };

  /* ---------------------------- Put it in order ---------------------------- */
  // Career Objective first, then Personal Details, then the other sections in the user's order. Languages feed
  // Personal Details and have no section of their own.
  const order = (sectionOrder || []).filter((key) => key !== 'languages');
  const allBlocks = [];
  let personalPlaced = false;
  const placePersonal = () => { if (!personalPlaced) { personalPlaced = true; allBlocks.push(...personalBlocks); } };
  order.forEach((key) => {
    if (key !== 'summary') placePersonal();
    allBlocks.push(...markSection(edit, key, sectionMap[key] || []));
  });
  placePersonal();

  const { pages, measureContainerRef, firstBodyRef, measureContent } = usePaginatedBlocks(allBlocks, MAX_HEIGHT);

  /* ------------------------------- Page header ------------------------------ */
  const displayName = (fullName || 'Your Name').trim();
  const nameSize = displayName.length <= 18 ? 34 : displayName.length <= 26 ? 29 : 25;
  const professionParts = (personal?.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

  return (
    <>
      {/* Hidden copy of every element, as wide as the real page body. A flex column, like the real body. */}
      <div
        ref={measureContainerRef}
        className="pointer-events-none absolute flex flex-col"
        style={{ top: -9999, left: -9999, width: CONTENT_W, fontFamily: SANS }}
      >
        {measureContent}
      </div>

      {pages.map((pageBlocks, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pages.length}>
          <div
            className="relative flex h-full w-full flex-col bg-white text-left"
            style={{ fontFamily: SANS, color: INK, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            {index === 0 ? (
              <div
                {...editAttrs(edit, 'personal')}
                className="flex shrink-0 items-center justify-between gap-6"
                style={{ backgroundColor: accent, color: onAccent, padding: `34px ${PAD_X}px 30px` }}
              >
                <div className="min-w-0 flex-1">
                  <p style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.24em', textTransform: 'uppercase', opacity: 0.8 }}>Curriculum Vitae</p>
                  <h1 className="break-words" style={{ marginTop: 6, fontSize: nameSize, fontWeight: 800, lineHeight: 1.08, letterSpacing: '-0.02em' }}>
                    {displayName}
                  </h1>
                  {professionParts.length > 0 && (
                    <p style={{ marginTop: 6, fontSize: 14, fontWeight: 500, opacity: 0.9 }}>{professionParts.join(' | ')}</p>
                  )}
                </div>
                {personal?.photo && (
                  <ResumePhoto src={personal.photo} style={personal.photoStyle} borderColor={onAccent} />
                )}
              </div>
            ) : (
              <div aria-hidden="true" className="absolute left-0 right-0 top-0" style={{ height: STRIP_H, backgroundColor: accent }} />
            )}

            {/* The padding sits on this wrapper, so the measured body below is exactly the free space. */}
            <div className="flex min-h-0 flex-1 flex-col" style={{ padding: `${index === 0 ? BODY_TOP : CONT_TOP}px ${PAD_X}px ${PAD_BOTTOM}px` }}>
              <div ref={index === 0 ? firstBodyRef : undefined} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {pageBlocks}
                {isEmpty && index === 0 && (
                  <p className="text-xs italic text-slate-400">Nothing entered yet — fill in a few steps to see them appear here.</p>
                )}
              </div>
            </div>
          </div>
        </A4Page>
      ))}
    </>
  );
};

export default SAModernStandardTemplate;
