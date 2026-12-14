const clean = (value, max = 12000) => String(value ?? '')
  .replace(/\\u00ad/g, '')
  .replace(/[\\t ]+/g, ' ')
  .replace(/\\s+\\n/g, '\\n')
  .trim()
  .slice(0, max);

const FIELD_LABELS = [
  'DIRECTORATE', 'CHIEF DIRECTORATE', 'SALARY', 'CENTRE', 'REQUIREMENTS',
  'DUTIES', 'ENQUIRIES', 'APPLICATIONS', 'NOTE', 'CONTACT'
];

function field(text, name, max = 12000) {
  const label = new RegExp('(?:^|\\n)\\s*' + name.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&') + '\\s*:\\s*', 'i');
  const match = label.exec(text);
  if (!match) return '';
  const start = match.index + match[0].length;
  const rest = text.slice(start);
  const boundary = new RegExp('(?:^|\\n)\\s*(?:' + FIELD_LABELS.filter((item) => item !== name)
    .map((item) => item.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')).join('|') +
    ')\\s*:', 'i').exec(rest);
  const nextPost = /(?:^|\\n)\\s*POST\\s+\\d{1,3}\\/\\d{1,3}\\s*[:\\-–]/i.exec(rest);
  const ends = [boundary?.index, nextPost?.index, rest.length].filter(Number.isFinite);
  return clean(rest.slice(0, Math.min(...ends)), max);
}

function parseClosingDate(text) {
  const match = String(text).match(/CLOSING\\s+DATE\\s*:\\s*(\\d{1,2})\\s+([A-Za-z]+)\\s+(\\d{4})(?:\\s+at\\s+(\\d{1,2}):(\\d{2}))?/i);
  if (!match) return null;
  const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  const month = months.indexOf(match[2].toLowerCase());
  if (month < 0) return null;
  const day = Number(match[1]);
  const year = Number(match[3]);
  const hour = Number(match[4] || 23);
  const minute = Number(match[5] || 59);
  const timestamp = Date.UTC(year, month, day, hour, minute);
  const check = new Date(timestamp);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day ||
      hour > 23 || minute > 59) return null;
  return { date: `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`, timestamp };
}

function stableId(value) {
  return 'dpsa_vac_' + Array.from(String(value)).reduce((hash, char) =>
    ((hash * 33) ^ char.charCodeAt(0)) >>> 0, 5381).toString(36);
}

/**
 * Splits official DPSA annexure text into evidence-backed vacancy drafts.
 * Drafts stay in KV and are never exposed as active vacancies by this module.
 */
export function parseDpsaAnnexureText(text, document = {}) {
  const source = String(text || '').replace(/\\r/g, '');
  const starts = [...source.matchAll(/(?:^|\\n)\\s*POST\\s+(\\d{1,3}\\/\\d{1,3})\\s*[:\\-–]\\s*/gim)]
    .map((match) => ({ index: match.index + (match[0].startsWith('\\n') ? 1 : 0), code: match[1], end: match.index + match[0].length }));
  const headerDepartment = clean(source.match(/(?:^|\\n)\\s*DEPARTMENT\\s+OF\\s+([^\\n(]+)/i)?.[1] || '', 180);
  const annexureClosing = parseClosingDate(source.slice(0, starts[0]?.index ?? source.length));
  const drafts = [];

  for (let i = 0; i < starts.length; i++) {
    const current = starts[i];
    const block = source.slice(current.index, starts[i + 1]?.index ?? source.length).trim();
    if (!block) continue;
    const reference = block.match(/\\bREF(?:ERENCE)?\\s*(?:NO|NUMBER)\\s*:\\s*([A-Z0-9./-]{3,80})/i)?.[1] || '';
    const titleRegion = block.slice(current.end - current.index);
    const title = clean(titleRegion.split(/\\bREF(?:ERENCE)?\\s*(?:NO|NUMBER)\\s*:/i)[0]
      .split(/\\n\\s*(?:DIRECTORATE|CHIEF DIRECTORATE|SALARY|CENTRE|REQUIREMENTS)\\s*:/i)[0]
      .replace(/\\([^)]*(?:re-advert|previously applied)[^)]*\\)/ig, ''), 240)
      .replace(/^[ :–-]+|[ :–-]+$/g, '');
    const centre = field(block, 'CENTRE', 500).split('\\n')[0].trim();
    const salary = field(block, 'SALARY', 500).split('\\n')[0].trim();
    const requirements = field(block, 'REQUIREMENTS', 9000);
    const duties = field(block, 'DUTIES', 9000);
    const applications = field(block, 'APPLICATIONS', 4000);
    const enquiries = field(block, 'ENQUIRIES', 1500);
    const closing = parseClosingDate(block) || annexureClosing;
    const applicationEmail = applications.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i)?.[0] || '';
    const missing = [];
    if (!title) missing.push('TITLE');
    if (!reference) missing.push('REFERENCE_NUMBER');
    if (!centre) missing.push('LOCATION');
    if (!closing) missing.push('CLOSING_DATE');
    if (!requirements && !duties) missing.push('ROLE_DETAIL');
    if (!applications) missing.push('APPLICATION_INSTRUCTIONS');
    const sourceKey = [document.documentId || document.documentUrl || 'unknown', current.code, reference || i].join('|');
    drafts.push({
      vacancyId: stableId(sourceKey),
      source: 'OFFICIAL_DPSA',
      documentId: document.documentId || '',
      circular: document.circular || '',
      circularTitle: document.circularTitle || '',
      departmentOrProvince: document.departmentOrProvince || '',
      employer: headerDepartment || document.departmentOrProvince || 'Public Service department — confirm from advert',
      title,
      postCode: current.code,
      referenceNumber: reference,
      location: centre,
      salary,
      closingDate: closing?.date || '',
      closingAt: closing?.timestamp || null,
      requirements,
      duties,
      applicationInstructions: applications,
      applicationEmail,
      enquiries,
      sourceUrl: document.documentUrl || '',
      circularPageUrl: document.circularPageUrl || '',
      sourceEvidence: block.slice(0, 16000),
      readiness: missing.length ? 'INCOMPLETE_SOURCE_EXTRACTION' : 'PENDING_VALIDATION',
      missingFields: missing,
      status: 'PENDING_VALIDATION',
      sourceVerified: false
    });
  }
  return drafts;
}
