const PROVIDERS = new Set(["GREEN_API","META_WEBHOOK"]);
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const safeId = value => typeof value === "string" && value.length > 0 && value.length <= 256;
function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

/**
 * Converts already-authenticated provider data into Core 3's typed envelope.
 * It never guesses missing media provenance, button IDs or location values.
 */
export function normalizeCore3InboundEvent(input) {
  if (!isRecord(input) || !PROVIDERS.has(input.provider) ||
      !safeId(input.eventId) || !safeId(input.actorId) || !safeId(input.claimToken) ||
      !isRecord(input.senderLock) || !safeId(input.senderLock.token) ||
      !Number.isSafeInteger(input.senderLock.fence) || input.senderLock.fence < 1) {
    throw new Error("CORE3_INBOUND_NORMALIZATION_IDENTITY_INVALID");
  }

  let message;
  if (input.button != null) {
    if (!isRecord(input.button) || !safeId(input.button.id) ||
        typeof input.button.title !== "string" || !input.button.title.trim()) {
      throw new Error("CORE3_BUTTON_PROVENANCE_INVALID");
    }
    message = {kind:"BUTTON",button:{id:input.button.id,title:input.button.title}};
  } else if (input.location != null) {
    const point=input.location;
    if (!isRecord(point) || !Number.isFinite(point.latitude) ||
        !Number.isFinite(point.longitude) || point.latitude < -90 ||
        point.latitude > 90 || point.longitude < -180 || point.longitude > 180) {
      throw new Error("CORE3_LOCATION_PROVENANCE_INVALID");
    }
    message={kind:"LOCATION",location:{latitude:point.latitude,longitude:point.longitude}};
  } else {
    const modality=input.modality || "TEXT";
    const kinds={
      TEXT:"TEXT",VOICE:"VOICE_TRANSCRIPT",IMAGE:"IMAGE_TEXT",DOCUMENT:"DOCUMENT_TEXT"
    };
    const kind=kinds[modality];
    if (!kind || typeof input.text !== "string" || !input.text.trim() || input.text.length>12000) {
      throw new Error("CORE3_TEXT_OR_MODALITY_INVALID");
    }
    if (kind !== "TEXT") {
      const expected=kind==="VOICE_TRANSCRIPT"?"WHATSAPP_AUDIO"
        :kind==="IMAGE_TEXT"?"WHATSAPP_IMAGE":"WHATSAPP_DOCUMENT";
      const provenance=input.provenance;
      if (!isRecord(provenance) || provenance.sourceType!==expected ||
          !safeId(provenance.sourceId) || !safeId(provenance.method) ||
          typeof provenance.confidence!=="number" || !Number.isFinite(provenance.confidence) ||
          provenance.confidence<0.65 || provenance.confidence>1) {
        throw new Error("CORE3_MEDIA_PROVENANCE_REQUIRED");
      }
      message={kind,text:input.text,provenance:{
        sourceType:provenance.sourceType,sourceId:provenance.sourceId,
        method:provenance.method,confidence:provenance.confidence
      }};
    } else message={kind,text:input.text};
  }

  return Object.freeze({
    provider:input.provider,eventId:input.eventId,actorId:input.actorId,
    claimToken:input.claimToken,
    senderLock:deepFreeze({token:input.senderLock.token,fence:input.senderLock.fence}),
    message:deepFreeze(message)
  });
}
