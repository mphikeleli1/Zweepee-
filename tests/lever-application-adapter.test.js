import test from 'node:test';
import assert from 'node:assert/strict';
import { LeverApplicationAdapter } from '../src/employment/leverApplicationAdapter.js';

const vacancy = {
  raw_json: JSON.stringify({
    lever: {
      provider: 'LEVER',
      postingId: 'posting-123',
      jobUrl: 'https://jobs.lever.co/acme/posting-123'
    }
  })
};
const candidate = {
  fullName: 'A Person',
  phone: '+27123456789',
  profile: {
    email: 'person@example.com',
    leverAnswers: { 'work-history': 'Retail assistant for two years', 'Work history': 'Retail assistant for two years' }
  }
};

async function submitApproved(adapter, { vacancy, candidate }) {
  const prepared = await adapter.prepareApprovalSnapshot({ candidate, vacancy });
  if (!prepared.success) return prepared;
  return adapter.submitApplication({ vacancy, candidate: prepared.candidate });
}

test('Lever adapter blocks vacancy-required documents even when the ATS form has no file fields', async () => {
  let calls = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async () => {
    calls++;
    return new Response(JSON.stringify({ data: { personalInformation: [], customQuestions: [], urls: [] } }), { status: 200 });
  });
  const result = await submitApproved(adapter, {
    vacancy: { ...vacancy, requiredDocuments: ['CV', 'Certified qualification'] },
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        resumeObjectKey: 'private/cv.pdf',
        resumeFileName: 'cv.pdf'
      }
    }
  });
  assert.equal(result.status, 'LEVER_REQUIRED_CANDIDATE_DOCUMENTS_MISSING');
  assert.deepEqual(result.missing, ['Certified qualification']);
  assert.equal(result.documentChecklist[0].status, 'AVAILABLE_CANDIDATE_DOCUMENT');
  assert.equal(result.documentChecklist[1].status, 'MISSING_CANDIDATE_DOCUMENT');
  assert.equal(calls, 0);
});

test('Lever adapter submits only with configured employer credentials and provider receipt', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'GET') {
      return new Response(JSON.stringify({
        data: {
          personalInformation: [
            { name: 'fullName', required: true },
            { name: 'email', required: true },
            { name: 'phone', required: false }
          ],
          customQuestions: [{
            id: 'question-set',
            fields: [{ id: 'work-history', text: 'Work history', required: true }]
          }],
          urls: []
        }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ data: { applicationId: 'lever-app-456' } }), {
      status: 201, headers: { 'Content-Type': 'application/json' }
    });
  };
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, fetchImpl);
  const result = await submitApproved(adapter, { vacancy, candidate });

  assert.equal(result.success, true);
  assert.equal(result.submitted, true);
  assert.equal(result.reference, 'lever-app-456');
  assert.equal(result.channel, 'LEVER_API');
  assert.equal(calls.length, 3);
  assert.equal(calls[2].options.method, 'POST');
  assert.equal(calls[2].options.headers.Authorization, 'Basic ' + btoa('employer-secret:'));
  const payload = JSON.parse(calls[2].options.body);
  assert.equal(payload.personalInformation.find((x) => x.name === 'email').value, 'person@example.com');
  assert.equal(payload.customQuestions[0].fields[0].value, 'Retail assistant for two years');
  assert.equal(payload.consent.marketing, false);
});

test('Lever approval snapshot freezes every employer form field and candidate answer', async () => {
  const form = {
    personalInformation: [{ name: 'fullName', text: 'Full name', required: true }, { name: 'email', text: 'Email', required: true }],
    customQuestions: [{ id: 'screening', fields: [{ id: 'history', text: 'Describe your work history', required: true }] }],
    urls: [{ name: 'portfolio', text: 'Portfolio URL', required: false }]
  };
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async () =>
    new Response(JSON.stringify({ data: form }), { status: 200 }));
  const prepared = await adapter.prepareApprovalSnapshot({ vacancy, candidate });
  assert.equal(prepared.success, true);
  assert.equal(prepared.candidate.profile.approvedLeverPreview.length, 4);
  assert.equal(prepared.candidate.profile.approvedLeverPreview[2].label, 'Describe your work history');
  assert.equal(prepared.candidate.profile.approvedLeverPreview[2].value, 'Retail assistant for two years');
  assert.match(prepared.candidate.profile.approvedLeverFormHash, /^[a-f0-9]{64}$/);
});

