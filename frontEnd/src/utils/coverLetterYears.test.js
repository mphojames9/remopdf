import { test } from 'node:test';
import assert from 'node:assert/strict';
import { relevantYears } from './coverLetter.js';

const NOW = new Date(2026, 11, 12);
const job = (title, employer, startYear, endYear, current = false, startMonth = '') => ({ title, employer, startYear, endYear, current, startMonth });
const JOBS = [
  job('Founder and Full-Stack Developer', 'RemoPDF', '2025', '', true, 'Dec'),
  job('Web Developer Intern', 'Sandtech', '2024', '2024'),
  job('Senior Production Manager', 'Beekman', '2017', '2022'),
  job('Assistant Manager', 'Beekman', '2016', '2017'),
  job('Quality Controller', 'Beekman', '2014', '2016'),
];

test('factory years are not software years', () => {
  assert.equal(relevantYears(JOBS, 'Software Developer', 'Full-Stack Software Engineer', NOW), 0);
  assert.equal(relevantYears(JOBS, 'Operations Manager', '', NOW), 8);
  assert.equal(relevantYears(JOBS, 'Junior Production Manager', '', NOW), 0);
});
