/**
 * Employer-authorised Lever ATS application adapter.
 *
 * Requires an employer-issued Lever API key. It submits only to vacancies
 * explicitly tagged with Lever posting metadata and only after the existing
 * per-application approval/mandate checks have queued the application.
 */
import { decryptLeverCredential } from './leverCredentials.js';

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
  for (const map of maps) {
    if (isObject(map) && Object.prototype.hasOwnProperty.call(map, field.name)) return map[field.name];
    if (isObject(map) && Object.prototype.hasOwnProperty.call(map, field.id)) return map[field.id];
    // Safe fallback: use an answer captured against the exact employer question text.
    // No fuzzy or semantic matching is permitted.
    const exactLabel = clean(field.text || field.label || field.description);
    if (isObject(map) && exactLabel && Object.prototype.hasOwnProperty.call(map, exactLabel)) return map[exactLabel];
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

    let uploadedResumeUri = null;
    const formFields = (form?.data?.customQuestions || []).flatMap((set) => set.fields || []);
    const hasResumeField = formFields.some((field) =>
      String(field.type || '').toLowerCase() === 'file-upload' &&
      /\b(resume|cv)\b/i.test(String(field.text || field.description || ''))
    );
    const resumeKey = clean(candidate?.profile?.resumeObjectKey);
    if (hasResumeField && resumeKey) {
      if (!this.resumesStore?.get) {
        clearTimeout(timeout);
        return { success: false, status: 'RESUME_STORAGE_NOT_CONFIGURED' };
      }
      let stored;
      try { stored = await this.resumesStore.get(resumeKey); } catch {
        clearTimeout(timeout);
        return { success: false, status: 'RESUME_FILE_UNAVAILABLE' };
      }
      if (!stored) {
        clearTimeout(timeout);
        return { success: false, status: 'RESUME_FILE_UNAVAILABLE' };
      }
      try {
        if (typeof stored !== 'string' || stored.length > 14 * 1024 * 1024) {
          clearTimeout(timeout);
          return { success: false, status: 'RESUME_FILE_INVALID' };
        }
        let binary;
        try { binary = atob(stored); } catch {
          clearTimeout(timeout);
          return { success: false, status: 'RESUME_FILE_INVALID' };
        }
        if (!binary.length || binary.length > 10 * 1024 * 1024) {
          clearTimeout(timeout);
          return { success: false, status: 'RESUME_FILE_INVALID' };
        }
        const bytes = new Uint8Array(binary.length);
        for (let offset = 0; offset < binary.length; offset += 0x8000) {
          const end = Math.min(binary.length, offset + 0x8000);
          for (let i = offset; i < end; i++) bytes[i] = binary.charCodeAt(i);
        }
        const fileName = clean(candidate.profile.resumeFileName) || 'candidate-cv.pdf';
        const contentType = clean(candidate.profile.resumeContentType) || 'application/pdf';
        const uploadForm = new FormData();
        uploadForm.append('file', new Blob([bytes], { type: contentType }), fileName);
        const uploadResponse = await this.fetch('https://api.lever.co/v1/uploads', {
          method: 'POST', headers, body: uploadForm, redirect: 'error', signal: controller.signal
        });
        if (!uploadResponse.ok) {
          clearTimeout(timeout);
          return { success: false, status: 'LEVER_RESUME_UPLOAD_FAILED', httpStatus: uploadResponse.status };
        }
        const uploadResult = await uploadResponse.json();
        uploadedResumeUri = clean(uploadResult?.data?.uri);
        if (!uploadedResumeUri || !uploadedResumeUri.startsWith('https://api.lever.co/v1/uploads/')) {
          clearTimeout(timeout);
          return { success: false, status: 'LEVER_RESUME_UPLOAD_RECEIPT_INVALID' };
        }
      } catch {
        clearTimeout(timeout);
        return { success: false, status: 'LEVER_RESUME_UPLOAD_UNCERTAIN', uncertain: true };
      }
    }

    const payload = buildApplicationPayload(form?.data || {}, candidate || {}, uploadedResumeUri);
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