test('Lever adapter refuses submission when employer form changes after candidate approval', async () => {
  let formCalls = 0;
  let posts = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'POST') { posts++; return new Response('{}', { status: 201 }); }
    formCalls++;
    const form = formCalls === 1
      ? { personalInformation: [], customQuestions: [{ id: 'one', fields: [{ id: 'q1', text: 'Work history', required: false }] }], urls: [] }
      : { personalInformation: [], customQuestions: [{ id: 'one', fields: [{ id: 'q1', text: 'Work eligibility', required: false }] }], urls: [] };
    return new Response(JSON.stringify({ data: form }), { status: 200 });
  });
  const prepared = await adapter.prepareApprovalSnapshot({ vacancy, candidate });
  assert.equal(prepared.success, true);
  const result = await adapter.submitApplication({ vacancy, candidate: prepared.candidate });
  assert.equal(result.status, 'LEVER_FORM_CHANGED_AFTER_APPROVAL');
  assert.equal(posts, 0);
  assert.equal(formCalls, 2);
});

test('Lever adapter fails closed when the vacancy is not a verified Lever posting', async () => {
  let calls = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async () => {
    calls++;
    throw new Error('must not call');
  });
  const result = await submitApproved(adapter, {
    vacancy: { raw_json: '{}' },
    candidate
  });
  assert.equal(result.status, 'LEVER_NOT_CONFIGURED_FOR_VACANCY');
  assert.equal(calls, 0);
});

test('Lever adapter does not submit when required employer form answers are missing', async () => {
  let posts = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'POST') posts++;
    return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{
          id: 'question-set',
          fields: [{ id: 'missing-answer', text: 'Work authorisation', required: true }]
        }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const result = await submitApproved(adapter, { vacancy, candidate });
  assert.equal(result.status, 'LEVER_REQUIRED_ANSWERS_MISSING');
  assert.deepEqual(result.missing, ['Work authorisation']);
  assert.equal(posts, 0);
});

test('Lever adapter marks ambiguous network outcome uncertain to prevent automatic duplicate retry', async () => {
  let calls = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    calls++;
    if (options.method === 'GET') {
      return new Response(JSON.stringify({
        data: {
          personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
          customQuestions: [],
          urls: []
        }
      }), { status: 200 });
    }
    throw new Error('connection lost after request');
  });
  const result = await submitApproved(adapter, { vacancy, candidate });
  assert.equal(result.uncertain, true);
  assert.equal(result.status, 'LEVER_SUBMISSION_UNCERTAIN');
  assert.equal(calls, 3);
});


test('Lever adapter uploads the saved CV before mapping the employer file-upload field', async () => {
  const calls = [];
  const store = {
    get: async (key) => {
      assert.equal(key, 'job-resumes/private-owner/cv.pdf');
      return btoa('%PDF-1.7\ncv');
    }
  };
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/apply') && options.method === 'GET') {
      return new Response(JSON.stringify({
        data: {
          personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
          customQuestions: [{
            id: 'documents',
            fields: [{ id: 'resume-field', text: 'Upload your CV', type: 'file-upload', required: true }]
          }],
          urls: []
        }
      }), { status: 200 });
    }
    if (url.endsWith('/uploads')) {
      assert.equal(options.method, 'POST');
      assert.ok(options.body instanceof FormData);
      return new Response(JSON.stringify({
        data: { uri: 'https://api.lever.co/v1/uploads/file-id-cv.pdf' }
      }), { status: 200 });
    }
    const payload = JSON.parse(options.body);
    assert.equal(payload.customQuestions[0].fields[0].value, 'https://api.lever.co/v1/uploads/file-id-cv.pdf');
    return new Response(JSON.stringify({ data: { applicationId: 'lever-app-with-cv' } }), { status: 201 });
  };
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret', USERS_KV: store }, fetchImpl);
  const candidateWithCv = {
    ...candidate,
    profile: { ...candidate.profile, resumeObjectKey: 'job-resumes/private-owner/cv.pdf', resumeFileName: 'candidate.pdf', resumeContentType: 'application/pdf' }
  };
  const approved = await adapter.prepareApprovalSnapshot({ vacancy, candidate: candidateWithCv });
  assert.equal(approved.success, true);
  const result = await adapter.submitApplication({ vacancy, candidate: approved.candidate });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.reference, 'lever-app-with-cv');
  assert.equal(calls.length, 4);
  assert.match(calls[2].url, /\/uploads$/);
  assert.match(calls[3].url, /\/apply\?send_confirmation_email=true$/);
});

