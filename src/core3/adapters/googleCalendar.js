/**
 * Standalone Core 3 Google Calendar capability adapter.
 *
 * This module is deliberately not registered by the Worker yet: production
 * startup still requires complete manifest coverage. Core 3's executor owns
 * durable operation leases and the task-bound approval boundary; do not call
 * the legacy Core 2 prepareCoreAction/executeCoreAction helpers here, because
 * that would create a second approval/lease path.
 *
 * The caller supplies a deterministic input mapper. The adapter never parses
 * raw message text or infers event fields from it.
 */
import { GoogleWorkspaceAdapter } from "../../integrations/googleWorkspace.js";

const CAPABILITY_ID = "productivity.work_assistant";
const INTENT = "GOOGLE_CALENDAR";
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

function requireEmail(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 320 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    throw new TypeError("GOOGLE_CALENDAR_ACCOUNT_REQUIRED");
  }
  return value.trim().toLowerCase();
}

function validateCalendarInput(input) {
  if (!isRecord(input) || !isRecord(input.event)) {
    return { ok: false, code: "GOOGLE_CALENDAR_EVENT_REQUIRED" };
  }
  const event = input.event;
  if (typeof event.summary !== "string" || !event.summary.trim() ||
      !isRecord(event.start) || !isRecord(event.end) ||
      !(typeof event.start.dateTime === "string" || typeof event.start.date === "string") ||
      !(typeof event.end.dateTime === "string" || typeof event.end.date === "string")) {
    return { ok: false, code: "GOOGLE_CALENDAR_EVENT_FIELDS_INVALID" };
  }
  if (event.start.dateTime && Number.isNaN(Date.parse(event.start.dateTime))) {
    return { ok: false, code: "GOOGLE_CALENDAR_START_INVALID" };
  }
  if (event.end.dateTime && Number.isNaN(Date.parse(event.end.dateTime))) {
    return { ok: false, code: "GOOGLE_CALENDAR_END_INVALID" };
  }
  if (event.start.dateTime && event.end.dateTime &&
      Date.parse(event.end.dateTime) <= Date.parse(event.start.dateTime)) {
    return { ok: false, code: "GOOGLE_CALENDAR_END_MUST_FOLLOW_START" };
  }
  return { ok: true };
}

/**
 * @param {object} options
 * @param {GoogleWorkspaceAdapter} options.workspace Existing Google Workspace provider adapter.
 * @param {(task: object, message: object) => object} options.resolveInput
 *        Deterministic mapper from validated interpretation entities to
 *        { email, calendarId?, event }. It must not inspect raw message text.
 */
