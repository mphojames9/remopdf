import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressLines, buildLetterModel } from './coverLetter.js';

test('a long company address is split into short lines for the address block', () => {
  assert.deepEqual(addressLines('490 Theuns van Niekerk Street, Rooihuiskraal North, Centurion, Pretoria, Gauteng, South Africa'), [
    '490 Theuns van Niekerk Street',
    'Rooihuiskraal North, Centurion',
    'Pretoria, Gauteng',
    'South Africa',
  ]);
});

test('a postal code stays with the place before it, and a short address stays short', () => {
  assert.deepEqual(addressLines('1 Long St, Cape Town, Western Cape, 8001, South Africa'), ['1 Long St', 'Cape Town, Western Cape, 8001', 'South Africa']);
  assert.deepEqual(addressLines('1 Long St, Cape Town, 8001'), ['1 Long St', 'Cape Town, 8001']);
  assert.deepEqual(addressLines('12 Main Road, Sandton'), ['12 Main Road', 'Sandton']);
  assert.deepEqual(addressLines('Cape Town'), ['Cape Town']);
  assert.deepEqual(addressLines('Cape Town, South Africa'), ['Cape Town, South Africa']);
  assert.deepEqual(addressLines(''), []);
});

test('an address typed on several lines keeps its own lines', () => {
  assert.deepEqual(addressLines('Unit 4\nBuilding B\nSandton'), ['Unit 4', 'Building B', 'Sandton']);
  assert.deepEqual(addressLines('Unit 4; Sandton'), ['Unit 4', 'Sandton']);
});

const resume = {
  personal: {
    firstName: 'Mpho',
    lastName: 'Matli',
    email: 'mphojames9@gmail.com',
    phone: '+27744187026',
    streetAddress: '14569 Ext 11, Soshanguve South',
    city: 'Pretoria',
    postalCode: '0152',
    websites: [
      { url: 'https://linkedin.com/in/mpho-matli-413661196' },
      { url: 'https://github.com/mphojames9' },
      { url: 'https://mpho-james.onrender.com' },
      { url: 'remopdf.site' },
    ],
  },
};

test('every contact detail carries its icon, and the town is not repeated there', () => {
  const model = buildLetterModel(resume, {}, 'Hello');
  assert.deepEqual(
    model.contactItems.map((c) => c.icon),
    ['email', 'phone', 'linkedin', 'github', 'web', 'web'],
  );
  assert.equal(model.contactItems[2].text, 'linkedin.com/in/mpho-matli-413661196');
  assert.ok(model.contactItems.every((c) => !/Pretoria/.test(c.text)));
});

test("the applicant's address is set out as street, suburb and town lines", () => {
  const model = buildLetterModel(resume, {}, 'Hello');
  assert.deepEqual(model.address, ['14569 Ext 11', 'Soshanguve South', 'Pretoria, 0152']);
});

test('the letter gets a subject line from the position, or the company, or none', () => {
  assert.equal(buildLetterModel(resume, { jobTitle: 'Junior Developer' }, 'x').title, 'Application for Junior Developer');
  assert.equal(buildLetterModel(resume, { jobTitle: 'Application for Junior Developer' }, 'x').title, 'Application for Junior Developer');
  assert.equal(buildLetterModel(resume, { company: 'Aflu Med Healthcare' }, 'x').title, 'Application to Aflu Med Healthcare');
  assert.equal(buildLetterModel(resume, {}, 'x').title, '');
});
