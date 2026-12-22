/**
 * Validates a dictated professional note and its optional links before persistence.
 * This policy never creates or updates records.
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export function validateProfessionalVoiceNote(record, {
  actorId, inputModality, transcript, clientReference = null, projectReference = null
} = {}) {
  if (!isRecord(record) || record.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
      typeof actorId !== 'string' || actorId !== record.actorId) {
    return { ok: false, code: 'PROFESSIONAL_VOICE_NOTE_SCOPE_INVALID' };
  }
  if (inputModality !== 'VOICE_TRANSCRIPT') {
    return { ok: false, code: 'PROFESSIONAL_VOICE_NOTE_REQUIRES_VOICE_INPUT' };
  }
  if (typeof transcript !== 'string' || !transcript.trim() || transcript.length > 12000 ||
      [clientReference, projectReference].some((value) =>
        value != null && (typeof value !== 'string' || !value.trim() || value.length > 240))) {
    return { ok: false, code: 'PROFESSIONAL_VOICE_NOTE_INVALID' };
  }
  if (clientReference) {
    const clients = Array.isArray(record.clientRecords) ? record.clientRecords : [];
    const matched = clients.some((item) =>
      item?.clientRef === clientReference ||
      String(item?.name || item?.clientName || '').trim().toLocaleLowerCase() === clientReference.trim().toLocaleLowerCase());
    if (!matched) return { ok: false, code: 'PROFESSIONAL_VOICE_NOTE_CLIENT_REFERENCE_NOT_FOUND' };
  }
  if (projectReference) {
    const projects = Array.isArray(record.projects) ? record.projects : [];
    const matched = projects.some((item) =>
      item?.projectId === projectReference ||
      String(item?.name || '').trim().toLocaleLowerCase() === projectReference.trim().toLocaleLowerCase());
    if (!matched) return { ok: false, code: 'PROFESSIONAL_VOICE_NOTE_PROJECT_REFERENCE_NOT_FOUND' };
  }
  return {
    ok: true,
    note: {
      transcript: transcript.trim(),
      clientReference: clientReference || null,
      projectReference: projectReference || null,
      sourceModality: 'VOICE_TRANSCRIPT',
      sourceChannel: 'WHATSAPP',
      provenance: 'USER_DICTATED_VOICE_NOTE',
      transcriptionStatus: 'NOT_HUMAN_VERIFIED',
      storedAudio: false,
      externalMessageSent: false
    }
  };
}
