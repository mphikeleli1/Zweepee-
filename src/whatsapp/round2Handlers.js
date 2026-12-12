// Retired compatibility module. Raw user text is never a routing authority.
// Callers must use the validated AI intent envelope and destination registry.
export function processRound2RuleBookRequest(_waId, _rawText, _session, _userProfile, _agentFactory, _validatedRoute = null) {
  return null;
}
