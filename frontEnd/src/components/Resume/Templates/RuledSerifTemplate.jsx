import React from 'react';
import { renderAchievements } from '../Sections/richText';
import { languageLevelInfo } from '../Sections/LanguageLevelSelect';
import { getSkillLevelLabel } from '../Sections/SkillsField';
import {
  jobDates,
  skillRating,
  usePaginatedBlocks,
  A4Page,
  padLast,
  endGroup,
  markSection,
  renderExtraSections,
} from './templateShared';
import renderCertificates from '../Sections/renderCertificates';

/* ------------------------------ Design tokens ------------------------------ */
// "Ruled Serif" layout:
//  - ONE column, centred name block between a thin top rule and a thick grey rule
//  - capitals serif name, capitals accent-coloured job title, one centred contact line
//  - every section heading is centred capitals with a thin rule running out to both sides
//  - skills in two bulleted columns; entries are "Bold title, dates" over "Bold employer – location"
const INK = '#1F2430';        // headings, names, main text
const MUTED = '#5D6673';      // secondary text
const RULE = '#C4C7CC';       // thin grey rules beside the section headings
const RULE_HEAVY = '#8A8D93'; // thick rule under the name block
const PAPER = '#FFFFFF';      // page background
const MAIN_W = 706;           // px  -> 794 - 44 - 44
const SERIF = '"Source Serif 4", "Merriweather", Georgia, "Times New Roman", serif';

// Darkens a #rgb / #rrggbb colour. Used so accent-coloured TEXT stays readable on white.
const darken = (color, amount) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return '#334155';
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((ch) => ch + ch).join('');
  const n = parseInt(hex, 16);
  const channel = (v) => Math.round(v * (1 - amount)).toString(16).padStart(2, '0');
  return `#${channel((n >> 16) & 255)}${channel((n >> 8) & 255)}${channel(n & 255)}`;
};

const RuledSerifTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, accentColor, sectionOrder, edit } = props;

  const accentText = darken(accentColor, 0.25);   // accent used for text

