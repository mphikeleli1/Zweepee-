import test from 'node:test';
import assert from 'node:assert/strict';
import { LeverApplicationAdapter } from '../src/employment/leverApplicationAdapter.js';

const vacancy = {
  application_ref: 'MR-APP-123',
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
const approvedCandidate = {
  ...candidate,
  profile: {
    ...candidate.profile,
    applicationCvDocuments: {
      'MR-APP-123': {
        objectKey: 'approved/application-cv.pdf',
        fileName: 'mrAI-application-CV.pdf',
        contentType: 'application/pdf',
        classification: 'CV',
        approved: true, sha256: 'a'.repeat(64)
      }
    }
  }
};

test('Lever adapter blocks vacancy-required documents even when the ATS form has no file fields', async () => {
  let calls = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async () => {
    calls++;
    return new Response(JSON.stringify({ data: { personalInformation: [], customQuestions: [], urls: [] } }), { status: 200 });
  });
  const result = await adapter.submitApplication({
    vacancy: { ...vacancy, requiredDocuments: ['CV', 'Certified qualification'] },
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        applicationCvDocuments: {
          'MR-APP-123': {
            objectKey: 'private/cv.pdf', fileName: 'cv.pdf',
            contentType: 'application/pdf', classification: 'CV', approved: true
          }
        }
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
  const result = await adapter.submitApplication({ vacancy, candidate: approvedCandidate });

  assert.equal(result.success, true);
  assert.equal(result.submitted, true);
  assert.equal(result.reference, 'lever-app-456');
  assert.equal(result.channel, 'LEVER_API');
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, 'POST');
  assert.equal(calls[1].options.headers.Authorization, 'Basic ' + btoa('employer-secret:'));
  const payload = JSON.parse(calls[1].options.body);
  assert.equal(payload.personalInformation.find((x) => x.name === 'email').value, 'person@example.com');
  assert.equal(payload.customQuestions[0].fields[0].value, 'Retail assistant for two years');
  assert.equal(payload.consent.marketing, false);
});

test('Lever adapter fails closed when the vacancy is not a verified Lever posting', async () => {
  let calls = 0;
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret' }, async () => {
    calls++;
    throw new Error('must not call');
  });
  const result = await adapter.submitApplication({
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
  const result = await adapter.submitApplication({ vacancy, candidate: approvedCandidate });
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
  const result = await adapter.submitApplication({ vacancy, candidate: approvedCandidate });
  assert.equal(result.uncertain, true);
  assert.equal(result.status, 'LEVER_SUBMISSION_UNCERTAIN');
  assert.equal(calls, 2);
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
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        applicationCvDocuments: {
          'MR-APP-123': {
            objectKey: 'job-resumes/private-owner/cv.pdf',
            sha256: 'd7d3fa30a41d7d1fd8c42d5760ebaf1d0f8946cb1e640dc9875a0389ffd11128',
            fileName: 'candidate.pdf',
            contentType: 'application/pdf',
            classification: 'CV',
            approved: true, sha256: 'a'.repeat(64), sha256: 'a'.repeat(64)
          }
        }
      }
    }
  });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.reference, 'lever-app-with-cv');
  assert.equal(calls.length, 3);
  assert.match(calls[1].url, /\/uploads$/);
  assert.match(calls[2].url, /\/apply\?send_confirmation_email=true$/);
});

test('Lever adapter refuses an application CV whose stored PDF bytes no longer match its approval hash', async () => {
  let uploadCalls = 0;
  const store = { get: async () => btoa('%PDF-1.7\\nchanged') };
  const adapter = new LeverApplicationAdapter({LEVER_API_KEY:'employer-secret',USERS_KV:store},async (url,options) => {
    if (options.method === 'GET') return new Response(JSON.stringify({data:{
      personalInformation:[{name:'fullName',required:true},{name:'email',required:true}],
      customQuestions:[{id:'documents',fields:[{id:'resume',text:'Upload your CV',type:'file-upload',required:true}]}],
      urls:[]
    }}),{status:200});
    if (url.endsWith('/uploads')) uploadCalls++;
    return new Response(JSON.stringify({data:{applicationId:'must-not-submit'}}),{status:201});
  });
  const result = await adapter.submitApplication({
    vacancy,
    candidate:{...candidate,profile:{...candidate.profile,applicationCvDocuments:{
      'MR-APP-123':{objectKey:'approved/application-cv.pdf',fileName:'approved.pdf',contentType:'application/pdf',
        classification:'CV',approved:true,sha256:'d7d3fa30a41d7d1fd8c42d5760ebaf1d0f8946cb1e640dc9875a0389ffd11128'}
    }}}
  });
  assert.equal(result.success,false);
  assert.equal(result.status,'CANDIDATE_DOCUMENT_HASH_MISMATCH');
  assert.equal(uploadCalls,0);
});

