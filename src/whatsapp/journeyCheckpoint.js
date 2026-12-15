// Parked WhatsApp journeys contain user-provided answers and must never be
// silently evicted to enforce an arbitrary queue length.
export function appendParkedSessionJourney(session, checkpoint) {
  const existing = Array.isArray(session?.parkedSessionJourneys)
    ? session.parkedSessionJourneys : [];
  return [...existing, checkpoint];
}
