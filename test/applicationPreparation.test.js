import test from "node:test";
import assert from "node:assert/strict";
import { createApplicationPreparation } from "../src/core/applicationPreparation.js";

const task = { id: "task-1", actorId: "actor-1", stateVersion: 8 };
const proposal = {
  taskId: "task-1", stateVersion: 8, requestedCapability: "EMPLOYMENT",
  requestedAction: "PREPARE_APPLICATION",
  entities: { selectedVacancy: {
    id: "GREENHOUSE:Employer:123", providerJobId: "123", title: "Drone Pilot",
    company: "Employer", location: "Gauteng", description: "Pilot role",
    url: "https://boards.greenhouse.io/employer/jobs/123", sourceType: "GREENHOUSE"
  }}
};

test("application preparation snapshots only the selected trusted vacancy and remains preparation-only", () => {
  const result = createApplicationPreparation({ task, proposal, clock: () => 1760000000000 });
  assert.equal(result.status, "NEEDS_INPUT");
  assert.equal(result.applicationDraft.status, "PREPARATION_ONLY");
  assert.equal(result.applicationDraft.vacancy.id, "GREENHOUSE:Employer:123");
  assert.equal(result.applicationDraft.vacancy.url, proposal.entities.selectedVacancy.url);
  assert.match(result.question, /upload your current CV/);
  assert.equal(result.applicationDraft.providerSubmission, "NOT_CONFIGURED");
});

test("application preparation rejects stale task bindings", () => {
  assert.throws(() => createApplicationPreparation({ task,
    proposal: { ...proposal, stateVersion: 7 } }),
    error => error.code === "APPLICATION_PREPARATION_TASK_BINDING_INVALID");
});

test("application preparation rejects untrusted vacancy URLs", () => {
  assert.throws(() => createApplicationPreparation({ task,
    proposal: { ...proposal, entities: { selectedVacancy: {
      ...proposal.entities.selectedVacancy, url: "https://example.com/fake-job"
    }}}}), error => error.code === "APPLICATION_VACANCY_SOURCE_UNTRUSTED");
});

test("application preparation requires a provider-backed selected vacancy", () => {
  assert.throws(() => createApplicationPreparation({ task,
    proposal: { ...proposal, entities: { selectedVacancy: null }}}),
    error => error.code === "APPLICATION_VACANCY_SELECTION_REQUIRED");
});
