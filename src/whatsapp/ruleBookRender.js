/**
 * Plain-language renderer for older preparation routes.
 * Internal labels and technical connection names are deliberately not shown.
 * These routes prepare information only; they do not claim an official action.
 */
export function renderRuleBook(match) {
  const lines = [
    'I can help organise the information for this request and prepare a checklist.',
    '',
    "I don't have a working connection to the official service yet, so I can't check your account or submit anything."
  ];
  if (match?.sentinelPause === 'Y') {
    lines.push("I'll ask you before anything is sent, filed or paid.");
  }
  lines.push('', 'Nothing has been filed, sent or paid.');
  return lines.join('\n');
}
