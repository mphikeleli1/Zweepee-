const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value, max = 512) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function validateInterpretation(value) {
  if (!isRecord(value)) return { ok: false, code: 'INTERPRETATION_NOT_OBJECT' };
  if (!isText(value.intent, 128)) return { ok: false, code: 'INTERPRETATION_INTENT_INVALID' };
  if (!Array.isArray(value.entities) || value.entities.length > 40) {
    return { ok: false, code: 'INTERPRETATION_ENTITIES_INVALID' };
  }
  if (!Array.isArray(value.missing) || value.missing.length > 40 ||
      value.missing.some((item) => !isText(item, 128))) {
    return { ok: false, code: 'INTERPRETATION_MISSING_FIELDS_INVALID' };
  }
  if (!['HIGH', 'MEDIUM', 'LOW'].includes(value.confidence)) {
    return { ok: false, code: 'INTERPRETATION_CONFIDENCE_INVALID' };
  }
  if (value.entities.some((entity) => !isRecord(entity) ||
      !isText(entity.type, 64) || !isText(entity.value, 512) ||
      !isText(entity.evidence, 1000))) {
    return { ok: false, code: 'INTERPRETATION_ENTITY_INVALID' };
  }
  if (value.clarification !== null && value.clarification !== undefined &&
      !isText(value.clarification, 1000)) {
    return { ok: false, code: 'INTERPRETATION_CLARIFICATION_INVALID' };
  }
  return {
    ok: true,
    interpretation: Object.freeze({
      intent: value.intent.trim(),
      entities: value.entities.map((entity) => ({
        type: entity.type.trim(),
        value: entity.value.trim(),
        evidence: entity.evidence.trim()
      })),
      missing: [...value.missing],
      confidence: value.confidence,
      clarification: value.clarification?.trim() || null
    })
  };
}
