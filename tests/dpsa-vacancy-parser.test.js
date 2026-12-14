import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDpsaAnnexureText } from '../src/employment/dpsaVacancyParser.js';

const sample = \`DEPARTMENT OF AGRICULTURE (DOA)
CLOSING DATE : 21 December 2026 at 16:00
POST 44/01 : DEPUTY DIRECTOR: ADMINISTRATION SUPPORT REF NO: 3/3/1/113/2026
Directorate: Stakeholder and Intergovernmental Relations
SALARY : R932 292 per annum (Level 11)
CENTRE : Gauteng: Pretoria
REQUIREMENTS : Grade 12 and a National Diploma in Public Administration. Minimum of 3 years’ experience at Assistant Director level.
DUTIES : Facilitate inter-sector coordination. Manage the development and implementation of protocols.
ENQUIRIES : Mr Chris Khonkwane Tel No: (012) 319 8464
APPLICATIONS : Submit by hand delivery to 20 Steve Biko Street, Pretoria or by email DDASrecruit113@nda.gov.za
NOTE : Re-advertised post.
POST 44/02 : CHIEF FOOD SERVICE MANAGER REF NO: 3/3/1/112/2026
Directorate: Grootfontein Agricultural Development Institute
SALARY : R413 001 per annum (Level 08)
CENTRE : Eastern Cape: Middelburg
REQUIREMENTS : Grade 12 and a National Diploma in Hospitality Management. Three years’ food service experience.
DUTIES : Manage the kitchen, menu planning, food safety and staff.
ENQUIRIES : Mr T Cebani Tel No: (049) 802 6605
APPLICATIONS : Submit to CFSMrecruit112@nda.gov.za before the closing date.
NOTE : Applicants must submit a Z83 form.\`;

test('DPSA annexure parser creates separate evidence-backed drafts for each post', () => {
  const document = {
    documentId: 'dpsa_agriculture_44',
    circular: '44-2026',
    circularTitle: 'Circular 44 of 2026',
    departmentOrProvince: 'Agriculture',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/a.pdf',
    circularPageUrl: 'https://www.dpsa.gov.za/newsroom/psvc/circular-44-of-2026/'
  };
  const drafts = parseDpsaAnnexureText(sample, document);
  assert.equal(drafts.length, 2);
  const first = drafts[0];
  assert.equal(first.title, 'DEPUTY DIRECTOR: ADMINISTRATION SUPPORT');
  assert.equal(first.postCode, '44/01');
  assert.equal(first.referenceNumber, '3/3/1/113/2026');
  assert.equal(first.employer, 'Department of AGRICULTURE');
  assert.equal(first.location, 'Gauteng: Pretoria');
  assert.equal(first.salary, 'R932 292 per annum (Level 11)');
  assert.equal(first.closingDate, '2026-12-21');
  assert.equal(first.applicationEmail, 'DDASrecruit113@nda.gov.za');
  assert.match(first.requirements, /National Diploma/);
  assert.match(first.duties, /inter-sector coordination/);
  assert.match(first.applicationInstructions, /Steve Biko Street/);
  assert.equal(first.readiness, 'PENDING_VALIDATION');
  assert.equal(first.sourceVerified, false);
  assert.equal(first.status, 'PENDING_VALIDATION');
  assert.equal(first.sourceEvidence.includes('POST 44/01'), true);
  assert.equal(drafts[1].title, 'CHIEF FOOD SERVICE MANAGER');
  assert.equal(drafts[1].referenceNumber, '3/3/1/112/2026');
  assert.equal(drafts[1].location, 'Eastern Cape: Middelburg');
  assert.notEqual(drafts[0].vacancyId, drafts[1].vacancyId);
});

test('DPSA parser does not invent missing vacancy fields or mark incomplete posts verified', () => {
  const drafts = parseDpsaAnnexureText(\`DEPARTMENT OF HEALTH
CLOSING DATE: 30 December 2026
POST 44/03 : ADMIN CLERK REF NO: H/2026/03
CENTRE: Limpopo: Polokwane
DUTIES: Filing and reception support.\`, {
    documentId: 'dpsa_health_44',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/health.pdf'
  });
  assert.equal(drafts.length, 1);
  assert.deepEqual(drafts[0].missingFields, ['APPLICATION_INSTRUCTIONS']);
  assert.equal(drafts[0].readiness, 'INCOMPLETE_SOURCE_EXTRACTION');
  assert.equal(drafts[0].referenceNumber, 'H/2026/03');
  assert.equal(drafts[0].applicationEmail, '');
  assert.equal(drafts[0].sourceVerified, false);
  assert.equal(drafts[0].status, 'PENDING_VALIDATION');
});

test('DPSA parser returns no drafts when no post heading exists', () => {
  assert.deepEqual(parseDpsaAnnexureText(`DEPARTMENT OF HEALTH\nCLOSING DATE: 30 December 2026`), []);
});
