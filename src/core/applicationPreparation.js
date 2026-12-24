import { CoreError } from "./index.js";

const safeVacancyUrl = (value, sourceType) => {
  let url;
  try { url = new URL(value); } catch { throw new CoreError("APPLICATION_VACANCY_URL_INVALID"); }
  if (url.protocol !== "https:") throw new CoreError("APPLICATION_VACANCY_URL_INVALID");
  const host = url.hostname.toLowerCase();
  const allowed = sourceType === "GREENHOUSE"
    ? host === "boards.greenhouse.io" || host === "job-boards.greenhouse.io" || host.endsWith(".greenhouse.io")
    : sourceType === "LEVER"
      ? host === "jobs.lever.co" || host === "jobs.eu.lever.co"
      : false;
  if (!allowed) throw new CoreError("APPLICATION_VACANCY_SOURCE_UNTRUSTED");
  return url.toString();
};

export function createApplicationPreparation({ task, proposal, clock = () => Date.now() }) {
  if (!task?.id || !task.actorId || !Number.isInteger(task.stateVersion) ||
      proposal?.taskId !== task.id || proposal?.stateVersion !== task.stateVersion ||
      proposal?.requestedCapability !== "EMPLOYMENT" ||
      proposal?.requestedAction !== "PREPARE_APPLICATION") {
    throw new CoreError("APPLICATION_PREPARATION_TASK_BINDING_INVALID");
  }
  const vacancy = proposal.entities?.selectedVacancy;
  if (!vacancy || typeof vacancy.id !== "string" || !vacancy.id ||
      typeof vacancy.providerJobId !== "string" || !vacancy.providerJobId ||
      typeof vacancy.title !== "string" || !vacancy.title.trim() ||
      typeof vacancy.company !== "string" || !vacancy.company.trim() ||
      !["GREENHOUSE", "LEVER"].includes(vacancy.sourceType)) {
    throw new CoreError("APPLICATION_VACANCY_SELECTION_REQUIRED");
  }
  const snapshot = Object.freeze({
    id: vacancy.id,
    providerJobId: vacancy.providerJobId,
    title: vacancy.title.trim(),
    company: vacancy.company.trim(),
    location: typeof vacancy.location === "string" ? vacancy.location.trim() : "",
    description: typeof vacancy.description === "string" ? vacancy.description.slice(0, 1200) : "",
    url: safeVacancyUrl(vacancy.url, vacancy.sourceType),
    sourceType: vacancy.sourceType,
    selectedAt: new Date(clock()).toISOString()
  });
  return Object.freeze({
    status: "NEEDS_INPUT",
    field: "applicationDocuments",
    question: "I’ve saved the exact vacancy you selected: " + snapshot.title + " at " + snapshot.company +
      ". Please upload your current CV so I can prepare the application. Nothing has been submitted.",
    applicationDraft: Object.freeze({
      status: "PREPARATION_ONLY",
      vacancy: snapshot,
      applicantDocuments: [],
      providerSubmission: "NOT_CONFIGURED"
    })
  });
}
