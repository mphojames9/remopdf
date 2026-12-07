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
 * SA Sidebar (id: sa-sidebar). The South African CV in two columns.
 *
 * A solid sidebar of the accent colour runs down the left of every page. It holds the photo (if there is one) and the
 * Personal Details a South African CV is expected to carry (surname, first names, cell number, e-mail, date of birth,
 * ID number, gender, marital status, nationality, race, home language, driver's licence, other languages, address),
 * then Skills and Interests. The wide column on the right holds the name, Career Objective, Work Experience,
 * Education (Tertiary and Secondary), Certificates, Projects and References.
 *
 *   sidebar  photo, Personal Details, Skills, Interests          (every page, full height)
 *   main     name header (page 1), then the other sections in the user's order
 *   text     real text throughout, no icons and no rating dots: a skill's level is written in brackets and the
 *            languages are written in Personal Details.
 *
 * Two columns suit a CV that is handed or emailed to a person; a plain single-column template reads more safely in an
 * online form. Each column is measured and split on its own and the page count is the larger of the two. Everything in
 * a column is a FLAT list of plain elements, so long sections split cleanly across pages.
 *
 * Register: id 'sa-sidebar' in Templates/index.js, DEFAULT_ACCENT in templateShared.jsx, SKILL_LEVEL_DISPLAY in
 * templateSkillLevels.js, the 'sa-traditional' group in TemplateThumbs.jsx and TemplateShowcase.jsx.
 */

/* ------------------------------ Design tokens ------------------------------ */
const SANS = `'Inter', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif`;
const FONT_LINK_ID = 'sa-modern-font-link'; // shared with the other SA templates: the font is added once
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';

const INK = '#111827';
const MUTED = '#5b6472';
const FALLBACK_ACCENT = '#7a1f3d';

// Geometry (px). Each hidden measuring box must be exactly as wide as the column it stands for.
const SIDE_W = 232;
const SIDE_PAD = { top: 40, right: 22, bottom: 48, left: 26 };
const MAIN_PAD = { top: 40, right: 40, bottom: 48, left: 32 };
const SIDE_CONTENT_W = SIDE_W - SIDE_PAD.left - SIDE_PAD.right;                  // 184
const MAIN_CONTENT_W = PAGE_WIDTH_PX - SIDE_W - MAIN_PAD.left - MAIN_PAD.right;  // 490
const SIDE_MAX = PAGE_HEIGHT_PX - SIDE_PAD.top - SIDE_PAD.bottom;                // pages 2+
const MAIN_MAX = PAGE_HEIGHT_PX - MAIN_PAD.top - MAIN_PAD.bottom;

const SASidebarTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;
  const accent = props.accentColor || DEFAULT_ACCENT['sa-sidebar'] || FALLBACK_ACCENT;
  const accentText = accentTextColor(accent, 0.1); // the accent as text on white
  const onAccent = textOnAccent(accent, INK);      // text on the sidebar
  const hair = tint(accent, 0.75);

  // Inter, added once and shared with the other SA templates. Arial and Segoe UI take over where it cannot load.
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById(FONT_LINK_ID)) return;
    const link = document.createElement('link');
    link.id = FONT_LINK_ID;
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    document.head.appendChild(link);
  }, []);

  /* ------------------------------ MAIN column ------------------------------ */
  // Heading: spaced capitals over a hairline, with a short heavy accent segment under the words.
  const heading = (key, text) => (
    <h3
      key={`${key}-h`}
      className="shrink-0 mb-3"
      style={{ borderBottom: `1px solid ${hair}`, fontSize: 12.5, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: INK }}
    >
      <span className="inline-block" style={{ paddingBottom: 5, marginBottom: -1, borderBottom: `3px solid ${accent}` }}>{text}</span>
    </h3>
  );

  const subheading = (key, text) => (
    <h3 key={key} className="shrink-0 mb-2" style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: MUTED }}>
      {text}
    </h3>
  );

  // One entry: the date as a small accent line, then the title, then the employer / institution line, then the text.
  const entryHead = (key, date, title, meta) => (
    <h3 key={key} className="shrink-0 mb-1.5" style={{ fontWeight: 400 }}>
      {date ? <span className="block" style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', color: accentText }}>{date}</span> : null}
      <span className="block break-words" style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.3, color: INK }}>{title}</span>
      {meta ? <span className="mt-0.5 block break-words" style={{ fontSize: 12, fontWeight: 500, color: MUTED }}>{meta}</span> : null}
    </h3>
  );

  const entry = (id, date, title, meta, text) => padLast([
    entryHead(`${id}-head`, date, title, meta),
    ...renderAchievements(text, `${id}-text`),
  ], 'mb-4');

  const referenceCard = (r) => (
    <div key={`reference-${r.id}`} className="min-w-0 break-words" style={{ borderLeft: `3px solid ${accent}`, paddingLeft: 10, color: INK }}>
      <p style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.35 }}>{r.name}</p>
      {r.relationship && <p style={{ fontSize: 12, color: MUTED, lineHeight: 1.4 }}>{r.relationship}</p>}
      {r.contact && <p style={{ fontSize: 12, fontWeight: 600, color: accentText, lineHeight: 1.4 }}>Contact: {r.contact}</p>}
    </div>
  );

  const summaryBlocks = summary ? parseBlocks(summary) : [];
  const projectItems = (projects?.items || []).filter((p) => p.title || p.description);
  const certificateItems = (certificates?.items || []).filter((c) => c.name || c.issuer);
  const referenceItems = (references?.items || []).filter((r) => r.name);
  const hobbyBlocks = hobbies?.enabled && hobbies.text ? parseBlocks(hobbies.text) : [];

  // Education is grouped as Tertiary, then Secondary (a matric / school certificate is secondary).
  const isSecondary = (ed) => /national senior certificate|\bnsc\b|matric|grade\s*1[0-2]|senior certificate|high school|secondary school/i.test(
    [ed.degree, ed.field, ed.institution].filter(Boolean).join(' '),
  );
  const educationItems = educations.filter((ed) => ed.degree || ed.field || ed.institution);
  const eduGroups = [
    ['Tertiary', educationItems.filter((ed) => !isSecondary(ed))],
    ['Secondary', educationItems.filter(isSecondary)],
  ].filter(([, items]) => items.length > 0);

  const mainMap = {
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

    references: references?.enabled && (references.availableUponRequest || referenceItems.length > 0) ? endGroup([
      heading('references', 'References'),
      ...(references.availableUponRequest
        ? [<p key="references-note" className="shrink-0" style={{ fontSize: 12, color: INK }}>Available on request.</p>]
        : (() => {
          const rows = [];
          for (let i = 0; i < referenceItems.length; i += 2) rows.push(referenceItems.slice(i, i + 2));
          return rows.map((row, i) => (
            <div key={`reference-row-${i}`} className="grid shrink-0 mb-3" style={{ gridTemplateColumns: '1fr 1fr', columnGap: 18 }}>
              {referenceCard(row[0])}
              {row[1] ? referenceCard(row[1]) : <div />}
            </div>
          ));
        })()),
    ]) : [],
  };

  // Skills, Interests (sidebar) and Languages (inside Personal Details) are not main-column sections.
  const SIDE_KEYS = ['skills', 'hobbies'];
  const mainOrder = (sectionOrder || []).filter((key) => !SIDE_KEYS.includes(key) && key !== 'languages');
  const sideOrder = (sectionOrder || []).filter((key) => SIDE_KEYS.includes(key));

  /* ----------------------------- Page header (page 1) ----------------------------- */
  const displayName = (fullName || 'Your Name').trim();
  const nameSize = displayName.length <= 16 ? 34 : displayName.length <= 24 ? 29 : 25;
  const professionParts = (personal?.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

  /* ------------------------------ SIDEBAR column ------------------------------ */
  const sideHeading = (key, text) => (
    <h3
      key={`${key}-h`}
      className="shrink-0 mb-2.5"
      style={{ borderBottom: `1px solid ${onAccent}55`, paddingBottom: 5, fontSize: 11, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: onAccent }}
    >
      {text}
    </h3>
  );

  const personalRows = buildPersonalRows({ fullName, contactList, languages, sectionOrder });
  const personalBlocks = personalRows.length > 0 ? markSection(edit, 'personal', endGroup([
    sideHeading('personal', 'Personal Details'),
    ...personalRows.map((row, i) => (
      <div key={`personal-${i}`} className="shrink-0 mb-2.5" style={{ color: onAccent }}>
        <p style={{ fontSize: 9.5, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase', opacity: 0.72 }}>{row.label}</p>
        <p style={{ fontSize: 12, fontWeight: row.bold ? 700 : 500, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{row.value}</p>
      </div>
    )),
  ]), false) : [];

  const sideItem = (text, key) => (
    <div key={key} className="relative shrink-0 mb-1.5 break-words" style={{ paddingLeft: 13, fontSize: 11.5, lineHeight: 1.45, color: onAccent, overflowWrap: 'anywhere' }}>
      <span aria-hidden="true" className="absolute" style={{ left: 0, top: 6, width: 5, height: 5, backgroundColor: onAccent, opacity: 0.8 }} />
      {renderInline(text, key)}
    </div>
  );

  const skillItems = namedSkills.map((s) => {
    const rating = skillRating(s);
    return rating > 0 ? `${s.text} (${getSkillLevelLabel(rating)})` : s.text;
  });
  const sideMap = {
    skills: skillItems.length > 0 ? endGroup([
      sideHeading('skills', 'Skills'),
      ...skillItems.map((t, i) => sideItem(t, `skill-${i}`)),
    ]) : [],
    hobbies: hobbyBlocks.length > 0 ? endGroup([
      sideHeading('hobbies', 'Interests'),
      ...hobbyBlocks.map((b, i) => sideItem(b.text, `hobby-${i}`)),
    ]) : [],
  };

  /* ------------------------------ Pagination ------------------------------- */
  const mainBlocks = mainOrder.flatMap((key) => markSection(edit, key, mainMap[key] || []));
  const sideBlocks = [...personalBlocks, ...sideOrder.flatMap((key) => markSection(edit, key, sideMap[key] || []))];
  // Each column is measured and split on its own; the page count is the larger of the two.
  const main = usePaginatedBlocks(mainBlocks, MAIN_MAX);
  const side = usePaginatedBlocks(sideBlocks, SIDE_MAX);
  const pageCount = Math.max(main.pages.length, side.pages.length);

  return (
    <>
      <div ref={main.measureContainerRef} className="pointer-events-none absolute flex flex-col" style={{ top: -9999, left: -9999, width: MAIN_CONTENT_W, fontFamily: SANS }}>
        {main.measureContent}
      </div>
      <div ref={side.measureContainerRef} className="pointer-events-none absolute flex flex-col" style={{ top: -9999, left: -9999, width: SIDE_CONTENT_W, fontFamily: SANS }}>
        {side.measureContent}
      </div>

      {Array.from({ length: pageCount }, (_, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pageCount}>
          <div
            className="relative flex h-full w-full bg-white text-left"
            style={{ fontFamily: SANS, color: INK, WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }}
          >
            {/* Sidebar */}
            <div
              className="flex shrink-0 flex-col"
              style={{ width: SIDE_W, backgroundColor: accent, color: onAccent, padding: `${SIDE_PAD.top}px ${SIDE_PAD.right}px ${SIDE_PAD.bottom}px ${SIDE_PAD.left}px` }}
            >
              {index === 0 && personal?.photo && (
                <div {...editAttrs(edit, 'personal')} className="shrink-0" style={{ marginBottom: 22 }}>
                  <ResumePhoto src={personal.photo} style={personal.photoStyle} borderColor={onAccent} />
                </div>
              )}
              <div ref={index === 0 ? side.firstBodyRef : undefined} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {side.pages[index]}
              </div>
            </div>

            {/* Main column */}
            <div className="flex min-w-0 flex-1 flex-col" style={{ padding: `${MAIN_PAD.top}px ${MAIN_PAD.right}px ${MAIN_PAD.bottom}px ${MAIN_PAD.left}px` }}>
              {index === 0 && (
                <div {...editAttrs(edit, 'personal')} className="shrink-0" style={{ marginBottom: 24 }}>
                  <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.22em', textTransform: 'uppercase', color: accentText }}>Curriculum Vitae</p>
                  <h1 className="break-words" style={{ marginTop: 6, fontSize: nameSize, fontWeight: 800, lineHeight: 1.08, letterSpacing: '-0.02em', color: INK }}>
                    {displayName}
                  </h1>
                  {professionParts.length > 0 && (
                    <p style={{ marginTop: 6, fontSize: 14, fontWeight: 600, color: MUTED }}>{professionParts.join(' | ')}</p>
                  )}
                  <div aria-hidden="true" style={{ marginTop: 14, width: 56, height: 4, backgroundColor: accent }} />
                </div>
              )}
              <div ref={index === 0 ? main.firstBodyRef : undefined} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                {main.pages[index]}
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

export default SASidebarTemplate;
