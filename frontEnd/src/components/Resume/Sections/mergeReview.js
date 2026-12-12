/*
  One list of feedback for the Job match panel: the job review (resumeReview.js) plus what only the writing
  review (cvVerdict.js) sees, such as timeline gaps and undated projects. There is one score, the job match,
  so cvVerdict's own score and its "ATS score" finding are left out.
*/
import { reviewCv } from './cvVerdict';

// cvVerdict finding -> the job review findings that already say the same thing.
const SAME = {
  'weak-evidence': ['results'], voice: ['first-person'], repeated: ['repeated-verbs'], 'no-work': ['work-empty'],
  'bare-jobs': ['work-bare'], 'no-education': ['education'], 'no-skills': ['skills'], 'few-skills': ['skills'],
  'no-summary': ['summary', 'summary-thin'], 'summary-long': ['summary-long'], contact: ['contact'], tailor: ['keywords'],
};

export function mergeReview(review, data) {
  if (!review) return review;
  const writing = reviewCv(data);
  if (!writing.ready) return review;
  const have = new Set([...review.missing, ...review.improve].map((f) => f.id));
  const extra = [...writing.fixes, ...writing.cleanups]
    .filter((f) => f.id !== 'ats' && !(SAME[f.id] || []).some((id) => have.has(id)))
    .map((f) => ({
      id: `cv-${f.id}`,
      level: f.impact === 'high' ? 'missing' : 'improve',
      title: f.title,
      body: f.body,
      fix: f.fix,
      where: f.where,
      points: 0,
      examples: (f.examples || []).map((e) => ({ line: e.line, note: e.ask })),
    }));
  return {
    ...review,
    missing: [...review.missing, ...extra.filter((f) => f.level === 'missing')],
    improve: [...review.improve, ...extra.filter((f) => f.level === 'improve')],
  };
}
