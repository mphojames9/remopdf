import React from 'react';
import { parseBlocks, renderInline } from '../Sections/richText';
import { getSkillLevelLabel } from '../Sections/SkillsField';
import { languageLevelInfo } from '../Sections/LanguageLevelSelect';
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
// Classic centred layout with centred, ruled section headings (black & white, one column):
//  - dark rule at the top, centred capitals serif name, thin rule, centred contact line
//  - bold section headings with a thin grey rule underneath
//  - skills as a two-column bullet grid
//  - work history: "Title, dates" in bold, "Employer – Location" in italics, then round bullets
const INK = '#2B2B2B';
const MUTED = '#4A4A4A';
const RULE = '#BDBDBD';
const PAPER = '#FFFFFF';
const MAIN_W = 706; // 794 - 44 - 44
const SERIF = '"Cambria", "Source Serif 4", Georgia, "Times New Roman", serif';
const SANS = '"Calibri", "Carlito", "Segoe UI", Arial, sans-serif';

const ClassicRuledHeadingsTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;

// Real capitals, not font-variant small-caps: Chromium's PDF export splits small-caps text into separate runs
// ("W ork H istory", "T handi N kosi"), which an ATS cannot match to a section name or read as the person's name.
  // Extras (projects, references, certificates) draw their own heading from this class: centred capitals.
  const headingClass = 'text-[11.5px] text-center pb-1 mb-2 border-b';
  const headingStyle = { color: INK, borderColor: RULE, fontFamily: SERIF, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 };
  // Own sections: the title sits in the middle with a thin rule running out to both sides.
  const heading = (key, text) => (
    <div key={`${key}-h`} className="flex items-center gap-3 mt-1 mb-2.5">
      <span className="flex-1 border-t" style={{ borderColor: RULE }} />
      <h3 className="text-[11.5px]" style={{ color: INK, fontFamily: SERIF, textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 600 }}>{text}</h3>
      <span className="flex-1 border-t" style={{ borderColor: RULE }} />
    </div>
  );

  // Round bullets / paragraphs, one flat element each (so long lists can split across pages).
  const bullets = (text, keyPrefix) =>
    parseBlocks(text).map((block, i) => {
      const key = `${keyPrefix}-${i}`;
      return block.bullet ? (
        <div key={key} className="flex gap-2 text-[11.5px] leading-[1.45] mb-1 pl-3" style={{ color: INK }}>
          <span aria-hidden="true" className="shrink-0 select-none">•</span>
          <span className="min-w-0 break-words">{renderInline(block.text, key)}</span>
        </div>
      ) : (
        <p key={key} className="text-[11.5px] leading-[1.5] mb-1.5" style={{ color: INK }}>{renderInline(block.text, key)}</p>
      );
    });

  // One entry: "**Title**, dates" then "**Employer** – location", then the bullets.
  const entry = (kind, item, first, secondBold, secondRest, dates) => padLast([
    <p key={`${kind}-${item.id}-first`} className="text-[11.5px] leading-snug" style={{ color: INK }}>
      <strong className="font-bold">{first}</strong>{dates ? `, ${dates}` : ''}
    </p>,
    (secondBold || secondRest) && (
      <p key={`${kind}-${item.id}-second`} className="text-[11.5px] leading-snug mb-1.5" style={{ color: INK }}>
        {secondBold && <strong className="font-bold">{secondBold}</strong>}
        {secondBold && secondRest ? ' – ' : ''}{secondRest}
      </p>
    ),
    ...bullets(item.achievements, `${kind}-${item.id}-ach`),
  ], 'mb-3.5');

  // Skills / languages: two-column bullet grid, read left to right.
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
    <div key={key} className="grid grid-cols-2 gap-x-8 gap-y-1 pl-3">
      {items.map((item, i) => (
        <div key={`${key}-${i}`} className="flex gap-2 text-[11.5px] leading-[1.45]" style={{ color: INK }}>
          <span aria-hidden="true" className="shrink-0 select-none">•</span>
          <span className="min-w-0 break-words">{item}</span>
        </div>
      ))}
    </div>
  );

  const mainMap = {
    summary: summary ? endGroup([
      heading('summary', 'Professional Summary'),
      ...bullets(summary, 'summary'),
    ]) : [],
    skills: skillItems.length > 0 ? endGroup([
      heading('skills', 'Skills'),
      bulletGrid('skills-list', skillItems),
    ]) : [],
    experience: jobs.length > 0 ? endGroup([
      heading('experience', 'Work History'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(', ');
        return entry('job', job, job.title, job.employer, place, jobDates(job));
      }),
    ]) : [],
    education: educations.length > 0 ? endGroup([
      heading('education', 'Education'),
      ...educations.flatMap((ed) => {
        const degree = [ed.degree, ed.field].filter(Boolean).join(': ');
        return degree
          ? entry('education', ed, degree, ed.institution, ed.location, ed.date)
          : entry('education', ed, ed.institution, '', ed.location, ed.date);
      }),
    ]) : [],
    languages: languageItems.length > 0 ? endGroup([
      heading('languages', 'Languages'),
      bulletGrid('languages-list', languageItems),
    ]) : [],
    hobbies: hasHobbies ? endGroup([
      heading('hobbies', 'Hobbies & Interests'),
      ...bullets(hobbies.text, 'hobbies'),
    ]) : [],
  };

  const extras = {
    ...renderExtraSections({ projects, references, headingClass, headingStyle }),
    ...renderCertificates({ certificates, headingClass, headingStyle }),
  };

  /* ------------------------------- Page header ------------------------------ */
  const displayName = (fullName || 'Your Name').trim();
  const nameSize = displayName.length <= 18 ? 26 : displayName.length <= 26 ? 22 : 19;

  const headerBlocks = markSection(edit, 'personal', [
    <div key="page-header" className="text-center mb-5">
      <div className="pb-2 mb-2 border-b" style={{ borderColor: RULE }}>
        <h1 className="break-words" style={{ fontFamily: SERIF, fontSize: nameSize, fontWeight: 700, textTransform: 'uppercase', lineHeight: 1.15, letterSpacing: '0.04em', color: '#1A1A1A' }}>
          {displayName}
        </h1>
      </div>
      {contactList.length > 0 && (
        <p className="text-[10.5px] leading-relaxed break-words" style={{ color: MUTED, fontFamily: SERIF }}>
          {contactList.join('  •  ')}
        </p>
      )}
    </div>,
  ]);

  const mainBlocks = [
    ...headerBlocks,
    ...sectionOrder.flatMap((key) => markSection(edit, key, mainMap[key] || extras[key] || [])),
  ];

  /* ------------------------------ Pagination ------------------------------- */
  const main = usePaginatedBlocks(mainBlocks, 1020);
  const pageCount = main.pages.length;

  return (
    <>
      <div ref={main.measureContainerRef} className="absolute top-[-9999px] left-[-9999px] pointer-events-none" style={{ width: MAIN_W, fontFamily: SANS }}>
        {main.measureContent}
      </div>

      {Array.from({ length: pageCount }, (_, index) => (
        <A4Page key={index} pageNum={index + 1} totalPages={pageCount}>
          <div className="relative w-full h-full text-left" style={{ color: INK, backgroundColor: PAPER, fontFamily: SANS, borderTop: `3px solid ${MUTED}` }}>
            <div
              ref={index === 0 ? main.firstBodyRef : undefined}
              className="w-full h-full overflow-hidden"
              style={{ padding: '28px 44px' }}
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

export default ClassicRuledHeadingsTemplate;
