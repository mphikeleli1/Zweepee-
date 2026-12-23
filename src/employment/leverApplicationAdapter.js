/**
 * Employer-authorised Lever ATS application adapter.
 *
 * Requires an employer-issued Lever API key. It submits only to vacancies
 * explicitly tagged with Lever posting metadata and only after the existing
 * per-application approval/mandate checks have queued the application.
 */
import { decryptLeverCredential } from './leverCredentials.js';
import { buildRequiredDocumentChecklist } from './professionalCareer.js';

const clean = (value) => typeof value === 'string' ? value.trim() : '';
const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);

function leverJobUrl(raw) {
  const value = clean(raw?.lever?.jobUrl);
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['jobs.lever.co', 'jobs.eu.lever.co'].includes(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function fieldValue(profile, field, kind) {
  const maps = kind === 'personal'
    ? [profile.leverPersonalInformation, profile.applicationPersonalInformation]
    : kind === 'url'
      ? [profile.leverUrls, profile.applicationUrls]
      : [profile.leverAnswers, profile.applicationAnswers];
  const exactLabel = clean(field.text || field.label || field.description);
  const fieldDescriptor = `${String(field.name || '').replace(/[_-]/g, ' ')} ${exactLabel}`;
  if (kind === 'custom' && /\bcover letter\b/i.test(fieldDescriptor) && clean(profile.applicationCoverLetter)) {
    return profile.applicationCoverLetter;
  }
  for (const map of maps) {
    if (!isObject(map)) continue;
    // Screening answers are reusable only when the employer's question wording
    // is identical. ATS IDs/names can be recycled while the question changes.
    if (kind === 'custom') {
      if (exactLabel && Object.prototype.hasOwnProperty.call(map, exactLabel)) return map[exactLabel];
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(map, field.name)) return map[field.name];
    if (Object.prototype.hasOwnProperty.call(map, field.id)) return map[field.id];
    if (exactLabel && Object.prototype.hasOwnProperty.call(map, exactLabel)) return map[exactLabel];
  }
  if (kind === 'personal') {
    const aliases = {
      fullName: profile.fullName,
      email: profile.email,
      phone: profile.phone,
      currentCompany: profile.currentCompany,
      additionalInformation: profile.additionalInformation,
      resume: profile.leverResumeUri
    };
    return aliases[field.name];
  }
  return undefined;
}


function documentKind(value) {
  const label = clean(value).toLowerCase();
  if (/\b(cv|resume|curriculum vitae)\b/.test(label)) return 'CV';
  if (/\b(qualification|certificate|certified copy|degree|diploma|transcript|matric|results)\b/.test(label)) return 'QUALIFICATION';
  if (/\b(reference|recommendation)\b/.test(label)) return 'REFERENCE';
  if (/\b(portfolio|work sample)\b/.test(label)) return 'PORTFOLIO';
  if (/\b(cover letter)\b/.test(label)) return 'COVER_LETTER';
  return null;
}

function buildUploadDisclosure(vacancy, uploadedDocuments, uncertainDocuments = []) {
  if (!uploadedDocuments.length && !uncertainDocuments.length) return null;
  const documents = [
    ...uploadedDocuments.map(document => ({ ...document, transferStatus: 'CONFIRMED' })),
    ...uncertainDocuments.map(document => ({
      name: clean(document.fileName || document.name) || 'Candidate document',
      category: String(document.classification || 'OTHER').toUpperCase(),
      transferStatus: 'UNKNOWN'
    }))
  ];
  return {
    destination: 'https://api.lever.co',
    employer: clean(vacancy?.company_name) || null,
    vacancy: clean(vacancy?.title) || null,
    provider: 'LEVER',
    disclosureStage: uncertainDocuments.length ? 'DOCUMENT_UPLOAD_OUTCOME_UNKNOWN' : 'DOCUMENT_UPLOAD',
    fields: { personalInformation: [], screeningQuestions: [], profileLinks: [] },
    documents: [...new Map(documents.map(document => [
      document.category + ':' + document.name, document
    ])).values()]
  };
}
async function uploadStoredCandidateDocument(store, document, headers, fetchImpl, signal) {
  const key = clean(document?.objectKey || document?.key);
  if (!key || !store?.get) return { success: false, status: 'CANDIDATE_DOCUMENT_UNAVAILABLE' };
  let stored;
  try { stored = await store.get(key); } catch {
    return { success: false, status: 'CANDIDATE_DOCUMENT_UNAVAILABLE' };
  }
  if (typeof stored !== 'string' || stored.length > 14 * 1024 * 1024) {
    return { success: false, status: 'CANDIDATE_DOCUMENT_INVALID' };
  }
  let binary;
  try { binary = atob(stored); } catch {
    return { success: false, status: 'CANDIDATE_DOCUMENT_INVALID' };
  }
  if (!binary.length || binary.length > 10 * 1024 * 1024) {
    return { success: false, status: 'CANDIDATE_DOCUMENT_INVALID' };
  }
  const bytes = new Uint8Array(binary.length);
  for (let offset = 0; offset < binary.length; offset += 0x8000) {
    const end = Math.min(binary.length, offset + 0x8000);
    for (let i = offset; i < end; i++) bytes[i] = binary.charCodeAt(i);
  }
  if (String(document.classification || '').toUpperCase() === 'CV') {
    if (!/^[a-f0-9]{64}$/.test(document.sha256 || '')) {
      return { success: false, status: 'CANDIDATE_DOCUMENT_HASH_REQUIRED' };
    }
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const actualSha256 = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    if (actualSha256 !== document.sha256) {
      return { success: false, status: 'CANDIDATE_DOCUMENT_HASH_MISMATCH' };
    }
  }
  const fileName = clean(document.fileName) || 'candidate-document.pdf';
  const contentType = clean(document.contentType) || 'application/pdf';
  const uploadForm = new FormData();
  uploadForm.append('file', new Blob([bytes], { type: contentType }), fileName);
  let response;
  try {
    response = await fetchImpl('https://api.lever.co/v1/uploads', {
      method: 'POST', headers, body: uploadForm, redirect: 'error', signal
    });
  } catch {
    return { success: false, status: 'CANDIDATE_DOCUMENT_UPLOAD_UNCERTAIN', uncertain: true };
  }
  if (!response.ok) return { success: false, status: 'CANDIDATE_DOCUMENT_UPLOAD_FAILED', httpStatus: response.status };
  let result;
  try { result = await response.json(); } catch {
    return { success: false, status: 'CANDIDATE_DOCUMENT_UPLOAD_RECEIPT_INVALID', uncertain: true };
  }
  const uri = clean(result?.data?.uri);
  if (!uri || !uri.startsWith('https://api.lever.co/v1/uploads/')) {
    return { success: false, status: 'CANDIDATE_DOCUMENT_UPLOAD_RECEIPT_INVALID', uncertain: true };
  }
  return { success: true, uri };
}

export function buildApplicationPayload(form, candidate, uploadedResumeUri = null) {
  const profile = { ...(candidate.profile || {}), fullName: candidate.fullName, phone: candidate.phone };
  const missing = [];
  const missingFields = [];
  const rememberMissing = (field, kind) => {
    const label = clean(field.text || field.label || field.description || field.name || field.id) || 'Additional information';
    missing.push(label);
    missingFields.push({
      kind, fieldId: clean(field.id), fieldName: clean(field.name), label,
      type: clean(field.type) || 'text', required: true,
      options: Array.isArray(field.options)
        ? field.options.map((option) => clean(option.text || option.label || option.value || option)).filter(Boolean).slice(0, 20)
        : []
    });
  };
  const personalInformation = (form.personalInformation || []).map((field) => {
    const value = fieldValue(profile, field, 'personal');
    if (field.required && (value === undefined || value === null || String(value).trim() === '')) rememberMissing(field, 'personal');
    return { name: field.name, value: value ?? null };
  });

  const customQuestions = (form.customQuestions || []).map((set) => ({
    id: set.id,
    fields: (set.fields || []).map((field) => {
      const isFile = String(field.type || '').toLowerCase() === 'file-upload';
      const suppliedFile = isFile
        ? (profile.leverFiles?.[field.id] || profile.leverFiles?.[field.text] ||
          (/\b(resume|cv)\b/i.test(String(field.text || field.description || '')) ? uploadedResumeUri : null))
        : null;
      const value = isFile ? suppliedFile : fieldValue(profile, field, 'custom');
      if (field.required && (value === undefined || value === null || value === '')) rememberMissing(field, 'custom');
      return { value: value ?? null };
    })
  }));

  const urls = (form.urls || []).map((field) => {
    const value = fieldValue(profile, field, 'url');
    if (field.required && (value === undefined || value === null || value === '')) rememberMissing(field, 'url');
    return { name: field.name, value: value ?? null };
  });

  if (!clean(candidate.fullName)) missing.push('Full name');
  if (!clean(profile.email)) missing.push('Email address');
  if (missing.length) return { missing: [...new Set(missing)], missingFields };

  return {
    personalInformation,
    customQuestions,
    urls,
    consent: { marketing: false },
    source: 'mrAI'
  };
}

export class LeverApplicationAdapter {
  constructor(env = {}, fetchImpl = globalThis.fetch) {
    this.env = env;
    this.legacyApiKey = clean(env.LEVER_API_KEY);
    this.employerApiKeys = (() => {
      try {
        const parsed = JSON.parse(env.LEVER_EMPLOYER_API_KEYS || '{}');
        return isObject(parsed) ? parsed : {};
      } catch { return {}; }
    })();
    this.resumesStore = env.RESUMES_KV || env.USERS_KV || null;
    this.fetch = fetchImpl;
  }

  async apiKeyForVacancy(vacancy, raw) {
    const employerId = clean(vacancy?.employer_id || raw?.lever?.employerId);
    if (employerId) {
      const encrypted = await this.resumesStore?.get?.('employment/lever-credentials/' + employerId);
      if (encrypted) {
        try { return await decryptLeverCredential(encrypted, clean(this.env.LEVER_CREDENTIAL_ENCRYPTION_KEY)); }
        catch { return ''; }
      }
      return clean(this.employerApiKeys[employerId]);
    }
    return this.legacyApiKey;
  }

  async submitApplication({ vacancy, candidate } = {}) {
    const raw = (() => {
      try { return JSON.parse(vacancy?.raw_json || '{}'); } catch { return {}; }
    })();
    const postingId = clean(raw?.lever?.postingId);
    const jobUrl = leverJobUrl(raw);
    const apiKey = await this.apiKeyForVacancy(vacancy, raw);
    if (!apiKey || !postingId || !jobUrl || raw?.lever?.provider !== 'LEVER') {
      const externalUrl = (() => {
        try {
          const url = new URL(clean(vacancy?.application_url));
          return url.protocol === 'https:' ? url.toString() : null;
        } catch { return null; }
      })();
      return {
        success: false,
        status: externalUrl ? 'EXTERNAL_APPLICATION_REQUIRED' : 'LEVER_NOT_CONFIGURED_FOR_VACANCY',
        externalUrl
      };
    }
    if (!clean(candidate?.fullName) || !clean(candidate?.profile?.email)) {
      return { success: false, status: 'CANDIDATE_CONTACT_INCOMPLETE' };
    }

    const applicationCvMap = isObject(candidate?.profile?.applicationCvDocuments)
      ? candidate.profile.applicationCvDocuments : {};
    const applicationCv = applicationCvMap[clean(vacancy?.application_ref)];
    if (!applicationCv || applicationCv.approved !== true || !clean(applicationCv.objectKey) ||
        !/^[a-f0-9]{64}$/.test(applicationCv.sha256 || '')) {
      return {
        success: false,
        status: 'LEVER_APPROVED_APPLICATION_CV_MISSING',
        missing: ['The tailored CV for this exact application must be explicitly approved']
      };
    }

    // Enforce vacancy-level document requirements even when the ATS form does
    // not expose corresponding file-upload fields. Unknown requirements fail closed.
    const requiredDocuments = Array.isArray(vacancy?.requiredDocuments)
      ? vacancy.requiredDocuments
      : (Array.isArray(raw?.requiredDocuments) ? raw.requiredDocuments : []);
    const checklistProfile = {
      ...(candidate?.profile || {}),
      documents: [
        { ...applicationCv, classification: 'CV' },
        ...(Array.isArray(candidate?.profile?.documents) ? candidate.profile.documents : [])
      ]
    };
    const documentChecklist = buildRequiredDocumentChecklist(checklistProfile, requiredDocuments);
    const missingDocuments = documentChecklist
      .filter((item) => item.status === 'MISSING_CANDIDATE_DOCUMENT')
      .map((item) => item.requirement);
    if (missingDocuments.length) {
      return {
        success: false,
        status: 'LEVER_REQUIRED_CANDIDATE_DOCUMENTS_MISSING',
        missing: missingDocuments,
        documentChecklist
      };
    }

    const headers = {
      Authorization: 'Basic ' + btoa(apiKey + ':'),
      Accept: 'application/json'
    };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let formResponse;
    try {
      formResponse = await this.fetch(
        'https://api.lever.co/v1/postings/' + encodeURIComponent(postingId) + '/apply',
        { method: 'GET', headers, redirect: 'error', signal: controller.signal }
      );
    } catch {
      clearTimeout(timeout);
      return { success: false, status: 'LEVER_FORM_LOOKUP_UNCERTAIN', uncertain: true };
    }
    if (!formResponse.ok) {
      clearTimeout(timeout);
      return { success: false, status: 'LEVER_FORM_LOOKUP_FAILED', httpStatus: formResponse.status };
    }

    let form;
    try { form = await formResponse.json(); } catch {
      clearTimeout(timeout);
      return { success: false, status: 'LEVER_FORM_INVALID' };
    }
    const requiredEeo = Object.entries(form?.data?.eeoQuestions || {})
      .filter(([, question]) => question?.required === true)
      .map(([key, question]) => clean(question.text || question.prompt || key));
    if (requiredEeo.length) {
      clearTimeout(timeout);
      return {
        success: false,
        status: 'LEVER_EEO_FIELDS_REQUIRE_EMPLOYER_PORTAL',
        missing: requiredEeo
      };
    }

    const formFields = (form?.data?.customQuestions || []).flatMap((set) => set.fields || []);
    const fileFields = formFields.filter((field) => String(field.type || '').toLowerCase() === 'file-upload');
    const candidateDocuments = [
      ...(applicationCv?.approved === true && clean(applicationCv.objectKey)
        ? [{ ...applicationCv, classification: 'CV' }] : []),
      ...(Array.isArray(candidate?.profile?.pendingDocuments) ? candidate.profile.pendingDocuments : []),
      ...(Array.isArray(candidate?.profile?.documents) ? candidate.profile.documents : [])
    ];
    if (candidate?.profile?.resumeObjectKey && !candidateDocuments.some((doc) =>
      clean(doc.objectKey || doc.key) === clean(candidate.profile.resumeObjectKey))) {
      candidateDocuments.push({
        objectKey: candidate.profile.resumeObjectKey,
        fileName: candidate.profile.resumeFileName || 'candidate-cv.pdf',
        contentType: candidate.profile.resumeContentType || 'application/pdf',
        classification: 'CV'
      });
    }
    const uploadedByKey = new Map();
    const uploadedDocuments = [];
    const leverFiles = { ...(candidate?.profile?.leverFiles || {}) };
    for (const field of fileFields) {
      const label = clean(field.text || field.description || field.label || field.name);
      const kind = documentKind(label);
      const exactDoc = candidateDocuments.find((doc) =>
        (clean(doc.leverFieldId) && clean(doc.leverFieldId) === clean(field.id)) ||
        (clean(doc.leverFieldLabel) && clean(doc.leverFieldLabel) === label)
      );
      // A CV field must receive this application's explicitly approved,
      // exact tailored CV. Never substitute an older uploaded CV or a draft.
      const matchingDoc = kind === 'CV'
        ? (applicationCv?.approved === true ? applicationCv : null)
        : (exactDoc || (kind
          ? candidateDocuments.find((doc) => String(doc.classification || '').toUpperCase() === kind)
          : null));
      if (!matchingDoc) continue;
      const key = clean(matchingDoc.objectKey || matchingDoc.key);
      if (!key) continue;
      let uploaded = uploadedByKey.get(key);
      if (!uploaded) {
        uploaded = await uploadStoredCandidateDocument(this.resumesStore, matchingDoc, headers, this.fetch, controller.signal);
        if (!uploaded.success) {
          clearTimeout(timeout);
          return { success: false, status: uploaded.status, httpStatus: uploaded.httpStatus, uncertain: uploaded.uncertain, disclosure: buildUploadDisclosure(vacancy, uploadedDocuments, uploaded.uncertain ? [matchingDoc] : []) };
        }
        uploadedByKey.set(key, uploaded);
        uploadedDocuments.push({
          name: clean(matchingDoc.fileName || matchingDoc.name) || 'Candidate document',
          category: String(matchingDoc.classification || kind || 'OTHER').toUpperCase()
        });
      }
      if (field.id) leverFiles[field.id] = uploaded.uri;
      if (field.name) leverFiles[field.name] = uploaded.uri;
      if (label) leverFiles[label] = uploaded.uri;
    }
    const candidateForSubmission = {
      ...candidate,
      profile: { ...(candidate?.profile || {}), leverFiles }
    };
    const payload = buildApplicationPayload(form?.data || {}, candidateForSubmission || {});
    if (payload.missing) {
      clearTimeout(timeout);
      return { success: false, status: 'LEVER_REQUIRED_ANSWERS_MISSING', missing: payload.missing, missingFields: payload.missingFields, disclosure: buildUploadDisclosure(vacancy, uploadedDocuments) };
    }

    let response;
    try {
      response = await this.fetch(
        'https://api.lever.co/v1/postings/' + encodeURIComponent(postingId) + '/apply?send_confirmation_email=true',
        {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload), redirect: 'error', signal: controller.signal
        }
      );
    } catch {
      clearTimeout(timeout);
      // Lever does not document an idempotency key for this endpoint. Never
      // automatically retry a request whose acceptance may be unknown.
      return { success: false, status: 'LEVER_SUBMISSION_UNCERTAIN', uncertain: true, disclosure: buildUploadDisclosure(vacancy, uploadedDocuments) };
    } finally {
      clearTimeout(timeout);
    }
    if (response.status !== 201) {
      return { success: false, status: 'LEVER_SUBMISSION_REJECTED', httpStatus: response.status, disclosure: buildUploadDisclosure(vacancy, uploadedDocuments) };
    }
    let result;
    try { result = await response.json(); } catch {
      return { success: false, status: 'LEVER_RECEIPT_INVALID', uncertain: true, disclosure: buildUploadDisclosure(vacancy, uploadedDocuments) };
    }
    const reference = clean(result?.data?.applicationId);
    if (!reference) return { success: false, status: 'LEVER_RECEIPT_MISSING_REFERENCE', uncertain: true, disclosure: buildUploadDisclosure(vacancy, uploadedDocuments) };
    const disclosure = {
      // The application payload is posted to Lever's API, not to the public job-board URL.
      destination: 'https://api.lever.co',
      employer: clean(vacancy?.company_name) || null,
      vacancy: clean(vacancy?.title) || null,
      provider: 'LEVER',
      fields: {
        personalInformation: (payload.personalInformation || [])
          .filter(field => field.value !== null && field.value !== undefined && String(field.value).trim() !== '')
          .map(field => clean(field.name)).filter(Boolean),
        screeningQuestions: (form?.data?.customQuestions || []).flatMap((set, setIndex) =>
          (set.fields || []).filter((field, fieldIndex) => {
            const value = payload.customQuestions?.[setIndex]?.fields?.[fieldIndex]?.value;
            return value !== null && value !== undefined && value !== '';
          }).map(field => clean(field.text || field.label || field.name))).filter(Boolean),
        profileLinks: (payload.urls || [])
          .filter(field => field.value !== null && field.value !== undefined && String(field.value).trim() !== '')
          .map(field => clean(field.name)).filter(Boolean)
      },
      documents: [...new Map(uploadedDocuments.map(document => [
        document.category + ':' + document.name, document
      ])).values()]
    };
    return {
      success: true,
      submitted: true,
      channel: 'LEVER_API',
      reference,
      sourceUrl: jobUrl,
      disclosure,
      confirmedAt: new Date().toISOString()
    };
  }
}
