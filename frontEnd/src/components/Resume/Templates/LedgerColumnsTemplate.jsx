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
// "Ledger Columns" layout:
//  - centred "Name, Profession" header with one muted contact line under it
//  - personal details (born, nationality, marital status ...) in a label / value grid
//  - thick grey rule above every section; spaced bold capitals as the label in a narrow left column
//  - content sits in the wide right column: dates on the left of each entry, title and place on the right
const INK = '#1A1A1A';        // names, titles, main text
const MUTED = '#5F6368';      // labels, dates, places, contact line
const RULE = '#6B6E73';       // thick section rules
const PAPER = '#FFFFFF';      // page background
const MAIN_W = 706;           // px  -> 794 - 44 - 44
const LABEL_W = '22%';        // width of the left label column
const SERIF = '"Source Serif 4", "Merriweather", Georgia, "Times New Roman", serif';

// Personal details travel in the same list as the contact lines ("Born: ...", "Nationality: ...").
const DETAIL_RULES = [
  [/^(born|date of birth|dob)\s*:/i, 'Date of birth'],
  [/^(nationality|citizenship)\s*:/i, 'Nationality'],
  [/^(gender|sex)\s*:/i, 'Gender'],
  [/^(marital status|civil status)\s*:/i, 'Marital status'],
  [/^(driver'?s?|driving)\s+licen[cs]e\b/i, "Driver's licence"],
];

const parseDetail = (line) => {
  const text = String(line).trim();
  const rule = DETAIL_RULES.find(([re]) => re.test(text));
  if (!rule) return null;
  const m = /^[^:]+:\s*(.+)$/.exec(text);
  return { label: rule[1], value: m ? m[1].trim() : 'Yes' };
};

const LedgerColumnsTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;

  // Split the flat contact list into real contact lines and personal details.
  const lines = (contactList || []).filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim());
  const details = lines.map(parseDetail).filter(Boolean);
  const contact = lines.filter((l) => !parseDetail(l));

  // Every entry is a FLAT list of elements: no <section>, no wrapper divs around a whole section.
  // The shared renderers (projects, references, certificates) use this same class, so their headings match.
  const headingClass = 'border-t-[3px] pt-4 mt-1 mb-3 text-[11px] font-bold uppercase tracking-[0.24em]';
  const headingStyle = { color: INK, borderColor: RULE, fontFamily: SERIF };
  const heading = (key, text) => (
    <h3 key={`${key}-h`} className={headingClass} style={headingStyle}>{text}</h3>
  );

  // A row that lives in the wide right column (the label column stays empty).
  const indent = (key, node, className = '') => (
    <div key={key} className={className} style={{ paddingLeft: LABEL_W }}>{node}</div>
  );

  // One entry: dates in the left column, "Title — Employer" and the place on the right, then the bullets.
  const entry = (kind, item, title, subtitle, place, dates) => padLast([
    <div key={`${kind}-${item.id}-first`} className="flex items-baseline mb-1.5">
      <p className="text-[10px] leading-snug shrink-0 pr-2" style={{ width: LABEL_W, color: MUTED }}>{dates}</p>
      <div className="flex-1 min-w-0 flex justify-between items-baseline gap-3">
        <p className="text-[14.5px] leading-snug break-words" style={{ color: INK }}>
          {title}
          {subtitle && <span>{title ? '  \u2014  ' : ''}{subtitle}</span>}
        </p>
        {place && <p className="text-[10px] whitespace-nowrap" style={{ color: MUTED }}>{place}</p>}
      </div>
    </div>,
    ...renderAchievements(item.achievements, `${kind}-${item.id}-ach`).map((el, i) => (
      <div key={`${kind}-${item.id}-ach-wrap-${i}`} style={{ paddingLeft: LABEL_W, paddingRight: '6%' }}>{el}</div>
    )),
  ], 'mb-4');

  // Skills are one comma-separated line, with the level written out in brackets.
  const skillItems = namedSkills.map((s) => {
    const rating = skillRating(s);
    return rating > 0 ? `${s.text} (${getSkillLevelLabel(rating)})` : s.text;
  });
  const languageItems = (languages?.items || []).filter((l) => l.name).map((l) => ({
    name: l.name,
    level: languageLevelInfo(l).label || '',
  }));
  const hasHobbies = Boolean(hobbies?.enabled && hobbies.text && String(hobbies.text).trim());

  const mainMap = {
    summary: summary ? endGroup([
      heading('summary', 'Profile'),
      ...renderAchievements(summary, 'summary').map((el, i) => indent(`summary-wrap-${i}`, el)),
    ]) : [],
    experience: jobs.length > 0 ? endGroup([
      heading('experience', 'Experience'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(' \u00b7 ');
        // Job title first; with no title the employer takes the big line.
        return job.title
          ? entry('job', job, job.title, job.employer, place, jobDates(job))
          : entry('job', job, job.employer, '', place, jobDates(job));
      }),
    ]) : [],
    education: educations.length > 0 ? endGroup([
      heading('education', 'Education'),
      ...educations.flatMap((ed) => {
        const degree = [ed.degree, ed.field].filter(Boolean).join(' in ');
        const place = [ed.institution, ed.location].filter(Boolean).join(' \u2014 ');
        return entry('education', ed, degree || ed.institution, '', degree ? place : ed.location, ed.date);
      }),
    ]) : [],
    skills: skillItems.length > 0 ? endGroup([
      heading('skills', 'Skills'),
      indent('skills-list', (
        <p className="text-[11.5px] leading-relaxed" style={{ color: INK }}>{skillItems.join(', ')}</p>
      ), 'mb-3'),
    ]) : [],
    languages: languageItems.length > 0 ? endGroup([
      heading('languages', 'Languages'),
      indent('languages-list', (
        <div className="grid grid-cols-2 gap-x-8 gap-y-1.5">
          {languageItems.map((l, i) => (
            <div key={`lang-${i}`} className="flex justify-between items-baseline gap-3">
              <span className="text-[13px]" style={{ color: INK }}>{l.name}</span>
              {l.level && <span className="text-[10px]" style={{ color: MUTED }}>{l.level}</span>}
            </div>
          ))}
        </div>
      ), 'mb-3'),
    ]) : [],
    hobbies: hasHobbies ? endGroup([
      heading('hobbies', 'Hobbies'),
      ...renderAchievements(hobbies.text, 'hobbies').map((el, i) => indent(`hobbies-wrap-${i}`, el)),
    ]) : [],
  };

  // Projects, references and certificates come from the shared renderers, which draw their own heading.
  const extras = {
    ...renderExtraSections({ projects, references, headingClass, headingStyle }),
    ...renderCertificates({ certificates, headingClass, headingStyle }),
  };

  /* ------------------------------- Page header ------------------------------ */
  const displayName = (fullName || 'Your Name').trim();
  const profession = (personal.profession || '').split('|').map((p) => p.trim()).filter(Boolean).join(' | ');
  const title = profession ? `${displayName}, ${profession}` : displayName;
  const titleSize = title.length <= 34 ? 19 : title.length <= 48 ? 16 : 14;

  const headerBlocks = markSection(edit, 'personal', [
    <div key="page-header" className="text-center pt-2 pb-6">
      <h1 className="break-words" style={{ fontFamily: SERIF, fontSize: titleSize, fontWeight: 700, lineHeight: 1.25, color: INK }}>
        {title}
      </h1>
      {contact.length > 0 && (
        <p className="mt-3 text-[13px] leading-relaxed break-words px-6" style={{ color: MUTED }}>
          {contact.join(', ')}
        </p>
      )}
    </div>,
    details.length > 0 && (
      <div key="page-details" className="border-t-[3px] pt-4 pb-4 mb-1" style={{ borderColor: RULE }}>
        <div className="grid gap-x-6 gap-y-3" style={{ gridTemplateColumns: `${LABEL_W} 1fr ${LABEL_W} 1fr` }}>
          {details.flatMap((d, i) => [
            <p key={`dl-${i}`} className="text-[9.5px] leading-snug" style={{ color: MUTED }}>{d.label}</p>,
            <p key={`dv-${i}`} className="text-[12.5px] leading-snug text-right break-words" style={{ color: INK }}>{d.value}</p>,
          ])}
        </div>
      </div>
    ),
  ].filter(Boolean));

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
              style={{ padding: '40px 44px 32px' }}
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

export default LedgerColumnsTemplate;
