import React from 'react';
import { parseBlocks, renderInline } from '../Sections/richText';
import { getSkillLevelLabel } from '../Sections/SkillsField';
import { languageLevelInfo } from '../Sections/LanguageLevelSelect';
import { formatRange } from '../Sections/dateFormat';
import {
  PAGE_WIDTH_PX,
  PAGE_HEIGHT_PX,
  jobDates,
  skillRating,
  usePaginatedBlocks,
  A4Page,
} from './templateShared';

/*
 * Shared pieces of the five former "Plain" templates (prestige-ivory-alt, corporate-legacy, cyber-matrix,
 * bordeaux-elite, legacy-elite). They are deliberately bare: white page, black text, no photo frames, no icons, no
 * coloured blocks. The accent colour only draws thin rules and the profession line.
 *
 *   buildPlainModel(props)      the resume as plain data (strings and small objects), the same for every layout
 *   buildSections(model, kit)   turns that data into flat lists of elements, one list per section key, using
 *                               the layout's own "kit" of drawing functions:
 *
 *       kit.section(key, title, rows)   heading + rows, closed with the gap before the next section
 *       kit.entry(kind, id, spec)       one job / school / project / certificate / reference as a list of
 *                                       elements. spec = { title, subtitle, place, dates, body }
 *       kit.lines(text, keyPrefix)      the rich-text lines (bullets, bold, italic) of a text block
 *       kit.list(key, items)            skills ('skills') and languages ('languages'): items are { name, level }
 *
 *   PlainSinglePage             the A4 pages + auto-pagination for a one-column layout
 *
 * Every element a kit returns is a plain DOM element (div, p, h3 ...), because the paginator tags each one as
 * an "atom". An <h3> is kept together with the element after it, so entry heads use h3. Spacing BELOW an
 * element must be a Tailwind mb-* class (never an inline margin) so padLast() can replace it at the end of
 * a group.
 */

export const SECTION_TITLES = {
  summary: 'Summary',
  experience: 'Work Experience',
  education: 'Education',
  certificates: 'Certificates',
  skills: 'Skills',
  projects: 'Projects',
  languages: 'Languages',
  hobbies: 'Hobbies & Interests',
  references: 'References',
};

/* --------------------------------- Helpers -------------------------------- */

// Text, or a list of lines (the template picker's demo data passes arrays), as one string.
const asText = (value, bulletLines = false) => {
  if (Array.isArray(value)) {
    return value.filter(Boolean).map((v) => (bulletLines ? `- ${v}` : String(v))).join('\n');
  }
  return value == null ? '' : String(value);
};

// Always printed as "Jan 2020" / "Jan 2020 – Present", like every other template (see dateFormat.js).
const dateText = (value) => (value ? formatRange(String(value)) : '');

const jobDateText = (job) => dateText(jobDates(job) || job.date);

const jobPlace = (job) => [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(' \u00b7 ');

// Personal details travel in the same list as the contact lines ("Born: ...", "Nationality: ...").
const DETAIL_RE = /^(born|date of birth|dob|nationality|citizenship|gender|sex|marital status|civil status|driver'?s?\s+licen[cs]e|driving\s+licen[cs]e)\b/i;

const splitContact = (contactList) => {
  const lines = (contactList || []).filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim());
  return {
    contact: lines.filter((l) => !DETAIL_RE.test(l)),
    details: lines.filter((l) => DETAIL_RE.test(l)),
  };
};

// "Name | Name" -> ['Name', 'Name']
const professionParts = (profession) => String(profession || '').split('|').map((p) => p.trim()).filter(Boolean);

// A name that is long is set a little smaller so it stays on one or two lines.
const nameSizeFor = (name, large = 30, medium = 26, small = 22) => (name.length <= 18 ? large : name.length <= 26 ? medium : small);

/* ------------------------------ The data model ----------------------------- */
const buildPlainModel = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates } = props;
  const { contact, details } = splitContact(contactList);
  const name = String(fullName || '').trim() || 'Your Name';

  const experience = (jobs || []).filter(Boolean).map((job, i) => ({
    id: job.id != null ? job.id : `job-${i}`,
    title: job.title || job.employer || '',
    subtitle: job.title ? (job.employer || '') : '',
    place: jobPlace(job),
    dates: jobDateText(job),
    body: asText(job.achievements != null ? job.achievements : job.description, true),
  })).filter((j) => j.title);

  const education = (educations || []).filter(Boolean).map((ed, i) => {
    const degree = [ed.degree, ed.field].filter(Boolean).join(', ');
    return {
      id: ed.id != null ? ed.id : `edu-${i}`,
      title: degree || ed.institution || '',
      subtitle: degree ? (ed.institution || '') : '',
      place: ed.location || '',
      dates: dateText(ed.date),
      body: asText(ed.achievements, true),
    };
  }).filter((e) => e.title);

  const skills = (namedSkills || []).filter((s) => s && s.text).map((s) => {
    const rating = skillRating(s);
    return { name: s.text, level: rating > 0 ? getSkillLevelLabel(rating) : '' };
  });

  const languageList = languages && languages.enabled
    ? (languages.items || []).filter((l) => l && l.name).map((l) => ({ name: l.name, level: languageLevelInfo(l).label }))
    : [];

  const projectList = projects && projects.enabled
    ? (projects.items || []).filter((p) => p && (p.title || p.description)).map((p, i) => ({
      id: p.id != null ? p.id : `project-${i}`,
      title: p.title || '',
      subtitle: '',
      place: p.link || '',
      dates: '',
      body: asText(p.description, true),
    }))
    : [];

  const certificateList = certificates && certificates.enabled
    ? (certificates.items || []).filter((c) => c && (c.name || c.issuer)).map((c, i) => ({
      id: c.id != null ? c.id : `certificate-${i}`,
      title: c.name || c.issuer,
      subtitle: c.name && c.issuer ? c.issuer : '',
      place: c.link || '',
      dates: dateText(c.date || c.year),
      body: asText(c.description, true),
    }))
    : [];

  let referenceBlock = null;
  if (references && references.enabled) {
    const items = (references.items || []).filter((r) => r && r.name).map((r, i) => ({
      id: r.id != null ? r.id : `reference-${i}`,
      title: r.name,
      subtitle: [r.title || r.relationship, r.company].filter(Boolean).join(', '),
      place: '',
      dates: '',
      body: [r.phone, r.email, r.contact].filter(Boolean).join(' \u00b7 '),
    }));
    if (references.availableUponRequest || items.length > 0) {
      referenceBlock = { upon: Boolean(references.availableUponRequest), items };
    }
  }

  return {
    name,
    profession: professionParts(personal && personal.profession).join(' | '),
    contact,
    details,
    summary: asText(summary).trim(),
    experience,
    education,
    skills,
    languages: languageList,
    hobbies: hobbies && hobbies.enabled ? asText(hobbies.text).trim() : '',
    projects: projectList,
    certificates: certificateList,
    references: referenceBlock,
  };
};

