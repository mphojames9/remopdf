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
// Left-aligned layout with ruled capital headings and a contact column with icons (black & white):
//  - bold name + tagline on the left, contact lines with small icons on the right
//  - section titles in bold capitals over a dark rule
//  - skills as one line of inline bullets
//  - jobs: bold title, then "Employer + pin + location" with the dates (calendar icon) on the right
//  - education: bold degree with the date (calendar icon) on the right, institution underneath
const INK = '#2B2B2B';
const MUTED = '#4A4A4A';
const RULE = '#BDBDBD';
const BAR = '#E6E6E6';

const PAPER = '#FFFFFF';
const MAIN_W = 706; // 794 - 44 - 44
const SERIF = '"Cambria", "Source Serif 4", Georgia, "Times New Roman", serif';
const SANS = '"Calibri", "Carlito", "Segoe UI", Arial, sans-serif';

// Small stroke icons (same set as the other templates).
const ICON_PATHS = {
  mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z" />,
  pin: <><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z" /><circle cx="12" cy="10" r="2.5" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  linkedin: <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M8 11v6M8 7.5v.01M12 17v-6M12 13.5a2.5 2.5 0 0 1 5 0V17" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
};
const contactIcon = (value) => {
  const t = String(value).trim().toLowerCase();
  if (t.includes('linkedin')) return 'linkedin';
  const v = t.replace(/^[a-z' ]{2,24}:(?!\/\/)\s*/, '');
  if (v.includes('@')) return 'mail';
  if (/^\+?[\d\s().-]{7,}$/.test(v)) return 'phone';
  if (/^(https?:\/\/|www\.)/.test(v) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/.test(v)) return 'globe';
  return 'pin';
};
const Icon = ({ name, size = 11 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={INK} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" aria-hidden="true">
    {ICON_PATHS[name] || ICON_PATHS.pin}
  </svg>
);

const RuledCapsIconsTemplate = (props) => {
  const { fullName, contactList, jobs, educations, namedSkills, personal, summary, hobbies, languages, projects, references, certificates, isEmpty, sectionOrder, edit } = props;

  const headingClass = 'text-[13px] font-bold uppercase tracking-wide pb-0.5 mb-2.5 border-b-2';
  const headingStyle = { color: '#1A1A1A', borderColor: '#2B2B2B', fontFamily: SANS };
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

  const dateNode = (dates) => dates && (
    <span className="flex items-center gap-1 whitespace-nowrap text-[10.5px]" style={{ color: MUTED }}>
      <Icon name="calendar" size={10} />{dates}
    </span>
  );
  // One entry. Jobs put the date on the second line (beside employer + location); education on the first.
  const entry = (kind, item, first, secondLeft, dates, dateOnFirst) => padLast([
    <div key={`${kind}-${item.id}-first`} className="flex justify-between items-baseline gap-3">
      <p className="text-[12px] font-bold leading-snug break-words" style={{ color: INK }}>{first}</p>
      {dateOnFirst && dateNode(dates)}
    </div>,
    (secondLeft || (!dateOnFirst && dates)) && (
      <div key={`${kind}-${item.id}-second`} className="flex justify-between items-center gap-3 mb-1.5">
        <div className="text-[11.5px] leading-snug" style={{ color: MUTED }}>{secondLeft}</div>
        {!dateOnFirst && dateNode(dates)}
      </div>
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
  // Skills run on as one wrapped line of inline bullets.
  const skillLines = (key, items) => [
    <p key={key} className="text-[11.5px] leading-[1.6]" style={{ color: INK }}>
      {items.map((t) => `•  ${t}`).join('   ')}
    </p>,
  ];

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
      heading('experience', 'Professional Experience'),
      ...jobs.flatMap((job) => {
        const place = [job.location, job.remote ? 'Remote' : ''].filter(Boolean).join(', ');
        const left = (
          <span className="flex items-center gap-2 flex-wrap">
            {job.employer && <strong className="font-bold" style={{ color: INK }}>{job.employer}</strong>}
            {place && <span className="flex items-center gap-1"><Icon name="pin" size={10} />{place}</span>}
          </span>
        );
        return entry('job', job, job.title, left, jobDates(job), false);
      }),
    ]) : [],
    education: educations.length > 0 ? endGroup([
      heading('education', 'Education'),
      ...educations.flatMap((ed) => {
        const degree = [ed.degree, ed.field].filter(Boolean).join(' in ');
        const second = [ed.institution, ed.location].filter(Boolean).join(', ');
        return degree
          ? entry('education', ed, degree, second, ed.date, true)
          : entry('education', ed, ed.institution, ed.location, ed.date, true);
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

  const contacts = (contactList || []).filter((c) => typeof c === 'string' && c.trim());
  const headerBlocks = markSection(edit, 'personal', [
    <div key="page-header" className="mb-4 flex justify-between items-start gap-6 text-left">
      <div className="min-w-0 flex-1">
        <h1 className="break-words" style={{ fontFamily: SANS, fontSize: nameSize, fontWeight: 700, lineHeight: 1.15, color: '#1A1A1A' }}>
          {displayName}
        </h1>
        {tagline && <p className="text-[12px] mt-1 leading-snug" style={{ color: INK }}>{tagline}</p>}
      </div>
      {contacts.length > 0 && (
        <div className="shrink-0 max-w-[230px] space-y-1">
          {contacts.map((c, i) => (
            <div key={`contact-${i}`} className="flex items-center gap-2 text-[10.5px] leading-snug break-all" style={{ color: INK }}>
              <Icon name={contactIcon(c)} size={11} />
              <span>{c}</span>
            </div>
          ))}
        </div>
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

export default RuledCapsIconsTemplate;
