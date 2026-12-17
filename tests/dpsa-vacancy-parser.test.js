import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDpsaAnnexureText, promoteDpsaVacancyDrafts } from '../src/employment/dpsaVacancyParser.js';

const sample = `DEPARTMENT OF AGRICULTURE (DOA)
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
NOTE : Applicants must submit a Z83 form.`;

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
  assert.equal(first.closingAt, Date.UTC(2026, 11, 21, 14, 0), '16:00 SAST must expire at 14:00 UTC');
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
  const drafts = parseDpsaAnnexureText(`DEPARTMENT OF HEALTH
CLOSING DATE: 30 December 2026
POST 44/03 : ADMIN CLERK REF NO: H/2026/03
CENTRE: Limpopo: Polokwane
DUTIES: Filing and reception support.`, {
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


test('DPSA promotion creates an active source-verified vacancy only after exact evidence checks', async () => {
  const draft = parseDpsaAnnexureText(sample, {
    documentId: 'dpsa_agriculture_44',
    circular: '44-2026',
    postingDate: '4 December 2026',
    departmentOrProvince: 'Agriculture',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/a.pdf'
  })[0];
  const key = 'employment:dpsa:draft:' + draft.vacancyId;
  const values = new Map([[key, JSON.stringify(draft)]]);
  const kv = {
    list: async () => ({ keys: [{ name: key }] }),
    get: async (name) => values.get(name) || null,
    put: async (name, value) => values.set(name, value)
  };
  let inserted = null;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            run: async () => {
              inserted = { sql, args };
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const now = Date.UTC(2026, 11, 14);
  const result = await promoteDpsaVacancyDrafts(db, kv, { now });
  assert.equal(result.examined, 1);
  assert.equal(result.promoted, 1);
  assert.match(inserted.sql, /INSERT OR IGNORE INTO employment_vacancies/);
  assert.equal(inserted.args[1], 'DEPUTY DIRECTOR: ADMINISTRATION SUPPORT');
  assert.equal(inserted.args[2], 'Department of AGRICULTURE');
  assert.equal(inserted.args[3], 'Gauteng: Pretoria');
  assert.equal(inserted.args[5], 93229200);
  assert.equal(inserted.args[6], 93229200);
  assert.equal(inserted.args[7], draft.sourceUrl);
  assert.equal(inserted.args[8], '3/3/1/113/2026');
  const raw = JSON.parse(inserted.args[11]);
  assert.equal(raw.source, 'OFFICIAL_DPSA');
  assert.equal(raw.z83Required, true);
  assert.match(raw.applicationInstructions, /DDASrecruit113@nda.gov.za/);
  const promoted = JSON.parse(values.get(key));
  assert.equal(promoted.status, 'PROMOTED');
  assert.equal(promoted.sourceVerified, true);
});

test('DPSA promotion expires closed posts and never inserts them into matching', async () => {
  const draft = parseDpsaAnnexureText(sample, {
    documentId: 'dpsa_agriculture_closed',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/a.pdf'
  })[0];
  const key = 'employment:dpsa:draft:' + draft.vacancyId;
  const values = new Map([[key, JSON.stringify(draft)]]);
  const kv = {
    list: async () => ({ keys: [{ name: key }] }),
    get: async (name) => values.get(name) || null,
    put: async (name, value) => values.set(name, value)
  };
  let insertCalls = 0;
  const db = { prepare: () => ({ bind: () => ({ run: async () => { insertCalls++; return { meta: { changes: 1 } }; } }) }) };
  const result = await promoteDpsaVacancyDrafts(db, kv, { now: Date.UTC(2027, 0, 1) });
  assert.equal(result.expired, 1);
  assert.equal(result.promoted, 0);
  assert.equal(insertCalls, 0);
  assert.equal(JSON.parse(values.get(key)).status, 'EXPIRED');
});

test('DPSA promotion rejects drafts with a non-official source URL', async () => {
  const draft = parseDpsaAnnexureText(sample, {
    documentId: 'dpsa_bad_source',
    documentUrl: 'https://example.com/a.pdf'
  })[0];
  const key = 'employment:dpsa:draft:' + draft.vacancyId;
  const values = new Map([[key, JSON.stringify(draft)]]);
  const kv = {
    list: async () => ({ keys: [{ name: key }] }),
    get: async (name) => values.get(name) || null,
    put: async (name, value) => values.set(name, value)
  };
  let insertCalls = 0;
  const db = {
    prepare: () => ({
      bind: () => ({
        run: async () => {
          insertCalls++;
          return { meta: { changes: 1 } };
        }
      })
    })
  };
  const result = await promoteDpsaVacancyDrafts(db, kv, { now: Date.UTC(2026, 11, 14) });
  assert.equal(result.promoted, 0);
  assert.equal(insertCalls, 0);
  assert.equal(JSON.parse(values.get(key)).validationStatus, 'SOURCE_EVIDENCE_OR_DESTINATION_INCOMPLETE');
});


test('DPSA closing deadlines support the real-world @ 15h45 notation in SAST', () => {
  const drafts = parseDpsaAnnexureText(`DEPARTMENT OF CORRECTIONAL SERVICES
CLOSING DATE : 21 December 2026 @ 15h45
POST 44/01 : ADMINISTRATION CLERK REF NO: DCS/2026/01
CENTRE : Gauteng: Pretoria
REQUIREMENTS : Grade 12.
DUTIES : Administration support.
APPLICATIONS : Apply online at https://careers.dcs.gov.za/.`, {
    documentId: 'dpsa_correctional_44',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/d.pdf'
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].closingDate, '2026-12-21');
  assert.equal(drafts[0].closingAt, Date.UTC(2026, 11, 21, 13, 45));
  assert.equal(drafts[0].applicationPortalUrl, 'https://careers.dcs.gov.za/');
});


test('DPSA parser keeps provincial department instructions with the correct post section', () => {
  const text = `ANNEXURE Z
PROVINCIAL ADMINISTRATION: GAUTENG
DEPARTMENT OF ECONOMIC DEVELOPMENT
APPLICATIONS : Apply online to the https: jobs.gauteng.gpg.gov.za website only.
CLOSING DATE : 21 December 2026
NOTE : Updated CV required.
OTHER POST
POST 44/390 : DEPUTY DIRECTOR: CONSUMER INVESTIGATIONS REF NO: REFS/057544
CENTRE : Umnotho House Johannesburg
REQUIREMENTS : Degree in Law and investigations experience.
DUTIES : Manage consumer complaints and investigations.
ENQUIRIES : Siphiwe Nhlapho.
PROVINCIAL TREASURY
APPLICATIONS : Applications should be submitted online at: https://jobs.gauteng.gov.za
CLOSING DATE : 22 December 2026 @00:00 midnight
NOTE : Updated CV required.
OTHER POST
POST 44/391 : ASSISTANT DIRECTOR: ACCOUNTING COMPLIANCE REF NO: REFS/057547
CENTRE : Johannesburg
REQUIREMENTS : Tertiary qualification in Accounting or Finance.
DUTIES : Manage statutory deductions and accounting compliance.`;
  const drafts = parseDpsaAnnexureText(text, {
    documentId: 'dpsa_gauteng_44',
    departmentOrProvince: 'Gauteng',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/z.pdf'
  });
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].employer, 'Department of ECONOMIC DEVELOPMENT');
  assert.match(drafts[0].applicationInstructions, /jobs\.gauteng\.gpg\.gov\.za/);
  assert.equal(drafts[0].applicationPortalUrl, 'https://jobs.gauteng.gpg.gov.za/');
  assert.equal(drafts[0].closingDate, '2026-12-21');
  assert.equal(drafts[0].readiness, 'PENDING_VALIDATION');
  assert.equal(drafts[1].employer, 'PROVINCIAL TREASURY');
  assert.match(drafts[1].applicationInstructions, /jobs\.gauteng\.gov\.za/);
  assert.equal(drafts[1].applicationPortalUrl, 'https://jobs.gauteng.gov.za/');
  assert.equal(drafts[1].closingDate, '2026-12-22');
  assert.equal(drafts[1].closingAt, Date.UTC(2026, 11, 21, 22, 0));
});


test('DPSA parser does not upgrade an explicitly insecure HTTP application portal', () => {
  const drafts = parseDpsaAnnexureText(`DEPARTMENT OF HEALTH
CLOSING DATE : 30 December 2026
POST 44/03 : ADMIN CLERK REF NO: H/2026/03
CENTRE : Limpopo: Polokwane
REQUIREMENTS : Grade 12.
DUTIES : Filing and reception support.
APPLICATIONS : Apply online at http://jobs.example.gov.za.`, {
    documentId: 'dpsa_http_portal',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/health.pdf'
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].applicationPortalUrl, '');
});


test('DPSA promotion retains the right provincial portal and closing date for each department', async () => {
  const text = `ANNEXURE Z
PROVINCIAL ADMINISTRATION: GAUTENG
DEPARTMENT OF ECONOMIC DEVELOPMENT
APPLICATIONS : Apply online to the https: jobs.gauteng.gpg.gov.za website only.
CLOSING DATE : 21 December 2026
OTHER POST
POST 44/390 : DEPUTY DIRECTOR: CONSUMER INVESTIGATIONS REF NO: REFS/057544
CENTRE : Umnotho House Johannesburg
REQUIREMENTS : Degree in Law and investigations experience.
DUTIES : Manage consumer complaints and investigations.
ENQUIRIES : Siphiwe Nhlapho.
PROVINCIAL TREASURY
APPLICATIONS : Applications should be submitted online at: https://jobs.gauteng.gov.za
CLOSING DATE : 22 December 2026 @00:00 midnight
OTHER POST
POST 44/391 : ASSISTANT DIRECTOR: ACCOUNTING COMPLIANCE REF NO: REFS/057547
CENTRE : Johannesburg
REQUIREMENTS : Tertiary qualification in Accounting or Finance.
DUTIES : Manage statutory deductions and accounting compliance.`;
  const drafts = parseDpsaAnnexureText(text, {
    documentId: 'dpsa_gauteng_promote',
    departmentOrProvince: 'Gauteng',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/z.pdf'
  });
  const values = new Map(drafts.map(draft => [
    'employment:dpsa:draft:' + draft.vacancyId, JSON.stringify(draft)
  ]));
  const keys = [...values.keys()].map(name => ({ name }));
  const kv = {
    list: async () => ({ keys }),
    get: async name => values.get(name) || null,
    put: async (name, value) => values.set(name, value)
  };
  const inserts = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            run: async () => {
              inserts.push({ sql, args });
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
  const result = await promoteDpsaVacancyDrafts(db, kv, { now: Date.UTC(2026, 11, 14) });
  assert.equal(result.promoted, 2);
  assert.equal(inserts.length, 2);
  const first = JSON.parse(inserts[0].args[11]);
  const second = JSON.parse(inserts[1].args[11]);
  assert.equal(first.applicationPortalUrl, 'https://jobs.gauteng.gpg.gov.za/');
  assert.equal(first.closingDate, '2026-12-21');
  assert.equal(second.applicationPortalUrl, 'https://jobs.gauteng.gov.za/');
  assert.equal(second.closingDate, '2026-12-22');
  assert.equal(inserts[0].args[2], 'Department of ECONOMIC DEVELOPMENT');
  assert.equal(inserts[1].args[2], 'PROVINCIAL TREASURY');
});