/* ---------------------------- Rich-text lines ----------------------------- */
// One flat element per bullet / paragraph, so a long list can split across pages. `gap` is an mb-* class.
const richLines = (text, keyPrefix, { size = 12, color = '#374151', lineHeight = 1.5, gap = 'mb-1' } = {}) =>
  parseBlocks(text).map((block, i) => {
    const key = `${keyPrefix}-${i}`;
    return block.bullet ? (
      <div key={key} className={`flex gap-2 ${gap}`} style={{ fontSize: size, lineHeight, color }}>
        <span aria-hidden="true" className="shrink-0 select-none">&bull;</span>
        <span className="min-w-0 break-words">{renderInline(block.text, key)}</span>
      </div>
    ) : (
      <p key={key} className={`break-words ${gap}`} style={{ fontSize: size, lineHeight, color }}>
        {renderInline(block.text, key)}
      </p>
    );
  });

/* ------------------------------ Section builder ---------------------------- */
const buildSections = (m, kit) => {
  const { section, entry, lines, list } = kit;
  const entries = (kind, items) => items.flatMap((item) => entry(kind, item.id, item));

  return {
    summary: m.summary ? section('summary', SECTION_TITLES.summary, lines(m.summary, 'summary')) : [],
    experience: m.experience.length > 0 ? section('experience', SECTION_TITLES.experience, entries('job', m.experience)) : [],
    education: m.education.length > 0 ? section('education', SECTION_TITLES.education, entries('education', m.education)) : [],
    certificates: m.certificates.length > 0 ? section('certificates', SECTION_TITLES.certificates, entries('certificate', m.certificates)) : [],
    skills: m.skills.length > 0 ? section('skills', SECTION_TITLES.skills, list('skills', m.skills)) : [],
    projects: m.projects.length > 0 ? section('projects', SECTION_TITLES.projects, entries('project', m.projects)) : [],
    languages: m.languages.length > 0 ? section('languages', SECTION_TITLES.languages, list('languages', m.languages)) : [],
    hobbies: m.hobbies ? section('hobbies', SECTION_TITLES.hobbies, lines(m.hobbies, 'hobbies')) : [],
    references: m.references
      ? section(
        'references',
        SECTION_TITLES.references,
        m.references.upon ? lines('Available upon request.', 'references-note') : entries('reference', m.references.items),
      )
      : [],
  };
};

// "React (Expert)" for a skill or language with a level, "React" without one.
const withLevel = (item) => (item.level ? `${item.name} (${item.level})` : item.name);

/* ------------------------------ One-column pages --------------------------- */
const EMPTY_NOTE = 'Nothing entered yet \u2014 fill in a few steps to see them appear here.';

const PlainSinglePage = ({ blocks, padX, padTop, padBottom, ink, paper, fontFamily, isEmpty }) => {
  // The most a page's content can hold; the paginator keeps a further 48px clear above the page number.
  const main = usePaginatedBlocks(blocks, PAGE_HEIGHT_PX - padTop - padBottom);
  const pageCount = main.pages.length;
  return (
    <>
      <div
        ref={main.measureContainerRef}
        className="absolute top-[-9999px] left-[-9999px] pointer-events-none text-left"
        style={{ width: PAGE_WIDTH_PX - padX * 2, fontFamily }}
      >
        {main.measureContent}
      </div>

      {Array.from({ length: pageCount }, (_, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pageCount}>
          <div className="relative w-full h-full text-left" style={{ color: ink, backgroundColor: paper, fontFamily }}>
            <div
              ref={index === 0 ? main.firstBodyRef : undefined}
              className="w-full h-full overflow-hidden"
              style={{ padding: `${padTop}px ${padX}px ${padBottom}px` }}
            >
              {main.pages[index]}
              {isEmpty && index === 0 && (
                <p className="text-xs text-slate-400 italic mt-10">{EMPTY_NOTE}</p>
              )}
            </div>
          </div>
        </A4Page>
      ))}
    </>
  );
};

export {
  asText,
  dateText,
  splitContact,
  professionParts,
  nameSizeFor,
  buildPlainModel,
  buildSections,
  richLines,
  withLevel,
  PlainSinglePage,
  EMPTY_NOTE,
};
