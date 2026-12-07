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
 * SA Heritage (id: sa-heritage). A refined take on the South African standard CV.
 *
 * It keeps the layout South African employers know (a "Curriculum Vitae" title, Career Objective, a "Label : value"
 * Personal Details block, Work Experience, Education as Tertiary and Secondary, Skills, Interests, References with
 * contact numbers) and sets it with care: a centred serif header over a double rule with a small diamond, section
 * headings in spaced serif capitals between two hairlines, dotted leaders under the Personal Details, italic
 * employer lines and dates, and antique gold as the default accent. Every corner is square and there is no frame.
 *
 *   header   CURRICULUM VITAE, name, profession and the photo (if there is one), centred, page 1 only
 *   body     Career Objective, Personal Details, then the other sections in the user's order
 *   text     one column of real text. No icons and no rating dots: a skill's level is written in brackets and the
 *            languages are written in Personal Details, so an applicant tracking system reads everything.
 *
 * Everything in the body is a FLAT list of plain elements, so long sections split cleanly across pages.
 *
 * Register: id 'sa-heritage' in Templates/index.js, DEFAULT_ACCENT in templateShared.jsx, SKILL_LEVEL_DISPLAY in
 * templateSkillLevels.js, the 'sa-traditional' group in TemplateThumbs.jsx and TemplateShowcase.jsx.
 */

/* ------------------------------ Design tokens ------------------------------ */
const SERIF = `'Playfair Display', Georgia, 'Times New Roman', 'Liberation Serif', serif`;
const SANS = `'Inter', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif`;
const FONT_LINK_ID = 'sa-heritage-font-link';
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,400;1,500&display=swap';

const INK = '#1a1a1a';
const MUTED = '#5d5d5d';
const FALLBACK_ACCENT = '#b08a3e'; // antique gold

// Geometry (px). The hidden measuring box must be exactly as wide as the body.
const PAD_X = 58;
const PAD_TOP = 46;
const PAD_BOTTOM = 50;
const CONTENT_W = PAGE_WIDTH_PX - PAD_X * 2;
const MAX_HEIGHT = PAGE_HEIGHT_PX - PAD_TOP - PAD_BOTTOM; // pages 2+

const SAHeritageTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;
  const accent = props.accentColor || DEFAULT_ACCENT['sa-heritage'] || FALLBACK_ACCENT;
  const accentText = accentTextColor(accent, 0.1); // the accent as text on white (a light gold is deepened)
  const hair = tint(accent, 0.55);                 // hairlines and dotted leaders

  // Playfair Display and Inter, added once. Georgia / Times and Arial take over where they cannot load.
  useEffect(() => {
    if (typeof document === 'undefined' || document.getElementById(FONT_LINK_ID)) return;
    const link = document.createElement('link');
    link.id = FONT_LINK_ID;
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    document.head.appendChild(link);
  }, []);

  /* ----------------------------- Building blocks ----------------------------- */
  const diamond = (key, size = 6) => (
    <span key={key} aria-hidden="true" className="shrink-0" style={{ width: size, height: size, backgroundColor: accent, transform: 'rotate(45deg)' }} />
  );

  // Section heading: spaced serif capitals between two hairlines, with a small diamond on each side of the words.
  // An <h3>, so the paginator keeps it with the element that follows.
  const heading = (key, text) => (
    <h3
      key={`${key}-h`}
      className="flex shrink-0 items-center gap-3 mb-3"
      style={{ fontFamily: SERIF, fontSize: 14.5, fontWeight: 600, letterSpacing: '0.2em', textTransform: 'uppercase', color: INK }}
    >
      <span aria-hidden="true" className="flex-1" style={{ height: 1, backgroundColor: hair }} />
      {diamond('l', 5)}
      <span>{text}</span>
      {diamond('r', 5)}
      <span aria-hidden="true" className="flex-1" style={{ height: 1, backgroundColor: hair }} />
    </h3>
  );

  // Tertiary / Secondary label inside Education.
  const subheading = (key, text) => (
    <h3
      key={key}
      className="flex shrink-0 items-center gap-2 mb-2"
      style={{ fontFamily: SERIF, fontSize: 12.5, fontWeight: 600, fontStyle: 'italic', letterSpacing: '0.04em', color: accentText }}
    >
      {diamond('d', 5)}
      <span>{text}</span>
    </h3>
  );

  // One entry: the title with its date on the right (italic serif), an italic accent line under it, then the text.
  // The head is an <h3> so it never sits alone at the bottom of a page.
  const entryHead = (key, title, date, meta) => (
    <h3 key={key} className="shrink-0 mb-1.5" style={{ fontWeight: 400 }}>
      <span className="flex items-baseline justify-between gap-4">
        <span className="min-w-0 break-words" style={{ fontFamily: SANS, fontSize: 13.5, fontWeight: 700, lineHeight: 1.3, color: INK }}>{title}</span>
        {date ? <span className="shrink-0 whitespace-nowrap" style={{ fontFamily: SERIF, fontSize: 12.5, fontStyle: 'italic', color: MUTED }}>{date}</span> : null}
      </span>
      {meta ? <span className="mt-0.5 block break-words" style={{ fontFamily: SERIF, fontSize: 13, fontStyle: 'italic', fontWeight: 500, color: accentText }}>{meta}</span> : null}
    </h3>
  );

  const entry = (id, title, date, meta, text) => padLast([
    entryHead(`${id}-head`, title, date, meta),
    ...renderAchievements(text, `${id}-text`),
  ], 'mb-4');

  // Two items per row, each with a small diamond bullet (Skills, Interests).
  const bulletCell = (text, key) => (
    <div className="relative min-w-0 break-words" style={{ paddingLeft: 16, fontSize: 12, lineHeight: 1.6, color: INK }}>
      <span aria-hidden="true" className="absolute" style={{ left: 2, top: 8, width: 5, height: 5, backgroundColor: accent, transform: 'rotate(45deg)' }} />
      {renderInline(text, key)}
    </div>
  );
  const bulletRows = (keyPrefix, items) => {
    const rows = [];
    for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
    return rows.map((row, i) => (
      <div key={`${keyPrefix}-row-${i}`} className="grid shrink-0" style={{ gridTemplateColumns: '1fr 1fr', columnGap: 28 }}>
        {bulletCell(row[0], `${keyPrefix}-${i * 2}`)}
        {row[1] ? bulletCell(row[1], `${keyPrefix}-${i * 2 + 1}`) : <div />}
      </div>
    ));
  };

  /* ------------------------------ Personal Details ------------------------------ */
  // "Label : value", two to a row, each with a dotted leader underneath. Long values (languages, address) take a row.
  const personalRows = buildPersonalRows({ fullName, contactList, languages, sectionOrder });
  const personalBlocks = personalRows.length > 0 ? markSection(edit, 'personal', endGroup([
    heading('personal', 'Personal Details'),
    <div key="personal-grid" className="grid shrink-0" style={{ gridTemplateColumns: '1fr 1fr', columnGap: 36 }}>
      {personalRows.map((row, i) => (
        <div
          key={`personal-${i}`}
          className="flex min-w-0"
          style={{ gridColumn: row.wide ? '1 / -1' : undefined, padding: '5px 0', borderBottom: `1px dotted ${hair}`, fontSize: 12.5, lineHeight: 1.45 }}
        >
          <span className="shrink-0" style={{ width: 130, fontWeight: 600, color: INK }}>{row.label}</span>
          <span className="shrink-0" style={{ width: 12, color: accentText, fontWeight: 600 }}>:</span>
          <span className="min-w-0 break-words" style={{ fontWeight: row.bold ? 700 : 400, color: INK }}>{row.value}</span>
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
    <div key={`reference-${r.id}`} className="min-w-0 break-words" style={{ borderTop: `2px solid ${accent}`, paddingTop: 8, color: INK }}>
      <p style={{ fontFamily: SERIF, fontSize: 13.5, fontWeight: 700, lineHeight: 1.3 }}>{r.name}</p>
      {r.relationship && <p style={{ fontFamily: SERIF, fontSize: 12.5, fontStyle: 'italic', color: MUTED, lineHeight: 1.4 }}>{r.relationship}</p>}
      {r.contact && <p style={{ fontSize: 12, fontWeight: 600, color: accentText, lineHeight: 1.5 }}>Contact: {r.contact}</p>}
    </div>
  );
  const referenceRows = () => {
    const rows = [];
    for (let i = 0; i < referenceItems.length; i += 2) rows.push(referenceItems.slice(i, i + 2));
    return rows.map((row, i) => (
      <div key={`reference-row-${i}`} className="grid shrink-0 mb-4" style={{ gridTemplateColumns: '1fr 1fr', columnGap: 36 }}>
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
        ? [<p key="references-note" className="shrink-0" style={{ fontFamily: SERIF, fontSize: 12.5, fontStyle: 'italic', color: INK }}>Available on request.</p>]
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
  const nameSize = displayName.length <= 18 ? 40 : displayName.length <= 26 ? 33 : 27;
  const professionParts = (personal?.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

  // The double rule: heavy line over a hairline, with a diamond in the middle.
  const doubleRule = (
    <div aria-hidden="true" className="relative" style={{ height: 6 }}>
      <div className="absolute left-0 right-0 top-0" style={{ height: 3, backgroundColor: accent }} />
      <div className="absolute left-0 right-0" style={{ top: 5, height: 1, backgroundColor: hair }} />
    </div>
  );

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
            {index === 0 ? (
              <div {...editAttrs(edit, 'personal')} className="shrink-0 text-center" style={{ marginBottom: 24 }}>
                {personal?.photo && (
                  <div className="flex justify-center" style={{ marginBottom: 14 }}>
                    <ResumePhoto src={personal.photo} style={personal.photoStyle} borderColor={accent} />
                  </div>
                )}
                <div className="flex items-center justify-center gap-4" style={{ marginBottom: 8 }}>
                  <span aria-hidden="true" className="flex-1" style={{ height: 1, backgroundColor: hair }} />
                  <p style={{ fontFamily: SERIF, fontSize: 11.5, fontWeight: 600, letterSpacing: '0.38em', textTransform: 'uppercase', color: accentText }}>Curriculum Vitae</p>
                  <span aria-hidden="true" className="flex-1" style={{ height: 1, backgroundColor: hair }} />
                </div>
                <h1 className="break-words" style={{ fontFamily: SERIF, fontSize: nameSize, fontWeight: 700, lineHeight: 1.12, letterSpacing: '0.01em', color: INK }}>
                  {displayName}
                </h1>
                {professionParts.length > 0 && (
                  <p style={{ marginTop: 6, fontFamily: SERIF, fontSize: 15, fontStyle: 'italic', color: MUTED }}>{professionParts.join('  ·  ')}</p>
                )}
                <div className="relative" style={{ marginTop: 16 }}>
                  {doubleRule}
                  <span aria-hidden="true" className="absolute bg-white" style={{ left: '50%', top: -3, width: 12, height: 12, marginLeft: -6, border: `1px solid ${accent}`, transform: 'rotate(45deg)' }} />
                </div>
              </div>
            ) : (
              <div aria-hidden="true" className="absolute" style={{ left: PAD_X, right: PAD_X, top: 24 }}>{doubleRule}</div>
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

export default SAHeritageTemplate;