test('Lever adapter refuses a CV whose stored bytes changed after candidate approval', async () => {
  let stored = btoa('%PDF-1.7\\napproved CV');
  let uploadCalls = 0;
  const store = { get: async () => stored };
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret', USERS_KV: store }, async (_url, options) => {
    if (options.method === 'POST') uploadCalls++;
    return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{
          id: 'documents',
          fields: [{ id: 'resume-field', text: 'Upload your CV', type: 'file-upload', required: true }]
        }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const candidateWithCv = {
    ...candidate,
    profile: { ...candidate.profile, resumeObjectKey: 'private/approved-cv.pdf' }
  };
  const approved = await adapter.prepareApprovalSnapshot({ vacancy, candidate: candidateWithCv });
  assert.equal(approved.success, true);
  stored = btoa('%PDF-1.7\\nreplacement CV');
  const result = await adapter.submitApplication({ vacancy, candidate: approved.candidate });
  assert.equal(result.success, false);
  assert.equal(result.status, 'CANDIDATE_DOCUMENT_CHANGED_AFTER_APPROVAL');
  assert.equal(uploadCalls, 0);
});

test('Lever adapter blocks required file upload when candidate has no saved CV', async () => {
  let posts = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'POST') posts++;
    return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{
          id: 'documents',
          fields: [{ id: 'resume-field', text: 'Upload your CV', type: 'file-upload', required: true }]
        }],
        urls: []
      }
    }), { status: 200 });
  });
  const result = await submitApproved(adapter, { vacancy, candidate });
  assert.equal(result.status, 'LEVER_REQUIRED_ANSWERS_MISSING');
  assert.deepEqual(result.missing, ['Upload your CV']);
  assert.equal(posts, 0);
});

test('Lever adapter returns structured required questions for WhatsApp follow-up', async () => {
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async () =>
    new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{
          id: 'screening',
          fields: [{
            id: 'work-authorisation',
            text: 'Are you legally authorised to work in South Africa?',
            type: 'multiple-choice',
            required: true,
            options: [{ text: 'Yes' }, { text: 'No' }]
          }]
        }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  );
  const result = await submitApproved(adapter, { vacancy, candidate });
  assert.equal(result.status, 'LEVER_REQUIRED_ANSWERS_MISSING');
  assert.deepEqual(result.missing, ['Are you legally authorised to work in South Africa?']);
  assert.equal(result.missingFields[0].fieldId, 'work-authorisation');
  assert.deepEqual(result.missingFields[0].options, ['Yes', 'No']);
});

test('Lever adapter refuses to collect required EEO details in WhatsApp', async () => {
  let postCount = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'POST') postCount++;
    return new Response(JSON.stringify({
      data: {
        personalInformation: [],
        customQuestions: [],
        eeoQuestions: {
          race: { text: 'Race', required: true, type: 'dropdown' }
        }
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const result = await submitApproved(adapter, { vacancy, candidate });
  assert.equal(result.status, 'LEVER_EEO_FIELDS_REQUIRE_EMPLOYER_PORTAL');
  assert.deepEqual(result.missing, ['Race']);
  assert.equal(postCount, 0);
});


test('Lever adapter maps candidate-supplied screening answers only by exact employer question text', async () => {
  let postedPayload;
  const exactQuestion = 'Describe your warehouse operations experience';
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'GET') return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{ id: 'screening', fields: [
          { id: 'different-ats-id', text: exactQuestion, required: true }
        ] }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    postedPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ data: { applicationId: 'exact-label-app' } }), { status: 201 });
  });
  const result = await submitApproved(adapter, {
    vacancy,
    candidate: {
      fullName: 'A Person',
      phone: '+27123456789',
      profile: {
        email: 'person@example.com',
        leverAnswers: { [exactQuestion]: 'I managed warehouse dispatch for three years.' }
      }
    }
  });
  assert.equal(result.success, true);
  assert.equal(postedPayload.customQuestions[0].fields[0].value, 'I managed warehouse dispatch for three years.');
});

