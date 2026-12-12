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
  const expectedHash = clean(document.approvedSha256);
  if (!/^[a-f0-9]{64}$/i.test(expectedHash)) {
    return { success: false, status: 'CANDIDATE_DOCUMENT_APPROVAL_HASH_MISSING' };
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actualHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  if (actualHash !== expectedHash.toLowerCase()) {
    return { success: false, status: 'CANDIDATE_DOCUMENT_CHANGED_AFTER_APPROVAL' };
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
    return { success: false, status: 'CANDIDATE_DOCUMENT_UPLOAD_RECEIPT_INVALID' };
  }
  const uri = clean(result?.data?.uri);
  if (!uri || !uri.startsWith('https://api.lever.co/v1/uploads/')) {
    return { success: false, status: 'CANDIDATE_DOCUMENT_UPLOAD_RECEIPT_INVALID' };
  }
  return { success: true, uri };
}

function stableJson(value) {
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ':' + stableJson(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function buildLeverApprovalPreview(form, candidate, profile) {
  const rows = [];
  const add = (section, field, kind) => {
    const label = clean(field?.text || field?.label || field?.description || field?.name || field?.id) || 'Employer question';
    const isFile = String(field?.type || '').toLowerCase() === 'file-upload';
    let value = isFile ? null : fieldValue(profile, field, kind);
    if (isFile) {
      const documents = [
        ...(Array.isArray(profile.pendingDocuments) ? profile.pendingDocuments : []),
        ...(Array.isArray(profile.documents) ? profile.documents : [])
      ];
      if (profile.resumeObjectKey && !documents.some((doc) =>
        clean(doc.objectKey || doc.key) === clean(profile.resumeObjectKey))) {
        documents.push({ objectKey: profile.resumeObjectKey, fileName: profile.resumeFileName || 'CV' });
      }
      const kindNeeded = documentKind(label);
      const document = documents.find((doc) =>
        (clean(doc.leverFieldId) && clean(doc.leverFieldId) === clean(field.id)) ||
        (clean(doc.leverFieldLabel) && clean(doc.leverFieldLabel) === label) ||
        (kindNeeded && String(doc.classification || '').toUpperCase() === kindNeeded));
      value = document?.fileName || document?.name || (profile.leverFiles?.[field.id] ? 'Previously uploaded file' : null);
    }
    rows.push({
      section, label, value: value == null || String(value).trim() === '' ? 'NOT PROVIDED' : String(value).slice(0, 500),
      required: field?.required === true, type: clean(field?.type) || (isFile ? 'file-upload' : 'text')
    });
  };
  for (const field of form.personalInformation || []) add('Personal information', field, 'personal');
  for (const set of form.customQuestions || []) {
    for (const field of set.fields || []) add('Employer questions', field, 'custom');
  }
  for (const field of form.urls || []) add('Links', field, 'url');
  return rows;
}

function buildApplicationPayload(form, candidate, uploadedResumeUri = null) {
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

  async prepareApprovalSnapshot({ candidate, vacancy } = {}) {
    if (!candidate || !isObject(candidate.profile)) {
      return { success: false, status: 'CANDIDATE_PROFILE_UNAVAILABLE' };
    }
    const profile = { ...candidate.profile };
    const documents = [
      ...(Array.isArray(profile.pendingDocuments) ? profile.pendingDocuments : []),
      ...(Array.isArray(profile.documents) ? profile.documents : [])
    ];
    if (profile.resumeObjectKey && !documents.some((doc) =>
      clean(doc.objectKey || doc.key) === clean(profile.resumeObjectKey))) {
      documents.push({ objectKey: profile.resumeObjectKey });
    }
    let rawVacancy = null;
    if (vacancy) {
      try { rawVacancy = JSON.parse(vacancy.raw_json || '{}'); } catch { rawVacancy = {}; }
      if (rawVacancy?.lever?.provider !== 'LEVER' || !clean(rawVacancy?.lever?.postingId) || !leverJobUrl(rawVacancy)) {
        return { success: false, status: 'LEVER_NOT_CONFIGURED_FOR_VACANCY' };
      }
      const requiredDocuments = Array.isArray(vacancy?.requiredDocuments)
        ? vacancy.requiredDocuments
        : (Array.isArray(rawVacancy?.requiredDocuments) ? rawVacancy.requiredDocuments : []);
      const documentChecklist = buildRequiredDocumentChecklist(profile, requiredDocuments);
      const missingDocuments = documentChecklist
        .filter((item) => item.status === 'MISSING_CANDIDATE_DOCUMENT')
        .map((item) => item.requirement);
      if (missingDocuments.length) {
        return { success: false, status: 'LEVER_REQUIRED_CANDIDATE_DOCUMENTS_MISSING',
          missing: missingDocuments, documentChecklist };
      }
    }
    const approvedDocumentHashes = {};
    const keys = [...new Set(documents.map((doc) => clean(doc?.objectKey || doc?.key)).filter(Boolean))];
    for (const key of keys) {
      if (!this.resumesStore?.get) {
        return { success: false, status: 'CANDIDATE_DOCUMENT_STORE_UNAVAILABLE' };
      }
      let stored;
      try { stored = await this.resumesStore.get(key); } catch {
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
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      approvedDocumentHashes[key] = [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    profile.approvedDocumentHashes = approvedDocumentHashes;
    if (vacancy) {
      const raw = rawVacancy;
      const apiKey = await this.apiKeyForVacancy(vacancy, raw);
      if (!apiKey) return { success: false, status: 'LEVER_NOT_CONFIGURED_FOR_VACANCY' };
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      let response;
      try {
        response = await this.fetch(
          'https://api.lever.co/v1/postings/' + encodeURIComponent(clean(raw.lever.postingId)) + '/apply',
          { method: 'GET', headers: { Authorization: 'Basic ' + btoa(apiKey + ':'), Accept: 'application/json' },
            redirect: 'error', signal: controller.signal }
        );
      } catch {
        clearTimeout(timeout);
        return { success: false, status: 'LEVER_APPROVAL_FORM_LOOKUP_UNCERTAIN' };
      }
      if (!response.ok) {
        clearTimeout(timeout);
        return { success: false, status: 'LEVER_APPROVAL_FORM_LOOKUP_FAILED' };
      }
      let formResponse;
      try { formResponse = await response.json(); } catch {
        clearTimeout(timeout);
        return { success: false, status: 'LEVER_APPROVAL_FORM_INVALID' };
      } finally {
        clearTimeout(timeout);
      }
      const formData = formResponse?.data;
      if (!isObject(formData)) {
        return { success: false, status: 'LEVER_APPROVAL_FORM_INVALID' };
      }
      formData.personalInformation = Array.isArray(formData.personalInformation) ? formData.personalInformation : [];
      formData.customQuestions = Array.isArray(formData.customQuestions) ? formData.customQuestions : [];
      formData.urls = Array.isArray(formData.urls) ? formData.urls : [];
      const requiredEeo = Object.entries(formData.eeoQuestions || {})
        .filter(([, question]) => question?.required === true)
        .map(([key, question]) => clean(question.text || question.prompt || key));
      if (requiredEeo.length) {
        return { success: false, status: 'LEVER_EEO_FIELDS_REQUIRE_EMPLOYER_PORTAL', missing: requiredEeo };
      }
      const formJson = stableJson(formData);
      if (formJson.length > 256 * 1024) {
        return { success: false, status: 'LEVER_APPROVAL_FORM_TOO_LARGE' };
      }
      const leverPreview = buildLeverApprovalPreview(formData, candidate, profile);
      if (leverPreview.length > 20 ||
          leverPreview.some((item) => String(item.value || '').length > 250)) {
        return { success: false, status: 'LEVER_APPROVAL_PREVIEW_TOO_LARGE' };
      }
      profile.approvedLeverForm = formData;
      profile.approvedLeverFormHash = await sha256Hex(formJson);
      profile.approvedLeverPreview = leverPreview;
    }
    return {
      success: true,
      candidate: { ...candidate, profile }
    };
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
      return { success: false, status: 'LEVER_NOT_CONFIGURED_FOR_VACANCY' };
    }
    if (!clean(candidate?.fullName) || !clean(candidate?.profile?.email)) {
      return { success: false, status: 'CANDIDATE_CONTACT_INCOMPLETE' };
    }
    const approvedFormData = candidate?.profile?.approvedLeverForm;
    const approvedFormHash = clean(candidate?.profile?.approvedLeverFormHash);
    if (!isObject(approvedFormData) ||
        !/^[a-f0-9]{64}$/i.test(approvedFormHash) ||
        await sha256Hex(stableJson(approvedFormData)) !== approvedFormHash.toLowerCase()) {
      return { success: false, status: 'LEVER_APPROVAL_FORM_NOT_FROZEN' };
    }

    // Enforce vacancy-level document requirements even when the ATS form does
    // not expose corresponding file-upload fields. Unknown requirements fail closed.
    const requiredDocuments = Array.isArray(vacancy?.requiredDocuments)
      ? vacancy.requiredDocuments
      : (Array.isArray(raw?.requiredDocuments) ? raw.requiredDocuments : []);
    const documentChecklist = buildRequiredDocumentChecklist(candidate?.profile || {}, requiredDocuments);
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

    let currentForm;
    try { currentForm = await formResponse.json(); } catch {
      clearTimeout(timeout);
      return { success: false, status: 'LEVER_FORM_INVALID' };
    }
    if (!isObject(currentForm?.data)) {
      clearTimeout(timeout);
      return { success: false, status: 'LEVER_FORM_INVALID' };
    }
    const currentFormData = currentForm.data;
    currentFormData.personalInformation = Array.isArray(currentFormData.personalInformation) ? currentFormData.personalInformation : [];
    currentFormData.customQuestions = Array.isArray(currentFormData.customQuestions) ? currentFormData.customQuestions : [];
    currentFormData.urls = Array.isArray(currentFormData.urls) ? currentFormData.urls : [];
    if (await sha256Hex(stableJson(currentFormData)) !== approvedFormHash.toLowerCase()) {
      clearTimeout(timeout);
      return { success: false, status: 'LEVER_FORM_CHANGED_AFTER_APPROVAL' };
    }
    // Build the submission from the exact form schema and answers approved by
    // the candidate, never from a fresh unreviewed ATS form response.
    const form = { data: approvedFormData };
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
    const approvedDocumentHashes = isObject(candidate?.profile?.approvedDocumentHashes)
      ? candidate.profile.approvedDocumentHashes : {};
    const candidateDocuments = [
      ...(Array.isArray(candidate?.profile?.pendingDocuments) ? candidate.profile.pendingDocuments : []),
      ...(Array.isArray(candidate?.profile?.documents) ? candidate.profile.documents : [])
    ].map((document) => ({
      ...document,
      approvedSha256: clean(approvedDocumentHashes[clean(document?.objectKey || document?.key)])
    }));
    if (candidate?.profile?.resumeObjectKey && !candidateDocuments.some((doc) =>
      clean(doc.objectKey || doc.key) === clean(candidate.profile.resumeObjectKey))) {
      candidateDocuments.push({
        objectKey: candidate.profile.resumeObjectKey,
        fileName: candidate.profile.resumeFileName || 'candidate-cv.pdf',
        contentType: candidate.profile.resumeContentType || 'application/pdf',
        classification: 'CV',
        approvedSha256: clean(approvedDocumentHashes[clean(candidate.profile.resumeObjectKey)])
      });
    }
    const uploadedByKey = new Map();
    const leverFiles = { ...(candidate?.profile?.leverFiles || {}) };
    for (const field of fileFields) {
      const label = clean(field.text || field.description || field.label || field.name);
      const kind = documentKind(label);
      const exactDoc = candidateDocuments.find((doc) =>
        (clean(doc.leverFieldId) && clean(doc.leverFieldId) === clean(field.id)) ||
        (clean(doc.leverFieldLabel) && clean(doc.leverFieldLabel) === label)
      );
      const matchingDoc = exactDoc || (kind
        ? candidateDocuments.find((doc) => String(doc.classification || '').toUpperCase() === kind)
        : null);
      if (!matchingDoc) continue;
      const key = clean(matchingDoc.objectKey || matchingDoc.key);
      if (!key) continue;
      let uploaded = uploadedByKey.get(key);
      if (!uploaded) {
        uploaded = await uploadStoredCandidateDocument(this.resumesStore, matchingDoc, headers, this.fetch, controller.signal);
        if (!uploaded.success) {
          clearTimeout(timeout);
          return { success: false, status: uploaded.status, httpStatus: uploaded.httpStatus, uncertain: uploaded.uncertain };
        }
        uploadedByKey.set(key, uploaded);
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
      return { success: false, status: 'LEVER_REQUIRED_ANSWERS_MISSING', missing: payload.missing, missingFields: payload.missingFields };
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
      return { success: false, status: 'LEVER_SUBMISSION_UNCERTAIN', uncertain: true };
    } finally {
      clearTimeout(timeout);
    }
    if (response.status !== 201) {
      return { success: false, status: 'LEVER_SUBMISSION_REJECTED', httpStatus: response.status };
    }
    let result;
    try { result = await response.json(); } catch {
      return { success: false, status: 'LEVER_RECEIPT_INVALID', uncertain: true };
    }
    const reference = clean(result?.data?.applicationId);
    if (!reference) return { success: false, status: 'LEVER_RECEIPT_MISSING_REFERENCE', uncertain: true };
    return {
      success: true,
      submitted: true,
      channel: 'LEVER_API',
      reference,
      sourceUrl: jobUrl,
      confirmedAt: new Date().toISOString()
    };
  }
}
