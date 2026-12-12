// Retired compatibility module. Raw user text is never a routing authority.
// Callers must use the validated AI intent envelope and destination registry.
export function processRegressionRuleBookRequest(_waId, _rawText, _session, _userProfile, _agentFactory, _validatedRoute = null) {
  return null;
}