test('Lever adapter refuses to substitute an older uploaded CV for an unapproved application-specific CV', async () => {
  let calls = 0;
  const store = { get: async () => { calls++; return btoa('%PDF-old'); } };
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret', USERS_KV: store }, async (_url, options) => {
    if (options.method === 'GET') return new Response(JSON.stringify({
      data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{
          id: 'documents',
          fields: [{ id: 'resume-field', text: 'Upload your CV', type: 'file-upload', required: true }]
        }],
        urls: []
      }
    }), { status: 200 });
    throw new Error('must not submit');
  });
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        resumeObjectKey: 'old/cv.pdf',
        documents: [{ objectKey: 'old/cv.pdf', classification: 'CV' }]
      }
    }
  });
  assert.equal(result.status, 'LEVER_APPROVED_APPLICATION_CV_MISSING');
  assert.equal(calls, 0);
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
  const result = await adapter.submitApplication({ vacancy, candidate });
  assert.equal(result.status, 'LEVER_APPROVED_APPLICATION_CV_MISSING');
  assert.deepEqual(result.missing, ['The tailored CV for this exact application must be explicitly approved']);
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
  const result = await adapter.submitApplication({ vacancy, candidate: approvedCandidate });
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
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        applicationCvDocuments: {
          'MR-APP-123': { objectKey: 'approved/app-cv.pdf', approved: true, sha256: 'a'.repeat(64), sha256: 'a'.repeat(64), classification: 'CV' }
        }
      }
    }
  });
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
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      fullName: 'A Person',
      phone: '+27123456789',
      profile: {
        email: 'person@example.com',
        applicationCvDocuments: {
          'MR-APP-123': { objectKey: 'approved/app-cv.pdf', approved: true, sha256: 'a'.repeat(64), sha256: 'a'.repeat(64), classification: 'CV' }
        },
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
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        applicationCvDocuments: {
          'MR-APP-123': { objectKey: 'approved/app-cv.pdf', approved: true, sha256: 'a'.repeat(64), sha256: 'a'.repeat(64), classification: 'CV' }
        },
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
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        applicationCvDocuments: {
          'MR-APP-123': { objectKey: 'approved/app-cv.pdf', approved: true, sha256: 'a'.repeat(64), sha256: 'a'.repeat(64), classification: 'CV' }
        },
        pendingDocuments: [{
          objectKey: 'job-documents/private-owner/degree.pdf',
          fileName: 'degree.pdf',
          contentType: 'application/pdf',
          classification: 'QUALIFICATION'
        }]
      }
    }
  });
  assert.equal(result.success, true, JSON.stringify(result));
  assert.equal(result.reference, 'lever-app-with-qualification');
  assert.deepEqual(result.disclosure.fields.personalInformation, ['fullName', 'email']);
  assert.deepEqual(result.disclosure.fields.screeningQuestions, ['Upload certified qualification']);
  assert.deepEqual(result.disclosure.documents, [{ name: 'degree.pdf', category: 'QUALIFICATION' }]);
  assert.equal(result.disclosure.destination, 'https://api.lever.co');
  assert.equal(result.disclosure.provider, 'LEVER');
  assert.equal(calls.length, 3);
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
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        email: 'person@example.com',
        applicationCvDocuments: {
          'MR-APP-123': { objectKey: 'approved/app-cv.pdf', approved: true, sha256: 'a'.repeat(64), sha256: 'a'.repeat(64), classification: 'CV' }
        },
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
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        email: 'person@example.com',
        applicationCvDocuments: {
          'MR-APP-123': { objectKey: 'approved/app-cv.pdf', approved: true, sha256: 'a'.repeat(64), sha256: 'a'.repeat(64), classification: 'CV' }
        },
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


