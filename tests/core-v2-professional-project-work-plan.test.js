import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProfessionalProjectWorkPlan,
  applyProfessionalProjectWorkPlan
} from '../src/core/planning/professionalProjectWorkPlan.js';

const input = {
  profileId: 'industrial_psychology_practice',
  practiceModel: 'MULTI_PRACTITIONER',
  practiceName: 'Example Practice',
  projectId: 'project-1',
  actorId: 'actor-1',
  commandIdPrefix: 'setup-2026'
};

test('professional blueprint becomes a deterministic typed project work plan', () => {
  const plan = buildProfessionalProjectWorkPlan(input);
  assert.equal(plan.ok, true);
  assert.equal(plan.mode, 'PERSISTENCE_PROPOSAL');
  assert.equal(plan.requiresOwnerConfirmation, true);
  assert.equal(plan.externalActionsPerformed, false);
  assert.ok(plan.workItems.length >= 3);
  assert.ok(plan.workItems.every((item) =>
    item.type === 'WORK_PACKAGE' && item.ownerActorId === 'actor-1' &&
    item.acceptanceCriteria.length === 3));
  assert.deepEqual(buildProfessionalProjectWorkPlan(input), plan);
});

test('planning rejects unknown profiles, unsupported practice models and invalid identifiers', () => {
  assert.deepEqual(buildProfessionalProjectWorkPlan({ ...input, profileId: 'unknown' }),
    { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' });
  assert.deepEqual(buildProfessionalProjectWorkPlan({ ...input, practiceModel: 'UNKNOWN' }),
    { ok: false, code: 'UNSUPPORTED_PRACTICE_MODEL' });
  assert.deepEqual(buildProfessionalProjectWorkPlan({ ...input, actorId: 'not valid' }),
    { ok: false, code: 'PROFESSIONAL_PROJECT_PLAN_INPUT_INVALID' });
});

test('persistence requires explicit owner confirmation and does not call service otherwise', async () => {
  let calls = 0;
  const plan = buildProfessionalProjectWorkPlan(input);
  const result = await applyProfessionalProjectWorkPlan({
    plan, expectedProjectVersion: 1,
    projectService: { async applyCommand() { calls += 1; return { ok: true, project: { version: 2 } }; } }
  });
  assert.deepEqual(result, {
    ok: false, code: 'PROFESSIONAL_PROJECT_OWNER_CONFIRMATION_REQUIRED'
  });
  assert.equal(calls, 0);
});

test('confirmed plan persists work packages sequentially through the authorised project service', async () => {
  const plan = buildProfessionalProjectWorkPlan(input);
  const calls = [];
  const service = {
    async applyCommand(args) {
      calls.push(args);
      return { ok: true, duplicate: false, project: { version: args.command.expectedVersion + 1 } };
    }
  };
  const result = await applyProfessionalProjectWorkPlan({
    projectService: service, plan, expectedProjectVersion: 4, ownerConfirmed: true
  });
  assert.equal(result.ok, true);
  assert.equal(result.completed, plan.workItems.length);
  assert.equal(calls.length, plan.workItems.length);
  assert.equal(calls[0].command.expectedVersion, 4);
  assert.equal(calls[1].command.expectedVersion, 5);
  assert.equal(calls[0].command.type, 'WORK_ITEM_CREATE');
  assert.equal(calls[0].command.workItem.type, 'WORK_PACKAGE');
  assert.ok(calls.every((call) => call.actorId === 'actor-1' && call.projectId === 'project-1'));
});

test('partial persistence failure reports completed items and stops before later writes', async () => {
  const plan = buildProfessionalProjectWorkPlan(input);
  let calls = 0;
  const result = await applyProfessionalProjectWorkPlan({
    projectService: {
      async applyCommand() {
        calls += 1;
        return calls === 1
          ? { ok: true, project: { version: 2 } }
          : { ok: false, code: 'PROJECT_VERSION_CONFLICT', retrySafe: true };
      }
    },
    plan, expectedProjectVersion: 1, ownerConfirmed: true
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PROJECT_VERSION_CONFLICT');
  assert.equal(result.completed, 1);
  assert.equal(calls, 2);
  assert.equal(result.retrySafe, true);
});


test('explicit professional workstream dependencies become persisted project dependencies', () => {
  const plan = buildProfessionalProjectWorkPlan({
    ...input,
    profileId: 'construction_project_practice',
    practiceModel: 'CONTRACTOR'
  });
  assert.equal(plan.ok, true);
  const controls = plan.workItems.find((item) => item.workstreamId === 'project_controls');
  const site = plan.workItems.find((item) => item.workstreamId === 'site_operations');
  const procurement = plan.workItems.find((item) => item.workstreamId === 'procurement');
  assert.deepEqual(controls.dependsOn, []);
  assert.deepEqual(site.dependsOn, [controls.workItemId]);
  assert.deepEqual(procurement.dependsOn, [controls.workItemId]);
});

test('persistence refuses a plan whose dependency has not been persisted first', async () => {
  const plan = buildProfessionalProjectWorkPlan(input);
  const reordered = { ...plan, workItems: [...plan.workItems].reverse().map((item, index) => ({
    ...item,
    dependsOn: index === 0 ? ['missing-predecessor'] : item.dependsOn
  })) };
  let calls = 0;
  const result = await applyProfessionalProjectWorkPlan({
    projectService: { async applyCommand() { calls += 1; return { ok: true, project: { version: calls + 1 } }; } },
    plan: reordered, expectedProjectVersion: 1, ownerConfirmed: true
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PROFESSIONAL_PROJECT_PLAN_ITEM_INVALID');
  assert.equal(calls, 0);
});


test('professionally sensitive report work packages require an independent human review', () => {
  const plan = buildProfessionalProjectWorkPlan(input);
  const reports = plan.workItems.find((item) => item.workstreamId === 'reports_and_documents');
  const intake = plan.workItems.find((item) => item.workstreamId === 'enquiries_intake');
  assert.equal(reports.requiresReview, true);
  assert.equal(intake.requiresReview, false);
});

test('review requirement is carried into the typed project creation command', async () => {
  const plan = buildProfessionalProjectWorkPlan(input);
  const calls = [];
  const service = { async applyCommand(args) {
    calls.push(args);
    return { ok: true, project: { version: args.command.expectedVersion + 1 } };
  } };
  const result = await applyProfessionalProjectWorkPlan({
    projectService: service, plan, expectedProjectVersion: 1, ownerConfirmed: true
  });
  assert.equal(result.ok, true);
  const reportCall = calls.find((call) => call.command.workItem.workstreamId === 'reports_and_documents');
  assert.equal(reportCall.command.workItem.requiresReview, true);
});


test('technical and regulated deliverables across professions carry independent human-review gates', () => {
  const cases = [
    ['geology_geoscience_practice', 'INDEPENDENT_GEOLOGIST', 'technical_delivery'],
    ['accounting_practice', 'BOOKKEEPER_OR_ACCOUNTANT', 'period_close'],
    ['audit_assurance_practice', 'INDEPENDENT_AUDITOR', 'review_reporting'],
    ['mining_engineering_operations', 'INDEPENDENT_CONSULTANT', 'risk_compliance'],
    ['metallurgy_process_practice', 'INDEPENDENT_METALLURGIST', 'plant_performance'],
    ['land_surveying_practice', 'INDEPENDENT_SURVEYOR', 'mapping_deliverables'],
    ['quantity_surveying_practice', 'INDEPENDENT_QUANTITY_SURVEYOR', 'cost_planning'],
    ['civil_engineering_practice', 'SOLE_PRACTITIONER', 'design_delivery'],
    ['laboratory_science_operations', 'DIAGNOSTIC_LABORATORY', 'results'],
    ['public_health_epidemiology', 'PUBLIC_HEALTH_INSTITUTE', 'analysis_reporting'],
    ['manufacturing_operations', 'JOB_SHOP_MANUFACTURER', 'quality'],
    ['psychiatry_practice_operations', 'INDEPENDENT_PSYCHIATRIST', 'clinical_records'],
    ['occupational_therapy_practice', 'INDEPENDENT_OCCUPATIONAL_THERAPIST', 'reports_claims'],
    ['speech_language_therapy_practice', 'INDEPENDENT_SPEECH_THERAPIST', 'documentation'],
    ['audiology_practice_operations', 'INDEPENDENT_AUDIOLOGIST', 'reports']
  ];
  for (const [profileId, practiceModel, workstreamId] of cases) {
    const plan = buildProfessionalProjectWorkPlan({
      profileId, practiceModel, projectId: 'review-project', actorId: 'owner-1',
      commandIdPrefix: 'review-setup'
    });
    assert.equal(plan.ok, true, profileId);
    assert.equal(plan.workItems.find((item) => item.workstreamId === workstreamId)?.requiresReview, true, profileId);
  }
});


test('professional work plan descriptions use everyday language, not internal record names', () => {
  const plan = buildProfessionalProjectWorkPlan(input);
  for (const item of plan.workItems) {
    assert.doesNotMatch(item.description, /workstream|records:|actions:|_[a-z]+/i);
    assert.ok(item.acceptanceCriteria.every((criterion) =>
      !/workflow|accountable owners|_[a-z]+/i.test(criterion)));
  }
});