test('Lever adapter does not fuzzy-match a candidate answer to a differently worded employer question', async () => {
  let postCount = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'POST') postCount++;
    return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{ id: 'screening', fields: [
          { id: 'different-ats-id', text: 'Describe your distribution-centre experience', required: true }
        ] }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const result = await submitApproved(adapter, {
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        leverAnswers: { 'Describe your warehouse operations experience': 'I managed warehouse dispatch.' }
      }
    }
  });
  assert.equal(result.status, 'LEVER_REQUIRED_ANSWERS_MISSING');
  assert.equal(postCount, 0);
});


test('Lever adapter uploads a classified supporting qualification to its matching required file field', async () => {
  const calls = [];
  const store = { get: async (key) => {
    assert.equal(key, 'job-documents/private-owner/degree.pdf');
    return btoa('%PDF-1.7\\nqualification');
  } };
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/apply') && options.method === 'GET') {
      return new Response(JSON.stringify({ data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{ id: 'documents', fields: [
          { id: 'qualification-field', text: 'Upload certified qualification', type: 'file-upload', required: true }
        ] }],
        urls: []
      } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.endsWith('/uploads')) {
      assert.ok(options.body instanceof FormData);
      return new Response(JSON.stringify({ data: { uri: 'https://api.lever.co/v1/uploads/degree-upload' } }), { status: 200 });
    }
    const payload = JSON.parse(options.body);
    assert.equal(payload.customQuestions[0].fields[0].value, 'https://api.lever.co/v1/uploads/degree-upload');
    return new Response(JSON.stringify({ data: { applicationId: 'lever-app-with-qualification' } }), { status: 201 });
  };
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret', USERS_KV: store }, fetchImpl);
  const candidateWithQualification = {
    ...candidate,
    profile: {
      ...candidate.profile,
      pendingDocuments: [{
        objectKey: 'job-documents/private-owner/degree.pdf',
        fileName: 'degree.pdf',
        contentType: 'application/pdf',
        classification: 'QUALIFICATION'
      }]
    }
  };
  const approved = await adapter.prepareApprovalSnapshot({ candidate: candidateWithQualification });
  assert.equal(approved.success, true);
  const result = await submitApproved(adapter, { vacancy, candidate: approved.candidate });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.reference, 'lever-app-with-qualification');
  assert.equal(calls.length, 4);
});


test('Lever reuses a saved exact-label answer when a later vacancy uses a different ATS field ID', async () => {
  let postedPayload;
  const exactQuestion = 'Are you legally authorised to work in South Africa?';
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'GET') return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{ id: 'screening', fields: [
          { id: 'new-vacancy-field-987', name: 'work_authorisation_v2', text: exactQuestion, required: true }
        ] }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    postedPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ data: { applicationId: 'reused-answer-app' } }), { status: 201 });
  });
  const result = await submitApproved(adapter, {
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        email: 'person@example.com',
        leverAnswers: {
          'old-vacancy-field-123': 'Yes',
          'Are you legally authorised to work in South Africa?': 'Yes'
        }
      }
    }
  });
  assert.equal(result.success, true);
  assert.equal(postedPayload.customQuestions[0].fields[0].value, 'Yes');
});


test('Lever asks again when wording changes even if an ATS field ID is reused', async () => {
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async (_url, options) => {
    if (options.method === 'GET') return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{ id: 'screening', fields: [
          { id: 'same-field-id', name: 'same_field_name', text: 'Do you have a valid South African drivers licence?', required: true }
        ] }],
        urls: []
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    throw new Error('Application must not be submitted while the changed question is unanswered');
  });
  const result = await submitApproved(adapter, {
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        email: 'person@example.com',
        leverAnswers: {
          'same-field-id': 'Yes',
          same_field_name: 'Yes',
          'Are you legally authorised to work in South Africa?': 'Yes'
        }
      }
    }
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 'LEVER_REQUIRED_ANSWERS_MISSING');
  assert.deepEqual(result.missing, ['Do you have a valid South African drivers licence?']);
});
