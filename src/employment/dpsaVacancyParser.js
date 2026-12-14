const clean = (value, max = 12000) => String(value ?? '')
  .replace(/\u00ad/g, '')
  .replace(/[ \t]+/g, ' ')
  .replace(/[ \t]*\n[ \t]*/g, '\n')
  .trim()
  .slice(0, max);

const FIELD_LABELS = [
  'DIRECTORATE', 'CHIEF DIRECTORATE', 'SALARY', 'CENTRE', 'REQUIREMENTS',
  'DUTIES', 'ENQUIRIES', 'APPLICATIONS', 'NOTE', 'CONTACT'
];

function field(text, name, max = 12000) {
  const label = new RegExp('(?:^|\\n)\\s*' + name + '\\s*:\\s*', 'i');
  const match = label.exec(text);
  if (!match) return '';
  const start = match.index + match[0].length;
  const rest = text.slice(start);
  const boundary = new RegExp('(?:^|\\n)\\s*(?:' + FIELD_LABELS.filter((item) => item !== name).join('|') + ')\\s*:', 'i').exec(rest);
  const nextPost = /(?:^|\n)\s*POST\s+\d{1,3}\/\d{1,3}\s*[:\-–]/i.exec(rest);
  const ends = [boundary?.index, nextPost?.index, rest.length].filter(Number.isFinite);
  return clean(rest.slice(0, Math.min(...ends)), max);
}

function parseClosingDate(text) {
  const match = String(text).match(/CLOSING\s+DATE\s*:\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})(?:\s*(?:at|@)\s*(\d{1,2})(?::|h)(\d{2}))?/i);
  if (!match) return null;
  const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  const month = months.indexOf(match[2].toLowerCase());
  if (month < 0) return null;
  const day = Number(match[1]);
  const year = Number(match[3]);
  const hour = Number(match[4] || 23);
  const minute = Number(match[5] || 59);
  // DPSA deadlines are South African local time (SAST, UTC+2).
  // Convert the stated local deadline to UTC for reliable expiry comparisons.
  const localCalendarCheck = new Date(Date.UTC(year, month, day));
  if (localCalendarCheck.getUTCFullYear() !== year ||
      localCalendarCheck.getUTCMonth() !== month ||
      localCalendarCheck.getUTCDate() !== day || hour > 23 || minute > 59) return null;
  const timestamp = Date.UTC(year, month, day, hour, minute) - (2 * 60 * 60 * 1000);
  return {
    date: year + '-' + String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0'),
    timestamp
  };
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
  const source = String(text || '').replace(/\r/g, '');
  const starts = [...source.matchAll(/(?:^|\n)\s*POST\s+(\d{1,3}\/\d{1,3})\s*[:\-–]\s*/gim)]
    .map((match) => ({
      index: match.index + (match[0].startsWith('\n') ? 1 : 0),
      code: match[1],
      end: match.index + match[0].length
    }));
  const headerDepartment = clean(source.match(/(?:^|\n)\s*DEPARTMENT\s+OF\s+([^\n(]+)/i)?.[1] || '', 180);
  const annexureHeaderEvidence = source.slice(0, starts[0]?.index ?? source.length).slice(-4000);
  const annexureClosing = parseClosingDate(annexureHeaderEvidence);
  const drafts = [];

  for (let i = 0; i < starts.length; i++) {
    const current = starts[i];
    const block = source.slice(current.index, starts[i + 1]?.index ?? source.length).trim();
    if (!block) continue;
    const reference = block.match(/\bREF(?:ERENCE)?\s*(?:NO|NUMBER)\s*:\s*([A-Z0-9./-]{3,80})/i)?.[1] || '';
    const titleRegion = block.slice(current.end - current.index);
    const title = clean(titleRegion.split(/\bREF(?:ERENCE)?\s*(?:NO|NUMBER)\s*:/i)[0]
      .split(/\n\s*(?:DIRECTORATE|CHIEF DIRECTORATE|SALARY|CENTRE|REQUIREMENTS)\s*:/i)[0]
      .replace(/\([^)]*(?:re-advert|previously applied)[^)]*\)/ig, ''), 240)
      .replace(/^[ :–-]+|[ :–-]+$/g, '');
    const centre = field(block, 'CENTRE', 500).split('\n')[0].trim();
    const salary = field(block, 'SALARY', 500).split('\n')[0].trim();
    const requirements = field(block, 'REQUIREMENTS', 9000);
    const duties = field(block, 'DUTIES', 9000);
    const applications = field(block, 'APPLICATIONS', 4000);
    const enquiries = field(block, 'ENQUIRIES', 1500);
    const closing = parseClosingDate(block) || annexureClosing;
    const applicationEmail = applications.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] || '';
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
      postingDate: document.postingDate || '',
      departmentOrProvince: document.departmentOrProvince || '',
      employer: headerDepartment ? 'Department of ' + headerDepartment : (document.departmentOrProvince || 'Public Service department — confirm from advert'),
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
      annexureHeaderEvidence,
      readiness: missing.length ? 'INCOMPLETE_SOURCE_EXTRACTION' : 'PENDING_VALIDATION',
      missingFields: missing,
      status: 'PENDING_VALIDATION',
      sourceVerified: false
    });
  }
  return drafts;
}


