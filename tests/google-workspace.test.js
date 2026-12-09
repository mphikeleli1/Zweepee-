import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleWorkspaceAdapter } from '../src/integrations/googleWorkspace.js';
import { createUniversalExecutionRuntime } from '../src/execution/runtime.js';

function mockOAuth() {
  return { async getAccessToken({ userId, email }) {
    assert.equal(userId, '27820000000');
    assert.equal(email, 'b@example.com');
    return 'mock-access-token';
  }};
}
function mockGoogleFetch() {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    let payload = {};
    if (String(url).includes('/messages/send')) payload = { id:'gmail-message-1', threadId:'gmail-thread-1' };
    else if (String(url).includes('/messages/gmail-message-1')) payload = { id:'gmail-message-1', threadId:'gmail-thread-1' };
    else if (String(url).includes('/calendar/v3/calendars/primary/events') && options.method === 'POST') payload = { id:'event-1', htmlLink:'https://calendar.google.com/event?eid=event-1' };
    else if (String(url).includes('/calendar/v3/calendars/primary/events/event-1')) payload = { id:'event-1', htmlLink:'https://calendar.google.com/event?eid=event-1' };
    else if (String(url).includes('/docs/v1/documents') && options.method === 'POST' && !String(url).includes(':batchUpdate')) payload = { documentId:'doc-1', title:'CV' };
    else if (String(url).includes('/docs/v1/documents/doc-1:batchUpdate')) payload = { replies:[] };
    else if (String(url).includes('/docs/v1/documents/doc-1')) payload = { documentId:'doc-1', title:'CV' };
    else if (String(url).includes('/upload/drive/v3/files')) payload = { id:'file-1', name:'cover-letter.txt', mimeType:'text/plain', webViewLink:'https://drive.google.com/file/d/file-1' };
    else if (String(url).includes('/drive/v3/files/file-1')) payload = { id:'file-1', name:'cover-letter.txt', webViewLink:'https://drive.google.com/file/d/file-1' };
    else return new Response(JSON.stringify({ error:{ message:'Unexpected mocked Google request: '+url } }), { status:500 });
    return new Response(JSON.stringify(payload), { status:200, headers:{'Content-Type':'application/json'} });
  };
  return { fetchImpl, calls };
}

test('Google email preparation is side-effect free and shows the actual recipient and subject', async () => {
  const { fetchImpl, calls } = mockGoogleFetch();
  const adapter = new GoogleWorkspaceAdapter({ oauth:mockOAuth(), fetchImpl });
  const prepared = await adapter.prepare({
    email:'b@example.com',
    message:{to:'sales@example.com',cc:'info@example.com',subject:'mrAI enquiry',text:'Please send details.'}
  }, { userId:'27820000000', action:'gmail.send' });
  assert.equal(calls.length,0);
  assert.equal(prepared.preview.to,'sales@example.com');
  assert.equal(prepared.preview.subject,'mrAI enquiry');
  assert.ok(prepared.operation.raw);
});

test('Google Gmail send is verified by reading the resulting message', async () => {
  const { fetchImpl, calls } = mockGoogleFetch();
  const adapter = new GoogleWorkspaceAdapter({ oauth:mockOAuth(), fetchImpl });
  const prepared = await adapter.prepare({
    email:'b@example.com', message:{to:'sales@example.com',subject:'Hello',text:'Test message'}
  }, { userId:'27820000000', action:'gmail.send' });
  const submission = await adapter.execute(prepared.operation, {
    userId:'27820000000', executionId:'exec-1', idempotencyKey:'exec-1'
  });
  const verified = await adapter.verify(submission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(submission.messageId,'gmail-message-1');
  assert.equal(verified.verified,true);
  assert.equal(verified.evidence.messageId,'gmail-message-1');
  assert.equal(calls.length,2);
});

test('Google Calendar create is verified by fetching the created event', async () => {
  const { fetchImpl } = mockGoogleFetch();
  const adapter = new GoogleWorkspaceAdapter({ oauth:mockOAuth(), fetchImpl });
  const prepared = await adapter.prepare({
    email:'b@example.com',
    event:{summary:'Dentist',start:{dateTime:'2027-01-10T09:00:00+02:00'},end:{dateTime:'2027-01-10T10:00:00+02:00'}}
  },{userId:'27820000000',action:'calendar.create'});
  const submission = await adapter.execute(prepared.operation,{userId:'27820000000',idempotencyKey:'exec-2'});
  const verified = await adapter.verify(submission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(prepared.preview.title,'Dentist');
  assert.equal(verified.verified,true);
  assert.equal(verified.evidence.eventId,'event-1');
});

test('Google Docs creation and Drive file creation both return verifiable provider evidence', async () => {
  const { fetchImpl } = mockGoogleFetch();
  const adapter = new GoogleWorkspaceAdapter({ oauth:mockOAuth(), fetchImpl });
  const doc = await adapter.prepare({email:'b@example.com',title:'CV',text:'My experience'},{
    userId:'27820000000',action:'docs.create'
  });
  const docSubmission = await adapter.execute(doc.operation,{userId:'27820000000',idempotencyKey:'exec-3'});
  const docVerified = await adapter.verify(docSubmission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(docVerified.verified,true);
  assert.equal(docVerified.evidence.documentId,'doc-1');

  const file = await adapter.prepare({email:'b@example.com',name:'cover-letter.txt',mimeType:'text/plain',content:'Hello'},{
    userId:'27820000000',action:'drive.create'
  });
  const fileSubmission = await adapter.execute(file.operation,{userId:'27820000000',idempotencyKey:'exec-4'});
  const fileVerified = await adapter.verify(fileSubmission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(fileVerified.verified,true);
  assert.equal(fileVerified.evidence.fileId,'file-1');
});

test('Google connector is not advertised when OAuth secrets are missing', () => {
  const runtime = createUniversalExecutionRuntime({DB:{prepare(){}}});
  assert.equal(runtime.googleOAuth,null);
  assert.deepEqual(runtime.registry.list(),[]);
});

test('Google connector registers email, calendar and documents when configured', () => {
  const runtime = createUniversalExecutionRuntime({
    DB:{prepare(){}},
    GOOGLE_CLIENT_ID:'client-id',
    GOOGLE_CLIENT_SECRET:'client-secret',
    GOOGLE_OAUTH_REDIRECT_URI:'https://mrai.example/api/v26/google/callback',
    GOOGLE_TOKEN_ENCRYPTION_KEY:'a-secure-test-secret-with-more-than-32-characters'
  });
  assert.ok(runtime.googleOAuth);
  assert.deepEqual(runtime.registry.list(),[{
    provider:'google-workspace',domains:['email','calendar','documents']
  }]);
});
