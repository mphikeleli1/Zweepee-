import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

function makeD1() {
  let stateJson = null;
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (String(sql).includes('INSERT INTO mrai_journey_state')) stateJson = values[1];
              return { success: true, meta: { changes: 1 } };
            },
            async first() {
              if (String(sql).includes('SELECT state_json')) {
                return stateJson ? { state_json: stateJson, updated_at: 123 } : null;
              }
              return null;
            }
          };
        }
      };
    }
  };
}

test('active and parked WhatsApp journeys survive a fresh session through D1', async () => {
  const db = makeD1();
  const original = new WhatsAppSessionEngine(null, null, null, db, {});
  const session = {
    waId: '27820000000',
    step: 'GOOGLE_WORKSPACE_DRAFT',
    restaurantMenuStep: 'ITEMS',
    restaurantMenuDraft: { restaurantName: 'Busi Kitchen', items: [{ name: 'Chips', price: 25 }] },
    parkedRestaurantMenu: { step: 'ADDRESS', draft: { restaurantName: 'Busi Kitchen' } },
    parkedDriveJourney: { driveManagementDraft: { step: 'replacement', fileId: 'file-1' } },
    driveManagementDraft: { step: 'select', accountEmail: 'owner@example.com' },
    parkedHeavyweightJourney: { destinationId: 'NSFAS', stepIndex: 2, answers: { year: '2026' } },
    parkedGmailInbox: { results: { email: 'owner@example.com', messages: [{ id: 'msg-1' }] } },
    parkedGoogleWorkspaceDrafts: { universalEmailDraft: { kind: 'email', step: 'body', body: 'Draft text' } },
    pendingUniversalExecution: { service: 'Gmail', action: 'send', preview: { subject: 'Invoice' } },
    googleDocDraft: { step: 'body', title: 'Quarterly report', accountEmail: 'owner@example.com' },
    pendingAgentExecution: { executionId: 'exec-1', destinationId: 'NSFAS', status: 'AWAITING_APPROVAL' },
    pendingDocumentIntake: { objectKey: 'resume/cv.pdf', fileName: 'cv.pdf' },
    pendingCvProfileDraft: { fields: { education: 'Diploma' } },
    pendingPublicRestaurantBrand: 'kfc',
    pendingCompositeText: 'hotel and liquor request awaiting age verification',
    pendingApplicationPack: { applicationRef: 'MR-APP-101', vacancySnapshot: { title: 'Drone Specialist Pilot', company: 'Example Aviation' } },
    jobSearchVacancies: [{ vacancy_id: 'VAC-101', title: 'Drone Specialist Pilot', company_name: 'Example Aviation' }]
  };

  await original.saveSession(session.waId, session);

  const restoredEngine = new WhatsAppSessionEngine(null, null, null, db, {});
  const restored = await restoredEngine.getSession(session.waId);

  assert.equal(restored.step, session.step, 'the session step must be included in the same durable snapshot as active journey fields');
  for (const key of [
    'restaurantMenuStep',
    'restaurantMenuDraft',
    'parkedRestaurantMenu',
    'parkedDriveJourney',
    'driveManagementDraft',
    'parkedHeavyweightJourney',
    'parkedGmailInbox',
    'parkedGoogleWorkspaceDrafts',
    'pendingUniversalExecution',
    'googleDocDraft',
    'pendingAgentExecution',
    'pendingDocumentIntake',
    'pendingCvProfileDraft',
    'pendingPublicRestaurantBrand',
    'pendingCompositeText',
    'pendingApplicationPack',
    'jobSearchVacancies'
  ]) {
    assert.deepEqual(restored[key], session[key], key + ' should survive D1 restore');
  }
});

test('D1 journey snapshots preserve explicit nulls so completed checkpoints can be cleared', async () => {
  const db = makeD1();
  const engine = new WhatsAppSessionEngine(null, null, null, db, {});
  const session = { waId: '27820000000', parkedRestaurantMenu: null, parkedDriveJourney: null };
  await engine.saveSession(session.waId, session);
  const restored = await new WhatsAppSessionEngine(null, null, null, db, {}).getSession(session.waId);
  assert.equal(restored.parkedRestaurantMenu, null);
  assert.equal(restored.parkedDriveJourney, null);
});