const normaliseEvidence = (value) => String(value || '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

function validOfficialDpsaPdf(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && url.hostname === 'www.dpsa.gov.za' &&
      url.pathname.startsWith('/dpsa2g/documents/vacancies/') && /\.pdf$/i.test(url.pathname);
  } catch { return false; }
}

function salaryCents(value) {
  const match = String(value || '').match(/R\s*([\d\s,]+)(?:\s*(?:-|–|to)\s*R?\s*([\d\s,]+))?/i);
  if (!match) return { min: null, max: null };
  const amount = (raw) => {
    const number = Number(String(raw || '').replace(/[\s,]/g, ''));
    return Number.isFinite(number) && number > 0 ? Math.round(number * 100) : null;
  };
  const first = amount(match[1]);
  const second = amount(match[2]);
  return { min: first, max: second || first };
}

function postingTimestamp(value) {
  const match = String(value || '').match(/(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/);
  if (!match) return null;
  const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
  const month = months.indexOf(match[2].toLowerCase());
  if (month < 0) return null;
  const date = new Date(Date.UTC(Number(match[3]), month, Number(match[1])));
  return date.getUTCDate() === Number(match[1]) ? date.getTime() : null;
}

/**
 * Promote only complete DPSA post drafts whose required values are present
 * verbatim in the extracted official annexure evidence. No AI judgment is
 * involved. Rows are inserted once and remain tied to the original PDF URL.
 */
export async function promoteDpsaVacancyDrafts(db, kv, { now = Date.now(), limit = 20 } = {}) {
  if (!db?.prepare || !kv?.list || !kv?.get || !kv?.put) {
    return { success: false, status: 'STORAGE_UNAVAILABLE', examined: 0, promoted: 0, skipped: 0, errors: [] };
  }
  const listing = await kv.list({ prefix: 'employment:dpsa:draft:', limit: 1000 });
  const summary = { success: true, examined: 0, promoted: 0, skipped: 0, expired: 0, errors: [] };
  for (const entry of (listing?.keys || []).slice(0, Math.max(1, Math.min(100, Number(limit) || 20)))) {
    const raw = await kv.get(entry.name);
    if (!raw) continue;
    let draft;
    try { draft = JSON.parse(raw); } catch { summary.skipped++; continue; }
    if (draft.status !== 'PENDING_VALIDATION' || draft.readiness !== 'PENDING_VALIDATION') continue;
    summary.examined++;

    if (Number(draft.closingAt || 0) <= now) {
      await kv.put(entry.name, JSON.stringify({ ...draft, status: 'EXPIRED', validationStatus: 'CLOSING_DATE_PASSED' }), {
        expirationTtl: 180 * 24 * 60 * 60
      });
      summary.expired++;
      continue;
    }

    const evidence = normaliseEvidence(draft.sourceEvidence);
    const headerEvidence = normaliseEvidence(draft.annexureHeaderEvidence);
    const requiredEvidence = [
      draft.title, draft.referenceNumber, draft.location, draft.applicationInstructions
    ].filter(Boolean).every((value) => evidence.includes(normaliseEvidence(value)));
    const employerEvidence = headerEvidence.includes(normaliseEvidence(draft.employer));
    const roleDetail = Boolean(draft.requirements || draft.duties);
    const destination = Boolean(draft.applicationEmail) ||
      (/hand delivery|postal|post to|deliver to/i.test(draft.applicationInstructions || '') &&
        /\d/.test(draft.applicationInstructions || '')) ||
      (/online|e-recruitment/i.test(draft.applicationInstructions || '') &&
        /https:\/\/[^\s]+/i.test(draft.applicationInstructions || ''));
    const valid = validOfficialDpsaPdf(draft.sourceUrl) && requiredEvidence &&
      employerEvidence && roleDetail && destination &&
      /^\d{1,3}\/\d{1,3}$/.test(String(draft.postCode || '')) &&
      /^[A-Z0-9./-]{3,80}$/i.test(String(draft.referenceNumber || ''));
    if (!valid) {
      await kv.put(entry.name, JSON.stringify({
        ...draft, validationStatus: 'SOURCE_EVIDENCE_OR_DESTINATION_INCOMPLETE'
      }), { expirationTtl: 180 * 24 * 60 * 60 });
      summary.skipped++;
      continue;
    }

    try {
      const salary = salaryCents(draft.salary);
      const description = [
        'Requirements:', draft.requirements,
        'Duties:', draft.duties,
        'Application instructions from the original advert:', draft.applicationInstructions,
        draft.enquiries ? 'Enquiries: ' + draft.enquiries : '',
        'Public-service post reference: ' + draft.referenceNumber,
        'Closing date: ' + draft.closingDate
      ].filter(Boolean).join('\n\n').slice(0, 12000);
      const rawJson = JSON.stringify({
        source: 'OFFICIAL_DPSA',
        provider: 'OFFICIAL_DPSA',
        documentId: draft.documentId,
        circular: draft.circular,
        postCode: draft.postCode,
        referenceNumber: draft.referenceNumber,
        closingDate: draft.closingDate,
        applicationInstructions: draft.applicationInstructions,
        applicationEmail: draft.applicationEmail,
        enquiries: draft.enquiries,
        requirements: draft.requirements,
        duties: draft.duties,
        salary: draft.salary,
        sourceUrl: draft.sourceUrl,
        sourceEvidence: draft.sourceEvidence,
        annexureHeaderEvidence: draft.annexureHeaderEvidence,
        z83Required: true,
        validation: 'DETERMINISTIC_REQUIRED_FIELD_AND_SOURCE_EVIDENCE_CHECKS'
      });
      const sql = [
        'INSERT OR IGNORE INTO employment_vacancies (',
        'vacancy_id, employer_id, title, company_name, location, description,',
        'salary_min_cents, salary_max_cents, application_url, application_method,',
        'source_name, source_reference, source_verified, posted_at, expires_at,',
        'status, raw_json, created_at, updated_at',
        ") VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, 'EXTERNAL_LINK',",
        "'Official DPSA public-service vacancy circular', ?, 1, ?, ?, 'ACTIVE', ?, ?, ?)"
      ].join(' ');
      const result = await db.prepare(sql).bind(
        draft.vacancyId, draft.title, draft.employer, draft.location, description,
        salary.min, salary.max, draft.sourceUrl, draft.referenceNumber,
        postingTimestamp(draft.postingDate), draft.closingAt, rawJson, now, now
      ).run();
      const changes = Number(result?.meta?.changes || 0);
      await kv.put(entry.name, JSON.stringify({
        ...draft,
        status: changes === 1 ? 'PROMOTED' : 'ALREADY_PRESENT',
        sourceVerified: changes === 1,
        promotedAt: changes === 1 ? now : null,
        validationStatus: 'REQUIRED_FIELDS_AND_ORIGINAL_SOURCE_CONFIRMED'
      }), { expirationTtl: 180 * 24 * 60 * 60 });
      if (changes === 1) summary.promoted++;
      else summary.skipped++;
    } catch (error) {
      summary.errors.push({ vacancyId: draft.vacancyId, error: String(error?.message || error).slice(0, 180) });
    }
  }
  return summary;
}