export function createGoogleCalendarCore3Capability({ workspace, resolveInput }) {
  if (!workspace || typeof workspace.prepare !== "function" ||
      typeof workspace.execute !== "function" ||
      typeof workspace.lookupByIdempotencyKey !== "function" ||
      !workspace.oauth || typeof workspace.oauth.listAccounts !== "function") {
    throw new TypeError("GOOGLE_CALENDAR_WORKSPACE_ADAPTER_REQUIRED");
  }
  if (typeof resolveInput !== "function") {
    throw new TypeError("GOOGLE_CALENDAR_DETERMINISTIC_INPUT_MAPPER_REQUIRED");
  }

  return Object.freeze({
    id: CAPABILITY_ID,
    version: "1.0.0",
    name: "Google Calendar event creation",
    description: "Creates a Google Calendar event in the user's connected account.",
    intents: Object.freeze([INTENT]),
    risk: "HIGH",
    requiresApproval: true,
    enabled: true,
    prepareSideEffectFree: true,
    idempotencyMode: "RECONCILE_BEFORE_RETRY",
    inputContract: Object.freeze({
      type: "object",
      required: ["email", "event.summary", "event.start", "event.end"]
    }),
    entityTypes: Object.freeze(["email", "event_title", "event_start", "event_end"]),

    async health() {
      const methodsReady = typeof workspace.prepare === "function" &&
        typeof workspace.execute === "function" &&
        typeof workspace.lookupByIdempotencyKey === "function";
      if (!methodsReady || typeof workspace.oauth.db?.prepare !== "function") {
        return { ready: false, code: "GOOGLE_CALENDAR_PROVIDER_UNAVAILABLE" };
      }
      try {
        await workspace.oauth.db.prepare("SELECT 1 AS ready").first();
        return { ready: true };
      } catch {
        return { ready: false, code: "GOOGLE_CALENDAR_STORAGE_UNAVAILABLE" };
      }
    },

    async authorize(context) {
      if (!isRecord(context) || typeof context.actorId !== "string" || !context.actorId.trim()) return false;
      try {
        const accounts = await workspace.oauth.listAccounts(context.actorId);
        const requested = requireEmail(resolveInput(context.task, context.message).email);
        return Array.isArray(accounts) && accounts.some(account =>
          typeof account?.email === "string" && account.email.toLowerCase() === requested);
      } catch {
        return false;
      }
    },

    async policy(context) {
      if (!isRecord(context) || !isRecord(context.task)) {
        return { allowed: false, code: "GOOGLE_CALENDAR_TASK_CONTEXT_INVALID" };
      }
      return {
        allowed: true,
        requiresApproval: true,
        approvalScope: "THIS_GOOGLE_CALENDAR_EVENT_ONLY"
      };
    },

    async prepare(context) {
      try {
        if (!isRecord(context) || !isRecord(context.task) || !isRecord(context.message)) {
          return { ok: false, code: "GOOGLE_CALENDAR_TASK_CONTEXT_INVALID" };
        }
        const input = resolveInput(context.task, context.message);
        const validation = validateCalendarInput(input);
        if (!validation.ok) return validation;
        const email = requireEmail(input.email);
        const prepared = await workspace.prepare(
          { ...input, email },
          { action: "calendar.create" }
        );
        if (!isRecord(prepared?.operation) || prepared.operation.kind !== "calendar.create" ||
            !isRecord(prepared.preview) || typeof prepared.operation.eventId !== "string") {
          return { ok: false, code: "GOOGLE_CALENDAR_PREPARATION_INVALID" };
        }
        return {
          ok: true,
          payload: Object.freeze({
            provider: "GOOGLE_CALENDAR",
            accountId: email,
            preview: prepared.preview,
            operation: prepared.operation
          })
        };
      } catch (error) {
        return {
          ok: false,
          code: /^[A-Z0-9_]{1,80}$/.test(String(error?.message || ""))
            ? error.message : "GOOGLE_CALENDAR_PREPARATION_FAILED"
        };
      }
    },

    async execute(context) {
      try {
        const payload = context?.request;
        if (!isRecord(payload) || payload.provider !== "GOOGLE_CALENDAR" ||
            !isRecord(payload.operation) || payload.operation.kind !== "calendar.create" ||
            typeof context.actorId !== "string" || !context.actorId.trim()) {
          return { ok: false, code: "GOOGLE_CALENDAR_OPERATION_INVALID" };
        }
        const result = await workspace.execute(payload.operation, { userId: context.actorId });
        if (!isRecord(result) || result.provider !== "calendar" ||
            typeof result.eventId !== "string" || !result.eventId) {
          return { ok: false, code: "GOOGLE_CALENDAR_PROVIDER_RESULT_UNCONFIRMED" };
        }
        return {
          ok: true,
          providerReference: result.eventId,
          eventId: result.eventId,
          calendarId: result.calendarId,
          htmlLink: result.htmlLink || null
        };
      } catch {
        // Core 3 executor records uncertain outcomes and reconciles before retry.
        return { ok: false, code: "GOOGLE_CALENDAR_EXECUTION_OUTCOME_UNKNOWN" };
      }
    },

    async reconcile(context) {
      try {
        const payload = context?.request;
        if (!isRecord(payload) || !isRecord(payload.operation) ||
            payload.operation.kind !== "calendar.create" ||
            typeof context.actorId !== "string" || !context.actorId.trim()) {
          return { status: "UNKNOWN" };
        }
        const lookup = await workspace.lookupByIdempotencyKey(payload.operation, {
          userId: context.actorId
        });
        if (lookup?.status === "FOUND" && isRecord(lookup.submission) &&
            typeof lookup.submission.eventId === "string") {
          return {
            status: "COMPLETED",
            providerReference: lookup.submission.eventId,
            result: {
              ok: true,
              providerReference: lookup.submission.eventId,
              eventId: lookup.submission.eventId,
              calendarId: lookup.submission.calendarId,
              htmlLink: lookup.submission.htmlLink || null
            }
          };
        }
        if (lookup?.status === "NOT_FOUND" && lookup.definitive === true) {
          return { status: "NOT_EXECUTED", noSideEffectConfirmed: true };
        }
        return { status: "UNKNOWN" };
      } catch {
        return { status: "UNKNOWN" };
      }
    }
  });
}

/** Convenience factory using the existing Google Workspace OAuth/provider pair. */
export function createGoogleCalendarCore3Adapter({ oauth, fetchImpl = fetch, resolveInput }) {
  return createGoogleCalendarCore3Capability({
    workspace: new GoogleWorkspaceAdapter({ oauth, fetchImpl }),
    resolveInput
  });
}