// Real capitals, not font-variant small-caps: Chromium's PDF export splits small-caps text into separate runs
// ("W ork H istory", "T handi N kosi"), which an ATS cannot match to a section name or read as the person's name.
  // Every entry is a FLAT list of elements: no <section>, no wrapper divs.
  // The shared renderers (projects, references, certificates) use this same class, so their headings match.
  const headingClass = 'flex items-center gap-3 text-[12px] text-center mt-1 mb-3 before:flex-1 before:h-px before:bg-[#C4C7CC] after:flex-1 after:h-px after:bg-[#C4C7CC]';
  const headingStyle = { color: MUTED, fontFamily: SERIF, textTransform: 'uppercase', fontWeight: 400, letterSpacing: '0.06em' };
  const heading = (key, text) => (
    <h3 key={`${key}-h`} className={headingClass} style={headingStyle}>{text}</h3>
  );

  // One entry (job or education): "Bold first, rest" on the first line, "Bold second – place" on the second.
  const entry = (kind, item, firstBold, firstRest, secondBold, secondRest) => padLast([
    <p key={`${kind}-${item.id}-first`} className="text-[12px] leading-snug mb-0.5" style={{ color: INK }}>
      <span className="font-bold">{firstBold}</span>
      {firstRest && <span style={{ color: MUTED }}>{firstBold ? ', ' : ''}{firstRest}</span>}
    </p>,
    (secondBold || secondRest) && (
      <p key={`${kind}-${item.id}-second`} className="text-[12px] leading-snug mb-1.5" style={{ color: INK }}>
        <span className="font-bold">{secondBold}</span>
        {secondRest && <span style={{ color: MUTED }}>{secondBold ? ' – ' : ''}{secondRest}</span>}
      </p>
    ),
    ...renderAchievements(item.achievements, `${kind}-${item.id}-ach`),
  ], 'mb-4');

  // Skills: two bulleted columns. Languages: the same grid, with the level written out in brackets.
  const skillItems = namedSkills.map((s) => {
    const rating = skillRating(s);
    return rating > 0 ? `${s.text} (${getSkillLevelLabel(rating)})` : s.text;
  });
  const languageItems = (languages?.items || []).filter((l) => l.name).map((l) => {
    const { label } = languageLevelInfo(l);
    return label ? `${l.name} (${label})` : l.name;
  });
  const hasHobbies = Boolean(hobbies?.enabled && hobbies.text && String(hobbies.text).trim());
  const bulletGrid = (key, items) => (
    <ul key={key} className="grid grid-cols-2 gap-x-10 gap-y-2 pl-1 mb-1">
      {items.map((text, i) => (
        <li key={`${key}-${i}`} className="flex items-start gap-3 text-[12px] leading-snug" style={{ color: INK }}>
          <span aria-hidden="true" className="mt-[7px] w-[3px] h-[3px] rounded-full shrink-0" style={{ backgroundColor: INK }} />
          <span className="break-words min-w-0">{text}</span>
        </li>
      ))}
    </ul>
  );

  const mainMap = {
    summary: summary ? endGroup([
      heading('summary', 'Professional Summary'),
      ...renderAchievements(summary, 'summary'),
    ]) : [],
    skills: skillItems.length > 0 ? endGroup([
      heading('skills', 'Skills'),
      bulletGrid('skills-list', skillItems),
    ]) : [],
    experience: jobs.length > 0 ? endGroup([
      heading('experience', 'Work History'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(', ');
        return entry('job', job, job.title, jobDates(job), job.employer, place);
      }),
    ]) : [],
    education: educations.length > 0 ? endGroup([
      heading('education', 'Education'),
      ...educations.flatMap((ed) => {
        const rest = [ed.field, ed.date].filter(Boolean).join(', ');
        return entry('education', ed, ed.degree, rest, ed.institution, ed.location);
      }),
    ]) : [],
    languages: languageItems.length > 0 ? endGroup([
      heading('languages', 'Languages'),
      bulletGrid('languages-list', languageItems),
    ]) : [],
    hobbies: hasHobbies ? endGroup([
      heading('hobbies', 'Hobbies & Interests'),
      ...renderAchievements(hobbies.text, 'hobbies'),
    ]) : [],
  };

  // Projects, references and certificates come from the shared renderers, which draw their own heading.
  const extras = {
    ...renderExtraSections({ projects, references, headingClass, headingStyle }),
    ...renderCertificates({ certificates, headingClass, headingStyle }),
  };

  /* ------------------------------- Page header ------------------------------ */
  const displayName = (fullName || 'Your Name').trim();
  const nameSize = displayName.length <= 18 ? 30 : displayName.length <= 26 ? 26 : 22;
  const professionParts = (personal.profession || '').split('|').map((p) => p.trim()).filter(Boolean);

  const headerBlocks = markSection(edit, 'personal', [
    <div key="page-header" className="text-center mb-5">
      <div className="pt-3 pb-4 border-t" style={{ borderColor: RULE }}>
        <h1 className="break-words" style={{ fontFamily: SERIF, textTransform: 'uppercase', fontSize: nameSize, fontWeight: 700, lineHeight: 1.15, letterSpacing: '0.04em', color: INK }}>
          {displayName}
        </h1>
        {professionParts.length > 0 && (
          <p className="mt-2 text-[14px] font-semibold leading-relaxed" style={{ fontFamily: SERIF, textTransform: 'uppercase', letterSpacing: '0.05em', color: accentText }}>
            {professionParts.join(' | ')}
          </p>
        )}
      </div>
      <div style={{ height: 4, backgroundColor: RULE_HEAVY }} />
      {contactList.length > 0 && (
        <p className="mt-3 text-[10.5px] leading-relaxed break-words" style={{ color: INK }}>
          {contactList.join('  \u25C6  ')}
        </p>
      )}
    </div>,
  ]);

  const mainBlocks = [
    ...headerBlocks,
    ...sectionOrder.flatMap((key) => markSection(
      edit,
      key,
      mainMap[key] || extras[key] || [],
    )),
  ];

  /* ------------------------------ Pagination ------------------------------- */
  const main = usePaginatedBlocks(mainBlocks, 1020);
  const pageCount = main.pages.length;

  return (
    <>
      <div ref={main.measureContainerRef} className="absolute top-[-9999px] left-[-9999px] pointer-events-none" style={{ width: MAIN_W }}>
        {main.measureContent}
      </div>

      {Array.from({ length: pageCount }, (_, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pageCount}>
          <div className="relative w-full h-full text-left" style={{ color: INK, backgroundColor: PAPER, fontFamily: SERIF }}>
            <div
              ref={index === 0 ? main.firstBodyRef : undefined}
              className="w-full h-full overflow-hidden"
              style={{ padding: '32px 44px' }}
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

export default RuledSerifTemplate;
