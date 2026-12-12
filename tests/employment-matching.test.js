import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

function engineWithVacancies(vacancies) {
  const db = {
    prepare(sql) {
      assert.match(sql, /FROM employment_vacancies/);
      return {
        bind() {
          return {
            all: async () => ({ results: vacancies })
          };
        }
      };
    }
  };
  return new EmploymentJourneyEngine(db);
}

test('job matching recognises South African retail role synonyms in the candidate area', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'retail-1', title: 'Retail Assistant', location: 'Soweto, Gauteng', description: 'Assist customers and operate tills', posted_at: 10 },
    { vacancy_id: 'retail-2', title: 'Retail Assistant', location: 'Cape Town, Western Cape', description: 'Assist customers', posted_at: 20 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'shop assistant',
    locationAndTransport: 'Soweto, Gauteng; taxi',
    experienceAndSkills: 'Customer service and till operation'
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.vacancies.map((item) => item.vacancy_id), ['retail-1']);
  assert.ok(result.vacancies[0].keywordOverlapScore > 0);
  assert.equal(result.vacancies[0].keywordMatchEvidence.rolePhrase, true);
  assert.match(result.vacancies[0].matchDisclaimer, /not a recommendation|job-suitability assessment/i);
});

test('job matching does not treat a substring inside an unrelated word as a role match', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'career-1', title: 'Career Adviser', location: 'Soweto, Gauteng', description: 'Career development and coaching', posted_at: 10 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'car',
    locationAndTransport: 'Soweto, Gauteng'
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.vacancies, []);
});

test('job matching rejects vacancies outside the candidate location when no area token matches', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'driver-1', title: 'Delivery Driver', location: 'Cape Town, Western Cape', description: 'Delivery driving', posted_at: 10 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'driver',
    locationAndTransport: 'Soweto, Gauteng'
  });
  assert.deepEqual(result.vacancies, []);
});

test('professional matching considers structured skills, qualifications and project evidence', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'ops-1', title: 'Operations Manager', location: 'Johannesburg, Gauteng', description: 'SAP ERP, procurement and logistics transformation', posted_at: 30 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'Operations Manager',
    locationAndTransport: 'Johannesburg, Gauteng',
    skills: ['SAP ERP', 'procurement'],
    education: [{ qualification: 'BCom Supply Chain Management' }],
    projects: [{ name: 'Warehouse optimisation', description: 'Logistics transformation project' }]
  });
  assert.equal(result.vacancies.length, 1);
  assert.ok(result.vacancies[0].keywordMatchEvidence.relevantSkillTerms >= 4);
  assert.match(result.vacancies[0].matchDisclaimer, /not a recommendation|job-suitability assessment/i);
});
