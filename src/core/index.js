export class CoreError extends Error {
  constructor(code, message = code) {
    super(message);
    this.name = "CoreError";
    this.code = code;
  }
}

const TERMINAL = new Set(["COMPLETED", "CANCELLED", "FAILED"]);

export function createTask({ actorId, capability, now = Date.now() }) {
  if (!actorId || !capability) throw new CoreError("INVALID_TASK_INPUT");
  return Object.freeze({
    id: crypto.randomUUID(),
    actorId,
    capability,
    status: "NEEDS_INPUT",
    stateVersion: 1,
    createdAt: now,
    updatedAt: now,
    pendingQuestion: null,
    lastInterpretation: null
  });
}

export function applyInterpretation(task, proposal, { actorId, validatedCapability = null, now = Date.now() } = {}) {
  if (!task || !proposal || !actorId) throw new CoreError("INVALID_INTERPRETATION_INPUT");
  if (task.actorId !== actorId) throw new CoreError("TASK_ACTOR_MISMATCH");
  if (TERMINAL.has(task.status)) throw new CoreError("TASK_TERMINAL");
  if (proposal.taskId !== task.id || proposal.stateVersion !== task.stateVersion) {
    throw new CoreError("STALE_OR_UNBOUND_INTERPRETATION");
  }
  if (typeof proposal.intent !== "string" || !proposal.intent.trim()) {
    throw new CoreError("INVALID_INTERPRETATION");
  }

  if(validatedCapability!==null &&
    (typeof validatedCapability!=="string"||validatedCapability!==proposal.requestedCapability||
      !proposal.requestedAction))throw new CoreError("INTERPRETATION_CAPABILITY_NOT_CORE_VALIDATED");
  const next = {
    ...task,
    capability: validatedCapability ?? task.capability,
    status: proposal.missingInformation?.length ? "NEEDS_INPUT" : "READY_FOR_VALIDATION",
    stateVersion: task.stateVersion + 1,
    updatedAt: now,
    pendingQuestion: proposal.missingInformation?.length
      ? proposal.clarificationQuestion ?? "What information is missing so I can continue?"
      : null,
    lastInterpretation: Object.freeze({
      intent: proposal.intent,
      requestedCapability: proposal.requestedCapability ?? null,
      requestedAction: proposal.requestedAction ?? null,
      entities: proposal.entities ?? {},
      missingInformation: proposal.missingInformation ?? []
    })
  };
  return Object.freeze(next);
}

export function assertNoImplicitApproval(event) {
  if (!event || event.type !== "ACTION_APPROVAL") throw new CoreError("NOT_AN_APPROVAL_EVENT");
  const required = ["actorId", "taskId", "action", "target", "payloadHash", "stateVersion", "expiresAt", "approvalId"];
  if (required.some((key) => event[key] === undefined || event[key] === null || event[key] === "")) {
    throw new CoreError("INCOMPLETE_APPROVAL_EVIDENCE");
  }
  if (event.expiresAt <= Date.now()) throw new CoreError("APPROVAL_EXPIRED");
  return true;
}

export function routeInbound(event, ports) {
  if (!event || typeof event.kind !== "string") throw new CoreError("INVALID_INBOUND_EVENT");
  if (event.kind === "FREEFORM_TEXT" || event.kind === "VOICE_TRANSCRIPT") {
    if (typeof event.text !== "string" || !event.text.trim()) {
      throw new CoreError("EMPTY_NATURAL_LANGUAGE_INPUT");
    }
    if (!ports?.interpret) throw new CoreError("INTERPRETER_UNAVAILABLE");
    return ports.interpret(event);
  }
  if (event.kind === "PROTOCOL") {
    if (!ports?.verifyProtocolEvent) throw new CoreError("PROTOCOL_VERIFIER_UNAVAILABLE");
    return ports.verifyProtocolEvent(event);
  }
  if (["VOICE_NOTE", "IMAGE", "DOCUMENT", "LOCATION"].includes(event.kind)) {
    if (!ports?.handleModality) throw new CoreError("MODALITY_ADAPTER_UNAVAILABLE");
    return ports.handleModality(event);
  }
  throw new CoreError("UNSUPPORTED_INBOUND_KIND");
}
