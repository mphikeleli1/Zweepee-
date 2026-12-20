/**
 * Central policy for preventing external side effects in isolated preview Workers.
 * The flag is deliberately exact: production is unchanged unless explicitly enabled.
 */
export function externalSideEffectsDisabled(env) {
  return env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true' || env?.APP_ENV === 'preview';
}

export function recordPreviewDryRun(action, details = {}) {
  const event = {
    event: 'mrai.preview.side_effect_blocked',
    outcome: 'DRY_RUN',
    action: String(action || 'unknown').slice(0, 100),
    details: details && typeof details === 'object' ? details : {}
  };
  console.info('[mrai-preview-dry-run] ' + JSON.stringify(event));
  return {
    success: false,
    status: 'PREVIEW_SIDE_EFFECT_BLOCKED',
    dryRun: true,
    action: event.action
  };
}
