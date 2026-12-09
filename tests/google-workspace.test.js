import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleWorkspaceAdapter } from '../src/integrations/googleWorkspace.js';
import { createUniversalExecutionRuntime } from '../src/execution/runtime.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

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

function whatsappEmailHarness() {
  const engine = Object.create(WhatsAppSessionEngine.prototype);
  engine.session = {};
  engine.getSession = async () => engine.session;
  engine.saveSession = async (_userId, session) => { engine.session = session; };
  const calls = { prepare:0, execute:0, preparedInput:null };
  engine.universalExecution = {
    googleOAuth: { async listAccounts() { return [{email:'b@example.com'}]; } },
    service: {
      async prepare(input) {
        calls.prepare++;
        calls.preparedInput = input;
        return { id:'execution-1', previewVersion:1 };
      },
      async approveAndExecute(input) {
        calls.execute++;
        assert.equal(input.approval,true);
        assert.equal(input.previewVersion,1);
        return { state:'SUCCEEDED', evidence:{messageId:'gmail-123'} };
      }
    }
  };
  return { engine, calls };
}

test('WhatsApp email flow prepares a preview and does not send before YES', async () => {
  const { engine, calls } = whatsappEmailHarness();
  assert.match((await engine.handleIncomingMessage('27820000000','send an email')).text,/Who should receive/);
  assert.match((await engine.handleIncomingMessage('27820000000','sales@example.com')).text,/subject/i);
  assert.match((await engine.handleIncomingMessage('27820000000','Partnership enquiry')).text,/complete message/i);
  const preview = await engine.handleIncomingMessage('27820000000','Please send your API partnership information.');
  assert.match(preview.text,/Email preview — not sent/);
  assert.match(preview.text,/sales@example.com/);
  assert.match(preview.text,/Partnership enquiry/);
  assert.equal(calls.prepare,1);
  assert.equal(calls.execute,0);
  assert.ok(engine.session.pendingUniversalExecution);
});

test('WhatsApp email flow sends only after explicit YES and reports verified reference', async () => {
  const { engine, calls } = whatsappEmailHarness();
  await engine.handleIncomingMessage('27820000000','send an email');
  await engine.handleIncomingMessage('27820000000','sales@example.com');
  await engine.handleIncomingMessage('27820000000','Partnership enquiry');
  await engine.handleIncomingMessage('27820000000','Hello from mrAI.');
  const result = await engine.handleIncomingMessage('27820000000','YES');
  assert.match(result.text,/Gmail confirms your email was sent/);
  assert.match(result.text,/gmail-123/);
  assert.equal(calls.execute,1);
  assert.equal(engine.session.pendingUniversalExecution,undefined);
});

test('WhatsApp email flow can cancel without executing', async () => {
  const { engine, calls } = whatsappEmailHarness();
  await engine.handleIncomingMessage('27820000000','send an email');
  await engine.handleIncomingMessage('27820000000','sales@example.com');
  await engine.handleIncomingMessage('27820000000','Partnership enquiry');
  await engine.handleIncomingMessage('27820000000','Hello.');
  const result = await engine.handleIncomingMessage('27820000000','NO');
  assert.match(result.text,/Cancelled/);
  assert.equal(calls.execute,0);
});

test('WhatsApp Calendar flow collects exact times and requires approval before creating event', async () => {
  const { engine, calls } = whatsappEmailHarness();
  await engine.handleIncomingMessage('27820000000','create calendar event');
  await engine.handleIncomingMessage('27820000000','Supplier meeting');
  await engine.handleIncomingMessage('27820000000','2026-12-15T09:00:00+02:00');
  const invalid = await engine.handleIncomingMessage('27820000000','2026-12-15T08:30:00+02:00');
  assert.match(invalid.text,/end time later than the start/i);
  await engine.handleIncomingMessage('27820000000','2026-12-15T10:00:00+02:00');
  assert.equal(calls.execute,0);
  assert.equal(calls.prepare,1);
  assert.equal(calls.preparedInput.action,'calendar.create');
  assert.equal(engine.session.pendingUniversalExecution.service,'Google Calendar');
  assert.equal(engine.session.workspaceDraft,undefined);
});

test('WhatsApp Docs flow prepares a document preview and waits for explicit approval', async () => {
  const { engine, calls } = whatsappEmailHarness();
  await engine.handleIncomingMessage('27820000000','create document');
  await engine.handleIncomingMessage('27820000000','Supplier agreement draft');
  const preview = await engine.handleIncomingMessage('27820000000','This is the draft agreement text.');
  assert.match(preview.text,/Document preview — not created/);
  assert.equal(calls.execute,0);
  assert.equal(calls.prepare,1);
  assert.equal(calls.preparedInput.action,'docs.create');
  assert.equal(engine.session.pendingUniversalExecution.service,'Google Docs');
});
