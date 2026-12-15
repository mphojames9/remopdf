// Copy for the free ATS resume checker (/ats-score-checker). One source of truth for the page text, the FAQ structured
// data added by components/Seo.jsx, and the static HTML written at build time by scripts/prerender-seo.mjs.
// Keep every line true to what the tool really does: it runs in the browser, is free, and needs no sign-in.

export const ATS_PAGE = {
  path: '/ats-score-checker',
  title: 'Free ATS Resume Checker: No Login, No Sign-Up | RemoPDF',
  description: 'Free ATS resume checker with no login. Upload your resume or CV, get a score out of 100 in seconds, and match it to a job advert. Nothing is uploaded.',
  eyebrow: 'Free ATS resume checker',
  h1: 'Free ATS resume checker, no login needed',
  intro: 'Upload your resume or CV and see how an applicant tracking system reads it. Get a score out of 100 and a short list of what to fix first. Add a job advert to check the keywords too. There is no account, no sign-up and no email to give.',
  trust: 'Your resume is read in your browser and never uploaded.',
};

export const ATS_HOW_TO = [
  { t: 'Add your resume', d: 'Drop in a PDF, Word (.docx) or text file, or paste the text. No account is needed.' },
  { t: 'Paste a job advert (optional)', d: 'Add the advert to check keywords, years of experience and education against it.' },
  { t: 'Read your score', d: 'Get a score out of 100 and the fixes that matter most, then edit your resume and check again.' },
];

export const ATS_FAQ = [
  { q: 'Is this ATS resume checker really free, with no login?', a: 'Yes. You do not need an account, a sign-in or an email address. Add your resume, press check, and read your score. You can check as many versions as you like.' },
  { q: 'What is an ATS score?', a: 'An applicant tracking system (ATS) is software many employers use to collect and sort resumes. An ATS score estimates how easily that software can read your resume and how well it matches the job.' },
  { q: 'Is my resume uploaded anywhere?', a: 'No. Your file is read in your browser and the score is worked out on your device. Nothing is sent to a server, and you do not need to sign in.' },
  { q: 'Do I need a job advert?', a: 'No. Without one you get a score for how readable and complete your resume is. With one you also get a keyword match, a check of the years of experience and education it asks for, and a score for that specific job.' },
  { q: 'Is this the same as the score an employer sees?', a: 'No. Every employer uses a different system and none publish how they score. This checker tests the things most of them have in common, so it shows you what to fix, not a guaranteed result.' },
  { q: 'Which files can I use?', a: 'PDF, Word (.docx) and plain text files up to 10 MB, or paste the text. A scanned PDF has no text to read, so save a fresh PDF from Word or Google Docs instead.' },
  { q: 'Does it work for a CV as well as a resume?', a: 'Yes. In South Africa and many other countries the two words mean the same thing, and the checker reads both the same way.' },
  { q: 'How can I raise my ATS score?', a: 'Use standard headings such as Work Experience, Education and Skills, keep your details as real text, give every job clear dates, start achievements with a verb and a number, and use the words the job advert uses when they are true for you.' },
  { q: 'How do I check my resume against a job description?', a: 'Add your resume, then paste the job description into the advert box. The checker lists the keywords and skills the advert asks for, shows which ones it found on your resume, and checks the years of experience and education too.' },
  { q: 'Is there a free CV checker for South Africa with no sign-up?', a: 'Yes. This ATS CV checker is free, needs no account, and works for South African CVs the same way as for any resume. Upload your CV, paste a job advert from a site such as PNet or LinkedIn if you have one, and read your score.' },
  { q: 'Can I scan my resume for ATS keywords for free?', a: 'Yes. Paste a job advert and the checker compares its keywords with your resume, so you can see which skills, tools and job titles are missing before you apply.' },
  { q: 'What makes a resume ATS friendly?', a: 'Standard section headings, real text instead of images, one clear date format, a simple single-column reading order, standard fonts and the keywords from the job advert. The checker tests these and tells you what to fix.' },
  { q: 'Will a PDF or a Word file score better?', a: 'Either works if the text can be read. A PDF saved from Word or Google Docs and a .docx file both keep real text. A scanned or photographed PDF has no text, so an ATS cannot read it.' },
  { q: 'Can I check my resume on my phone?', a: 'Yes. The checker works in your phone browser. Upload a PDF or Word file, or paste the text, and the score appears on screen.' },
  { q: 'Does it work for CVs with tables, columns or icons?', a: 'It checks for the layout features that often scramble reading order, such as columns, tables, text boxes and icons, and warns you when it finds them.' },
];

// Ways people describe the same need. Shown as plain readable sections, each one true to what the tool does.
export const ATS_USES = [
  { t: 'ATS resume scanner', d: 'Scan your resume the way an applicant tracking system reads it: contact details, section headings, dates and text order.' },
  { t: 'ATS CV checker', d: 'Check a CV for South Africa, the UK or anywhere else. The words CV and resume are read the same way.' },
  { t: 'Resume keyword checker', d: 'Compare your resume with a job description and see which keywords and skills are missing.' },
  { t: 'Resume score checker online', d: 'Get a score out of 100 in seconds, with the fixes that matter most listed first.' },
  { t: 'ATS compatibility check', d: 'Find layout problems such as columns, tables, text boxes and scanned pages that an ATS may misread.' },
  { t: 'Resume checker with no sign-up', d: 'No account, no email and no payment. Your file is read in your browser.' },
];

export const ATS_ALSO = [
  'free ATS resume checker no login',
  'ATS resume scanner free',
  'ATS CV checker South Africa',
  'check resume against job description',
  'resume keyword scanner',
  'ATS compatibility checker',
  'free resume score checker online',
  'resume checker no sign up',
  'is my resume ATS friendly',
  'ATS friendly resume test',
];

export const SITE = 'https://www.remopdf.site';

// Structured data for the page: the tool itself, its FAQ, how to use it, and where it sits on the site.
export function atsJsonLd() {
  const url = SITE + ATS_PAGE.path;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': url + '#tool',
        name: 'Free ATS Resume Checker',
        alternateName: ['ATS score checker', 'Free ATS CV checker', 'ATS resume scanner', 'Resume keyword checker', 'ATS compatibility checker', 'Free resume checker no sign up'],
        keywords: 'ATS resume checker, ATS CV checker, resume scanner, resume keyword checker, check resume against job description, ATS score, no login, free',
        url,
        description: ATS_PAGE.description,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        browserRequirements: 'Requires JavaScript',
        isAccessibleForFree: true,
        inLanguage: 'en',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        publisher: { '@id': SITE + '/#org' },
      },
      {
        '@type': 'FAQPage',
        '@id': url + '#faq',
        mainEntity: ATS_FAQ.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
      {
        '@type': 'HowTo',
        '@id': url + '#howto',
        name: 'How to check your resume for ATS for free',
        step: ATS_HOW_TO.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.t, text: s.d })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'RemoPDF', item: SITE + '/' },
          { '@type': 'ListItem', position: 2, name: 'Free ATS resume checker', item: url },
        ],
      },
    ],
  };
}
