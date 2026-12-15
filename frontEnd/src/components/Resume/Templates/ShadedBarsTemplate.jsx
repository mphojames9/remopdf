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
// Left-aligned layout with shaded section bars (black & white, one column):
//  - bold name, tagline and one contact line at the top left
//  - each section title sits on a full-width light-grey bar
//  - skills as lines with a bold label ("Core Skills: ...")
//  - jobs / education: bold title with the date on the right, grey "Employer | Location" line, round bullets
const INK = '#2B2B2B';
const MUTED = '#4A4A4A';
const RULE = '#BDBDBD';
const BAR = '#E6E6E6';
const PAPER = '#FFFFFF';
const MAIN_W = 706; // 794 - 44 - 44
const SERIF = '"Cambria", "Source Serif 4", Georgia, "Times New Roman", serif';
const SANS = '"Calibri", "Carlito", "Segoe UI", Arial, sans-serif';

const ShadedBarsTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;

  const headingClass = 'text-[12.5px] font-bold px-2 py-1 mb-2.5';
  const headingStyle = { color: '#1A1A1A', backgroundColor: BAR, fontFamily: SANS };
  const heading = (key, text) => (
    <h3 key={`${key}-h`} className={headingClass} style={headingStyle}>{text}</h3>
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

  // One entry: bold title with the date at the right, grey second line, then the bullets.
  const entry = (kind, item, first, second, dates) => padLast([
    <div key={`${kind}-${item.id}-first`} className="flex justify-between items-baseline gap-3">
      <p className="text-[12px] font-bold leading-snug break-words" style={{ color: INK }}>{first}</p>
      {dates && <p className="text-[11px] whitespace-nowrap" style={{ color: MUTED }}>{dates}</p>}
    </div>,
    second && (
      <p key={`${kind}-${item.id}-second`} className="text-[11.5px] leading-snug mb-1.5" style={{ color: MUTED }}>{second}</p>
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
  // "Label: a, b, c" becomes its own line with a bold label; plain skills share one comma-separated line.
  const skillLines = (key, items) => {
    const labelled = items.filter((t) => /^[^:]{1,40}:\s*\S/.test(t));
    const plain = items.filter((t) => !labelled.includes(t));
    const lines = labelled.map((t) => {
      const i = t.indexOf(':');
      return { label: t.slice(0, i + 1), rest: t.slice(i + 1).trim() };
    });
    if (plain.length) lines.push({ label: '', rest: plain.join(', ') });
    return lines.map((l, i) => (
      <p key={`${key}-${i}`} className="text-[11.5px] leading-[1.5] mb-1" style={{ color: INK }}>
        {l.label && <strong className="font-bold">{l.label} </strong>}{l.rest}
      </p>
    ));
  };

  const mainMap = {
    summary: summary ? endGroup([
      heading('summary', 'Summary'),
      ...bullets(summary, 'summary'),
    ]) : [],
    skills: skillItems.length > 0 ? endGroup([
      heading('skills', 'Skills'),
      ...skillLines('skills-list', skillItems),
    ]) : [],
    experience: jobs.length > 0 ? endGroup([
      heading('experience', 'Work Experience'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(', ');
        return entry('job', job, job.title, [job.employer, place].filter(Boolean).join(' | '), jobDates(job));
      }),
    ]) : [],
    education: educations.length > 0 ? endGroup([
      heading('education', 'Education'),
      ...educations.flatMap((ed) => {
        const degree = [ed.degree, ed.field].filter(Boolean).join(', ');
        return degree
          ? entry('education', ed, degree, [ed.institution, ed.location].filter(Boolean).join(', '), ed.date)
          : entry('education', ed, ed.institution, ed.location, ed.date);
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
  const nameSize = displayName.length <= 22 ? 22 : displayName.length <= 30 ? 19 : 17;
  const tagline = personal?.tagline;

  const headerBlocks = markSection(edit, 'personal', [
    <div key="page-header" className="mb-4 text-left">
      <h1 className="break-words" style={{ fontFamily: SANS, fontSize: nameSize, fontWeight: 700, lineHeight: 1.15, color: '#1A1A1A' }}>
        {displayName}
      </h1>
      {tagline && <p className="text-[12px] mt-1 leading-snug" style={{ color: INK }}>{tagline}</p>}
      {contactList.length > 0 && (
        <p className="text-[10.5px] mt-1 leading-relaxed break-words" style={{ color: MUTED }}>
          {contactList.join('  |  ')}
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
          <div className="relative w-full h-full text-left" style={{ color: INK, backgroundColor: PAPER, fontFamily: SANS }}>
            <div
              ref={index === 0 ? main.firstBodyRef : undefined}
              className="w-full h-full overflow-hidden"
              style={{ padding: '36px 44px' }}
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

export default ShadedBarsTemplate;