test('Lever records a separate document-upload disclosure when the application POST is rejected', async () => {
  const store = { get: async () => btoa('%PDF-1.7\\ncv') };
  const calls = [];
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret', USERS_KV: store }, async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'GET') {
      return new Response(JSON.stringify({ data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{ id: 'documents', fields: [
          { id: 'resume-field', text: 'Upload your CV', type: 'file-upload', required: true }
        ] }],
        urls: []
      } }), { status: 200 });
    }
    if (url.endsWith('/uploads')) {
      return new Response(JSON.stringify({ data: { uri: 'https://api.lever.co/v1/uploads/file-id-cv.pdf' } }), { status: 200 });
    }
    return new Response('application rejected', { status: 400 });
  });
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        applicationCvDocuments: {
          'MR-APP-123': {
            objectKey: 'approved/application-cv.pdf', fileName: 'mrAI-application-CV.pdf',
            contentType: 'application/pdf', classification: 'CV', approved: true, sha256: '1d25f97acff330d8621a832bc8a08ff48c046c3c04122c6bad46fb077d6f983a', sha256: '1d25f97acff330d8621a832bc8a08ff48c046c3c04122c6bad46fb077d6f983a'
          }
        }
      }
    }
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 'LEVER_SUBMISSION_REJECTED');
  assert.equal(result.disclosure.disclosureStage, 'DOCUMENT_UPLOAD');
  assert.equal(result.disclosure.destination, 'https://api.lever.co');
  assert.deepEqual(result.disclosure.documents, [{ name: 'mrAI-application-CV.pdf', category: 'CV', transferStatus: 'CONFIRMED' }]);
  assert.deepEqual(result.disclosure.fields.personalInformation, []);
  assert.equal(calls.filter(call => call.url.endsWith('/uploads')).length, 1);
});


test('Lever records an unknown document-transfer outcome when upload acknowledgement is lost', async () => {
  const store = { get: async () => btoa('%PDF-1.7\\ncv') };
  const calls = [];
  const adapter = new LeverApplicationAdapter({ LEVER_API_KEY: 'employer-secret', USERS_KV: store }, async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'GET') {
      return new Response(JSON.stringify({ data: {
        personalInformation: [{ name: 'fullName', required: true }, { name: 'email', required: true }],
        customQuestions: [{ id: 'documents', fields: [
          { id: 'resume-field', text: 'Upload your CV', type: 'file-upload', required: true }
        ] }],
        urls: []
      } }), { status: 200 });
    }
    throw new Error('Network response lost after the upload request may have reached Lever');
  });
  const result = await adapter.submitApplication({
    vacancy,
    candidate: {
      ...candidate,
      profile: {
        ...candidate.profile,
        applicationCvDocuments: {
          'MR-APP-123': {
            objectKey: 'approved/application-cv.pdf', fileName: 'mrAI-application-CV.pdf',
            contentType: 'application/pdf', classification: 'CV', approved: true, sha256: '1d25f97acff330d8621a832bc8a08ff48c046c3c04122c6bad46fb077d6f983a', sha256: 'a'.repeat(64)
          }
        }
      }
    }
  });
  assert.equal(result.success, false);
  assert.equal(result.uncertain, true);
  assert.equal(result.status, 'CANDIDATE_DOCUMENT_UPLOAD_UNCERTAIN');
  assert.equal(result.disclosure.disclosureStage, 'DOCUMENT_UPLOAD_OUTCOME_UNKNOWN');
  assert.deepEqual(result.disclosure.documents, [{
    name: 'mrAI-application-CV.pdf', category: 'CV', transferStatus: 'UNKNOWN'
  }]);
  assert.equal(calls.filter(call => call.url.endsWith('/uploads')).length, 1);
});
