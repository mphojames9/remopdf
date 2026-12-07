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
import { buildPersonalRows, accentTextColor } from './saShared';

/**
 * SA Modern (id: sa-modern). The South African CV, set in a clean modern style.
 *
 * It keeps what a South African employer expects to find: the title "Curriculum Vitae", a Career Objective, a
 * labelled Personal Details block (surname, first names, cell number, date of birth, ID number, gender, marital
 * status, nationality, home language, driver's licence, address), Work Experience, Education split into Tertiary
 * and Secondary, Skills, Interests and References with contact numbers. The look is modern: a sans-serif page, an
 * accent rule across the top, square section markers and a tinted Personal Details panel.
 *
 *   header   CURRICULUM VITAE label, name, profession and the photo (if there is one), page 1 only
 *   body     Career Objective, Personal Details, then the other sections in the user's order
 *   text     one column of real text. No icons, no rating dots: a skill's level is written in brackets, the
 *            languages are written in Personal Details, so an applicant tracking system reads everything.
 *
 * Everything in the body is a FLAT list of plain elements, so long sections split cleanly across pages.
 *
 * Register: id 'sa-modern' in Templates/index.js, DEFAULT_ACCENT in templateShared.jsx, SKILL_LEVEL_DISPLAY in
 * templateSkillLevels.js, the 'sa-traditional' group in TemplateThumbs.jsx and TemplateShowcase.jsx.
 */

/* ------------------------------ Design tokens ------------------------------ */
const SANS = `'Inter', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif`;
const FONT_LINK_ID = 'sa-modern-font-link';
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';

const INK = '#111827';   // names, headings, main text
const MUTED = '#5b6472'; // labels and secondary text
const FALLBACK_ACCENT = '#0b6b4f';

// Geometry (px). The hidden measuring box must be exactly as wide as the body.
const PAD_X = 52;
const PAD_TOP = 44;
const PAD_BOTTOM = 48;
const STRIP_H = 6; // accent rule across the top of every page
const CONTENT_W = PAGE_WIDTH_PX - PAD_X * 2;
const MAX_HEIGHT = PAGE_HEIGHT_PX - PAD_TOP - PAD_BOTTOM; // pages 2+

const SAModernTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;
  const accent = props.accentColor || DEFAULT_ACCENT['sa-modern'] || FALLBACK_ACCENT;
  const accentText = accentTextColor(accent, 0.15);
  const rule = tint(accent, 0.7);

  // Inter, added once and shared by every instance. Arial and Segoe UI take over where it cannot load.
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById(FONT_LINK_ID)) return;
    const link = document.createElement('link');
    link.id = FONT_LINK_ID;
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    document.head.appendChild(link);
  }, []);

  /* ----------------------------- Building blocks ----------------------------- */
  // Section heading: square marker, spaced capitals, hairline. An <h3>, so the paginator keeps it with what follows.
  const heading = (key, text) => (
    <h3
      key={`${key}-h`}
      className="flex shrink-0 items-center gap-2.5 mb-3"
      style={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: INK }}
    >
      <span aria-hidden="true" className="shrink-0" style={{ width: 8, height: 8, backgroundColor: accent }} />
      <span>{text}</span>
      <span aria-hidden="true" className="flex-1" style={{ height: 1, backgroundColor: rule }} />
    </h3>
  );

  // Tertiary / Secondary label inside Education.
  const subheading = (key, text) => (
    <h3
      key={key}
      className="shrink-0 mb-2"
      style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: MUTED }}
    >
      {text}
    </h3>
  );

  // One entry (job, qualification, certificate, project): the title with its date on the right, an accent line
  // under it, then the text. The head is an <h3> so it never sits alone at the bottom of a page.
  const entryHead = (key, title, date, meta) => (
    <h3 key={key} className="shrink-0 mb-1.5" style={{ fontWeight: 400 }}>
      <span className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 break-words" style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.3, color: INK }}>{title}</span>
        {date ? <span className="shrink-0 whitespace-nowrap" style={{ fontSize: 11.5, fontWeight: 600, color: MUTED }}>{date}</span> : null}
      </span>
      {meta ? <span className="mt-0.5 block break-words" style={{ fontSize: 12, fontWeight: 500, color: accentText }}>{meta}</span> : null}
    </h3>
  );

  const entry = (id, title, date, meta, text) => padLast([
    entryHead(`${id}-head`, title, date, meta),
    ...renderAchievements(text, `${id}-text`),
  ], 'mb-4');

  // Two items per row, each with a small square bullet (Skills, Interests).
  const bulletCell = (text, key) => (
    <div className="relative min-w-0 break-words" style={{ paddingLeft: 14, fontSize: 12, lineHeight: 1.55, color: INK }}>
      <span aria-hidden="true" className="absolute" style={{ left: 1, top: 7, width: 5, height: 5, backgroundColor: accent }} />
      {renderInline(text, key)}
    </div>
  );
  const bulletRows = (keyPrefix, items) => {
    const rows = [];
    for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
    return rows.map((row, i) => (
      <div key={`${keyPrefix}-row-${i}`} className="grid shrink-0" style={{ gridTemplateColumns: '1fr 1fr', columnGap: 24 }}>
        {bulletCell(row[0], `${keyPrefix}-${i * 2}`)}
        {row[1] ? bulletCell(row[1], `${keyPrefix}-${i * 2 + 1}`) : <div />}
      </div>
    ));
  };

  /* ------------------------------ Personal Details ------------------------------ */
  const personalRows = buildPersonalRows({ fullName, contactList, languages, sectionOrder });
  const personalBlocks = personalRows.length > 0 ? markSection(edit, 'personal', endGroup([
    heading('personal', 'Personal Details'),
    <div
      key="personal-panel"
      className="grid shrink-0"
      style={{
        gridTemplateColumns: '1fr 1fr',
        columnGap: 28,
        rowGap: 10,
        padding: '14px 18px',
        backgroundColor: tint(accent, 0.93),
        borderLeft: `3px solid ${accent}`,
      }}
    >
      {personalRows.map((row, i) => (
        <div key={`personal-${i}`} className="min-w-0" style={{ gridColumn: row.wide ? '1 / -1' : undefined }}>
          <p style={{ fontSize: 9.5, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', color: MUTED }}>{row.label}</p>
          <p className="break-words" style={{ fontSize: 12.5, fontWeight: row.bold ? 700 : 500, lineHeight: 1.35, color: INK }}>{row.value}</p>
        </div>
      ))}
    </div>,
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

  const referenceCard = (r) => (
    <div key={`reference-${r.id}`} className="min-w-0 break-words" style={{ color: INK }}>
      <p style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.35 }}>{r.name}</p>
      {r.relationship && <p style={{ fontSize: 12, color: MUTED, lineHeight: 1.4 }}>{r.relationship}</p>}
      {r.contact && <p style={{ fontSize: 12, fontWeight: 500, color: accentText, lineHeight: 1.4 }}>Contact: {r.contact}</p>}
    </div>
  );
  const referenceRows = () => {
    const rows = [];
    for (let i = 0; i < referenceItems.length; i += 2) rows.push(referenceItems.slice(i, i + 2));
    return rows.map((row, i) => (
      <div key={`reference-row-${i}`} className="grid shrink-0 mb-3" style={{ gridTemplateColumns: '1fr 1fr', columnGap: 24 }}>
        {referenceCard(row[0])}
        {row[1] ? referenceCard(row[1]) : <div />}
      </div>
    ));
  };

  const sectionMap = {
    summary: summaryBlocks.length > 0 ? endGroup([
      heading('summary', 'Career Objective'),
      ...renderAchievements(summary, 'summary'),
    ]) : [],

    experience: jobs.length > 0 ? endGroup([
      heading('experience', 'Work Experience'),
      ...jobs.flatMap((job) => entry(
        `job-${job.id}`,
        job.title || job.employer,
        jobDates(job),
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
          [ed.degree, ed.field].filter(Boolean).join(', ') || ed.institution,
          formatRange(ed.date),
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
        c.name || c.issuer,
        c.date ? formatRange(c.date) : '',
        [c.name ? c.issuer : '', c.link].filter(Boolean).join(' · '),
        c.description,
      )),
    ]) : [],

    projects: projects?.enabled && projectItems.length > 0 ? endGroup([
      heading('projects', 'Projects'),
      ...projectItems.flatMap((p) => entry(`project-${p.id}`, p.title || 'Project', '', p.link || '', p.description)),
    ]) : [],

    hobbies: hobbyBlocks.length > 0 ? endGroup([
      heading('hobbies', 'Interests'),
      ...bulletRows('hobby', hobbyBlocks.map((b) => b.text)),
    ]) : [],

    references: references?.enabled && (references.availableUponRequest || referenceItems.length > 0) ? endGroup([
      heading('references', 'References'),
      ...(references.availableUponRequest
        ? [<p key="references-note" className="shrink-0" style={{ fontSize: 12, color: INK }}>Available on request.</p>]
        : referenceRows()),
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
            style={{ padding: `${PAD_TOP}px ${PAD_X}px ${PAD_BOTTOM}px`, fontFamily: SANS, color: INK, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            {/* accent rule across the top of every page (decorative, holds no text) */}
            <div aria-hidden="true" className="absolute left-0 right-0 top-0" style={{ height: STRIP_H, backgroundColor: accent }} />

            {index === 0 && (
              <div {...editAttrs(edit, 'personal')} className="flex shrink-0 items-start justify-between gap-6" style={{ marginBottom: 22 }}>
                <div className="min-w-0 flex-1">
                  <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.22em', textTransform: 'uppercase', color: accentText }}>Curriculum Vitae</p>
                  <h1 className="break-words" style={{ marginTop: 6, fontSize: nameSize, fontWeight: 800, lineHeight: 1.08, letterSpacing: '-0.02em', color: INK }}>
                    {displayName}
                  </h1>
                  {professionParts.length > 0 && (
                    <p style={{ marginTop: 6, fontSize: 14, fontWeight: 600, color: MUTED }}>{professionParts.join(' | ')}</p>
                  )}
                </div>
                {personal?.photo && (
                  <ResumePhoto src={personal.photo} style={personal.photoStyle} borderColor={accent} />
                )}
              </div>
            )}

            <div ref={index === 0 ? firstBodyRef : undefined} className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {pageBlocks}
              {isEmpty && index === 0 && (
                <p className="text-xs italic text-slate-400">Nothing entered yet — fill in a few steps to see them appear here.</p>
              )}
            </div>
          </div>
        </A4Page>
      ))}
    </>
  );
};

export default SAModernTemplate;
