import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleWorkspaceAdapter, GoogleWorkspaceOAuth, readGoogleResponseTextLimited } from '../src/integrations/googleWorkspace.js';
import { D1ExecutionStore } from '../src/execution/d1Store.js';
import { ConnectorRegistry, ExecutionService, MemoryExecutionStore, EXECUTION_STATES } from '../src/execution/index.js';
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
    if (String(url).includes('alt=media')) {
      return new Response('Hello',{status:200,headers:{'Content-Type':'text/plain'}});
    }
    let payload = {};
    if (String(url).includes('/messages/send')) payload = { id:'gmail-message-1', threadId:'gmail-thread-1' };
    else if (String(url).includes('/messages/gmail-message-1')) payload = { id:'gmail-message-1', threadId:'gmail-thread-1' };
    else if (String(url).includes('/messages/archive-me/modify') || String(url).includes('/messages/trash-me/trash')) payload = { id:'ok' };
    else if (String(url).includes('/messages/archive-me?')) payload = { id:'archive-me', labelIds:['IMPORTANT'] };
    else if (String(url).includes('/messages/trash-me?')) payload = { id:'trash-me', labelIds:['TRASH'] };
    else if (String(url).includes('/calendar/v3/calendars/primary/events') && options.method === 'POST') payload = { id:'event-1', htmlLink:'https://calendar.google.com/event?eid=event-1' };
    else if (String(url).includes('/calendar/v3/calendars/primary/events/event-1')) payload = { id:'event-1', htmlLink:'https://calendar.google.com/event?eid=event-1' };
    else if (String(url).includes('/docs/v1/documents') && options.method === 'POST' && !String(url).includes(':batchUpdate')) payload = { documentId:'doc-1', title:'CV' };
    else if (String(url).includes('/docs/v1/documents/doc-1:batchUpdate')) payload = { replies:[] };
    else if (String(url).includes('/docs/v1/documents/doc-1')) payload = {
      documentId:'doc-1', title:'CV',
      body:{content:[{paragraph:{elements:[{textRun:{content:'My experience\n'}}]}}]}
    };
    else if (String(url).includes('/upload/drive/v3/files')) payload = { id:'file-1', name:'cover-letter.txt', mimeType:'text/plain', webViewLink:'https://drive.google.com/file/d/file-1' };
    else if (String(url).includes('/drive/v3/files/file-1')) payload = { id:'file-1', name:'cover-letter.txt', mimeType:'text/plain', webViewLink:'https://drive.google.com/file/d/file-1' };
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

test('Google OAuth exposes Gmail read operations to the WhatsApp runtime', async () => {
  const fetchImpl = async (url) => {
    const payload = String(url).includes('/messages?')
      ? {messages:[]}
      : {id:'gmail-message-1',threadId:'thread-1',snippet:'Hello',payload:{headers:[{name:'Subject',value:'Hello'}],mimeType:'text/plain',body:{data:btoa('Hello')}}};
    return new Response(JSON.stringify(payload),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const oauth = {
    fetchImpl,
    async getAccessToken({userId,email}) {
      assert.equal(userId,'27820000000');
      assert.equal(email,'b@example.com');
      return 'mock-access-token';
    }
  };
  // Exercise the real OAuth prototype methods without touching D1 or stored tokens.
  const inbox = await GoogleWorkspaceOAuth.prototype.listGmailMessages.call(oauth,{
    userId:'27820000000',email:'b@example.com'
  });
  assert.ok(Array.isArray(inbox.messages));
  const message = await GoogleWorkspaceOAuth.prototype.getGmailMessage.call(oauth,{
    userId:'27820000000',email:'b@example.com',messageId:'gmail-message-1'
  });
  assert.equal(message.id,'gmail-message-1');
});

test('Google Gmail inbox search and message reading use read-only API calls', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({url:String(url),method:options.method || 'GET'});
    let payload;
    if (String(url).includes('/messages?')) {
      payload = { messages:[{id:'inbox-1',threadId:'thread-1'}], resultSizeEstimate:1 };
    } else if (String(url).includes('/messages/inbox-1?format=metadata')) {
      payload = { id:'inbox-1',threadId:'thread-1',snippet:'Invoice attached',labelIds:['INBOX','UNREAD'],
        payload:{headers:[
          {name:'From',value:'accounts@example.com'},
          {name:'To',value:'b@example.com'},
          {name:'Subject',value:'December invoice'},
          {name:'Date',value:'Wed, 9 Dec 2026 09:00:00 +0200'}
        ]}};
    } else if (String(url).includes('/messages/inbox-1?format=full')) {
      payload = { id:'inbox-1',threadId:'thread-1',snippet:'Invoice attached',
        payload:{headers:[
          {name:'From',value:'accounts@example.com'},
          {name:'To',value:'b@example.com'},
          {name:'Subject',value:'December invoice'},
          {name:'Date',value:'Wed, 9 Dec 2026 09:00:00 +0200'}
        ],mimeType:'multipart/alternative',parts:[
          {mimeType:'text/plain',body:{data:btoa('Please see the invoice attached.')}},
          {mimeType:'application/pdf',filename:'invoice.pdf',body:{attachmentId:'att-1'}}
        ]}};
    } else {
      return new Response(JSON.stringify({error:{message:'Unexpected mocked Google request: '+url}}),{status:500});
    }
    return new Response(JSON.stringify(payload),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const inbox = await adapter.listGmailMessages({userId:'27820000000',email:'b@example.com',query:'from:accounts@example.com',maxResults:5});
  assert.equal(inbox.messages.length,1);
  assert.equal(inbox.messages[0].subject,'December invoice');
  assert.equal(inbox.messages[0].unread,true);
  assert.match(calls[0].url,/q=from%3Aaccounts%40example.com/);
  const message = await adapter.getGmailMessage({userId:'27820000000',email:'b@example.com',messageId:'inbox-1'});
  assert.equal(message.body,'Please see the invoice attached.');
  assert.equal(message.attachments[0].filename,'invoice.pdf');
  assert.ok(calls.every(call => call.method === 'GET'));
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
  assert.equal(docVerified.evidence.contentMatches,true);
  assert.equal(docVerified.evidence.titleMatches,true);

  const file = await adapter.prepare({email:'b@example.com',name:'cover-letter.txt',mimeType:'text/plain',content:'Hello'},{
    userId:'27820000000',action:'drive.create'
  });
  const fileSubmission = await adapter.execute(file.operation,{userId:'27820000000',idempotencyKey:'exec-4'});
  const fileVerified = await adapter.verify(fileSubmission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(fileVerified.verified,true);
  assert.equal(fileVerified.evidence.fileId,'file-1');
});


test('Google Docs batchUpdate uncertainty cannot be verified from document existence alone', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({url:String(url),options});
    if (String(url).endsWith('/docs/v1/documents') && options.method === 'POST') {
      return new Response(JSON.stringify({documentId:'doc-1',title:'CV'}),{status:200});
    }
    if (String(url).includes(':batchUpdate')) {
      return new Response(JSON.stringify({error:{message:'write failed'}}),{status:500});
    }
    if (String(url).endsWith('/docs/v1/documents/doc-1')) {
      return new Response(JSON.stringify({
        documentId:'doc-1',title:'CV',
        body:{content:[{paragraph:{elements:[{textRun:{content:'\n'}}]}}]}
      }),{status:200,headers:{'Content-Type':'application/json'}});
    }
    return new Response(JSON.stringify({error:{message:'unexpected request'}}),{status:500});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const prepared = await adapter.prepare({email:'b@example.com',title:'CV',text:'My experience'},{userId:'27820000000',action:'docs.create'});
  const submission = await adapter.execute(prepared.operation,{userId:'27820000000',idempotencyKey:'docs-partial-1'});
  assert.equal(submission.contentWriteStatus,'UNKNOWN');
  const verified = await adapter.verify(submission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(verified.verified,false);
  assert.equal(verified.evidence.contentMatches,false);
  assert.equal(calls.filter(call=>call.url.includes(':batchUpdate')).length,1);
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
    GOOGLE_TOKEN_ENCRYPTION_KEY:'a-secure-test-secret-with-more-than-32-characters',
    EXECUTION_DATA_ENCRYPTION_KEY:'another-secure-test-secret-with-more-than-32-characters'
  });
  assert.ok(runtime.googleOAuth);
  assert.deepEqual(runtime.registry.list(),[{
    provider:'google-workspace',domains:['email','calendar','documents']
  }]);
});

function setGmailActionIntent(engine, text, intent) {
  engine._lastAiInterpretation = {
    text,
    result: {
      ok: true,
      interpretation: {
        tasks: [{ intent, summary: intent, evidence: text, missing: [], confidence: 0.98 }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }
    }
  };
}

function setGoogleIntent(engine, text, intent, entities = {}) {
  engine._lastAiInterpretation = {
    text,
    result: {
      ok: true,
      interpretation: {
        tasks: [{ intent, summary: intent, evidence: text, entities, missing: [], confidence: 0.98 }],
        active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
        clarifying_question: null
      }
    }
  };
}

function whatsappEmailHarness() {
  const engine = Object.create(WhatsAppSessionEngine.prototype);
  engine.session = {};
  engine.onboardingEngine = { async getUserProfile() { return {}; } };
  engine.antiAbuse = { screenInboundMessage() { return { isBlocked:false }; } };
  engine.scamEngine = { maskOffPlatformContacts(value) { return value; } };
  engine.commerce = { async searchCatalog() { return []; } };
  engine.processHeavyweightRuleBookRequest = () => null;
  engine.employmentJourney = { async getPendingLeverQuestions() { return { success:false, pending:null }; } };
  engine.getSession = async () => engine.session;
  engine.saveSession = async (_userId, session) => { engine.session = session; };
  const calls = { prepare:0, execute:0, preparedInput:null };
  engine.universalExecution = {
    googleOAuth: {
      async listAccounts() { return [{email:'b@example.com'}]; },
      async listGmailMessages(args) {
        calls.inboxArgs = args;
        return {messages:[{id:'inbox-1',subject:'Invoice',from:'accounts@example.com',date:'Today',snippet:'Please review',unread:true}]};
      },
      async getGmailMessage(args) {
        calls.readArgs = args;
        return {id:'inbox-1',subject:'Invoice',from:'accounts@example.com',to:'b@example.com',date:'Today',body:'Please review the invoice.',attachments:[],senderAddress:'accounts@example.com',threadId:'thread-1',rfc822MessageId:'<original-123@example.com>',references:'<prior-123@example.com>'};
      },
      async listCalendarEvents(args) {
        calls.calendarArgs = args;
        return {events:[{id:'event-1',summary:'Supplier meeting',start:'2026-12-15T09:00:00+02:00',end:'2026-12-15T10:00:00+02:00',location:'Johannesburg'}]};
      },
      async listDriveFiles(args) {
        calls.driveSearchArgs = args;
        return {files:[{id:'drive-1',name:'Project proposal.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',modifiedTime:'2026-12-08T10:00:00Z',webViewLink:'https://drive.google.com/file/d/drive-1/view'}]};
      },
      async listDriveFolders(args) {
        calls.driveFolderSearchArgs = args;
        return {folders:[{id:'folder-1',name:'Client Contracts'}]};
      },
      async getDriveFile(args) {
        calls.driveReadArgs = args;
        return {id:'drive-1',name:'Project proposal.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',modifiedTime:'2026-12-08T10:00:00Z',webViewLink:'https://drive.google.com/file/d/drive-1/view',content:null,contentNote:'Open in Drive.'};
      }
    },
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

async function assertRawGoogleRequestRejected(text) {
  const { engine, calls } = whatsappEmailHarness();
  const result = await engine.handleIncomingMessage('27820000000', text);
  assert.match(result.text, /not sure which mrAI service|cannot identify|clarify/i);
  assert.equal(calls.prepare, 0);
  assert.equal(calls.execute, 0);
  for (const key of ['driveSearchArgs', 'driveFolderSearchArgs', 'driveReadArgs', 'calendarArgs', 'inboxArgs', 'readArgs']) {
    assert.equal(calls[key], undefined, `unexpected Google client call: ${key}`);
  }
}

test('WhatsApp Drive folder creation raw phrase is rejected without a structured intent', async () => {
  await assertRawGoogleRequestRejected('create a folder in my Google Drive');
});
test('Drive folder browsing raw phrase is rejected without a structured intent', async () => {
  await assertRawGoogleRequestRejected('show files in a folder in my Google Drive');
});
test('WhatsApp Drive search lists professional files and retrieves a selected file read-only', async () => {
  const { engine, calls } = whatsappEmailHarness();
  setGoogleIntent(engine, 'search drive project proposal', 'GOOGLE_DRIVE', { operation: 'SEARCH', query: 'project proposal' });
  const result = await engine.handleIncomingMessage('27820000000','search drive project proposal');
  assert.match(result.text,/Google Drive/);
  assert.match(result.text,/Project proposal/);
  assert.equal(calls.driveSearchArgs.query,'project proposal');
  const opened = await engine.handleIncomingMessage('27820000000','1');
  assert.match(opened.text,/Project proposal/);
  assert.match(opened.text,/drive.google.com/);
  assert.equal(calls.driveReadArgs.fileId,'drive-1');
  assert.equal(calls.execute,0);
});

test('Drive file creation raw phrase is rejected without a structured intent', async () => {
  await assertRawGoogleRequestRejected('create file in my Google Drive');
});
test('Google Drive retrieval exports native Docs and Sheets as readable text', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push(String(url));
    if (String(url).includes('/export?')) {
      return new Response('Exported Workspace content',{status:200,headers:{'Content-Type':'text/plain'}});
    }
    const isSheet = String(url).includes('sheet-1');
    return new Response(JSON.stringify({
      id:isSheet?'sheet-1':'doc-1',
      name:isSheet?'Budget':'Proposal',
      mimeType:isSheet?'application/vnd.google-apps.spreadsheet':'application/vnd.google-apps.document'
    }),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const doc = await adapter.getDriveFile({userId:'27820000000',email:'b@example.com',fileId:'doc-1'});
  const sheet = await adapter.getDriveFile({userId:'27820000000',email:'b@example.com',fileId:'sheet-1'});
  assert.equal(doc.content,'Exported Workspace content');
  assert.equal(sheet.content,'Exported Workspace content');
  assert.ok(calls.some(url => url.includes('mimeType=text%2Fplain')));
  assert.ok(calls.some(url => url.includes('mimeType=text%2Fcsv')));
});

test('Google Drive adapter searches files and retrieves text content without writes', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({url:String(url),method:options.method || 'GET'});
    if (String(url).includes('alt=media')) {
      return new Response('Quarterly project proposal body',{status:200,headers:{'Content-Type':'text/plain'}});
    }
    return new Response(JSON.stringify(String(url).includes('/files?')
      ? {files:[{id:'drive-1',name:'Project proposal.txt',mimeType:'text/plain',modifiedTime:'2026-12-08T10:00:00Z'}]}
      : {id:'drive-1',name:'Project proposal.txt',mimeType:'text/plain',modifiedTime:'2026-12-08T10:00:00Z'}),
      {status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const listing = await adapter.listDriveFiles({userId:'27820000000',email:'b@example.com',query:'project proposal'});
  assert.equal(listing.files[0].name,'Project proposal.txt');
  assert.match(calls[0].url,/name\+contains/);
  const file = await adapter.getDriveFile({userId:'27820000000',email:'b@example.com',fileId:'drive-1'});
  assert.equal(file.content,'Quarterly project proposal body');
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('WhatsApp Calendar flow lists upcoming events without changing them', async () => {
  const { engine, calls } = whatsappEmailHarness();
  setGoogleIntent(engine, 'check my calendar', 'GOOGLE_CALENDAR', { operation: 'LIST' });
  const result = await engine.handleIncomingMessage('27820000000','check my calendar');
  assert.match(result.text,/Upcoming Google Calendar events/);
  assert.match(result.text,/Supplier meeting/);
  assert.match(result.text,/Johannesburg/);
  assert.equal(calls.calendarArgs.email,'b@example.com');
  assert.equal(calls.execute,0);
});

test('Google Calendar adapter lists upcoming events read-only', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({url:String(url),method:options.method || 'GET'});
    return new Response(JSON.stringify({items:[{
      id:'event-1',summary:'Supplier meeting',
      start:{dateTime:'2026-12-15T09:00:00+02:00'},
      end:{dateTime:'2026-12-15T10:00:00+02:00'},
      location:'Johannesburg',status:'confirmed'
    }]}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const result = await adapter.listCalendarEvents({userId:'27820000000',email:'b@example.com',maxResults:5});
  assert.equal(result.events[0].summary,'Supplier meeting');
  assert.equal(result.events[0].location,'Johannesburg');
  assert.match(calls[0].url,/orderBy=startTime/);
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('WhatsApp Gmail inbox flow lists messages and opens a selected message read-only', async () => {
  const { engine, calls } = whatsappEmailHarness();
  setGoogleIntent(engine, 'check my inbox', 'GOOGLE_GMAIL_READ', { operation: 'LIST' });
  const inbox = await engine.handleIncomingMessage('27820000000','check my inbox');
  assert.match(inbox.text,/Gmail/);
  assert.match(inbox.text,/Invoice/);
  assert.equal(calls.inboxArgs.email,'b@example.com');
  const opened = await engine.handleIncomingMessage('27820000000','1');
  assert.match(opened.text,/Please review the invoice/);
  assert.equal(calls.readArgs.messageId,'inbox-1');
  assert.equal(calls.execute,0);
});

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
  setGoogleIntent(engine, 'create calendar event', 'GOOGLE_CALENDAR', { operation: 'CREATE' });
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
  setGoogleIntent(engine, 'create document', 'GOOGLE_DOCS_CREATE', { title: '' });
  await engine.handleIncomingMessage('27820000000','create document');
  await engine.handleIncomingMessage('27820000000','Supplier agreement draft');
  const preview = await engine.handleIncomingMessage('27820000000','This is the draft agreement text.');
  assert.match(preview.text,/Document preview — not created/);
  assert.equal(calls.execute,0);
  assert.equal(calls.prepare,1);
  assert.equal(calls.preparedInput.action,'docs.create');
  assert.equal(engine.session.pendingUniversalExecution.service,'Google Docs');
});

test('D1 execution store encrypts previews, operations and evidence at rest', async () => {
  const rows = new Map();
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async run() {
              if (sql.includes('INSERT INTO mrai_executions')) {
                const [id,user_id,provider,domain,action,account_id,state,preview_version,preview_json,operation_json,submission_json,evidence_json,error_code,created_at,updated_at] = args;
                rows.set(id,{id,user_id,provider,domain,action,account_id,state,preview_version,preview_json,operation_json,submission_json,evidence_json,error_code,created_at,updated_at});
                return {meta:{changes:1}};
              }
              if (sql.includes('UPDATE mrai_executions')) {
                const row = rows.get(args[args.length-2]);
                if (!row || row.state !== args[args.length-1]) return {meta:{changes:0}};
                const assignments = sql.match(/SET (.+) WHERE/)[1].split(', ');
                assignments.forEach((assignment,index) => {
                  row[assignment.split(' = ')[0]] = args[index];
                });
                return {meta:{changes:1}};
              }
              return {meta:{changes:0}};
            },
            async first() {
              return rows.get(args[0]) || null;
            }
          };
        }
      };
    }
  };
  const store = new D1ExecutionStore(db,'test-execution-encryption-secret-more-than-32-chars');
  const item = {
    id:'exec-encrypted-1',userId:'27820000000',provider:'google-workspace',domain:'email',
    action:'gmail.send',accountId:'b@example.com',state:'PREPARED',previewVersion:1,
    preview:{to:'private@example.com',body:'private message body'},
    operation:{raw:'very-secret-encoded-email-payload'},
    submission:null,evidence:null,errorCode:null,createdAt:'2026-12-09T00:00:00Z',updatedAt:'2026-12-09T00:00:00Z'
  };
  await store.create(item);
  const row = rows.get(item.id);
  assert.ok(row.preview_json.startsWith('enc:v1:'));
  assert.ok(row.operation_json.startsWith('enc:v1:'));
  assert.equal(row.preview_json.includes('private message body'),false);
  assert.equal(row.operation_json.includes('very-secret-encoded-email-payload'),false);
  const loaded = await store.get(item.id);
  assert.deepEqual(loaded.preview,item.preview);
  assert.deepEqual(loaded.operation,item.operation);
  const changed = await store.compareAndSet(item.id,'PREPARED',{
    state:'SUBMITTED',submission:{provider:'gmail',messageId:'msg-1'},updatedAt:'2026-12-09T00:01:00Z'
  });
  assert.equal(changed,true);
  assert.ok(rows.get(item.id).submission_json.startsWith('enc:v1:'));
  assert.deepEqual((await store.get(item.id)).submission,{provider:'gmail',messageId:'msg-1'});
});

test('D1 execution store atomically claims approval and fences all writes by token and unexpired lease', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { return {
        async run() { statements.push({ sql, args }); return { meta: { changes: 1 } }; },
        async first() { return null; }
      }; } };
    }
  };
  const store = new D1ExecutionStore(db, 'test-execution-encryption-secret-more-than-32-chars');
  assert.equal(await store.claimExecution('exec-lease-1', 'executor-token', '2026-12-18T08:00:00.000Z', '2026-12-18T08:05:00.000Z'), true);
  assert.match(statements[0].sql, /state = 'PREPARED'/);
  assert.match(statements[0].sql, /recovery_token = \?/);
  assert.deepEqual(statements[0].args, ['2026-12-18T08:00:00.000Z', '2026-12-18T08:00:00.000Z', 'executor-token', '2026-12-18T08:05:00.000Z', 'exec-lease-1']);

  assert.equal(await store.compareAndSetOwned('exec-lease-1', 'APPROVED', 'executor-token', '2026-12-18T08:01:00.000Z', {
    state: 'SUBMITTED', submission: { receipt: 'provider-1' }, updatedAt: '2026-12-18T08:01:00.000Z'
  }), true);
  assert.match(statements[1].sql, /state = \? AND recovery_token = \? AND recovery_lease_until > \?/);
  assert.deepEqual(statements[1].args.slice(-4), ['exec-lease-1', 'APPROVED', 'executor-token', '2026-12-18T08:01:00.000Z']);

  assert.equal(await store.claimRecovery('exec-lease-1', 'recovery-token', '2026-12-18T08:06:00.000Z', '2026-12-18T08:11:00.000Z'), true);
  assert.match(statements[2].sql, /state IN \('UNKNOWN', 'APPROVED', 'SUBMITTED'\)/);
  assert.match(statements[2].sql, /recovery_lease_until <= \?/);
  assert.equal(await store.finishRecovery('exec-lease-1', 'recovery-token', '2026-12-18T08:07:00.000Z', {
    state: 'SUCCEEDED', updatedAt: '2026-12-18T08:07:00.000Z'
  }), true);
  assert.match(statements[3].sql, /recovery_token = \? AND recovery_lease_until > \?/);
  assert.deepEqual(statements[3].args.slice(-3), ['exec-lease-1', 'recovery-token', '2026-12-18T08:07:00.000Z']);
});

test('D1 execution store refuses to start without a strong encryption secret', () => {
  assert.throws(() => new D1ExecutionStore({prepare(){}},'short'),/encryption key is required/i);
});


test('Drive rename raw phrase is rejected without a structured intent', async () => {
  await assertRawGoogleRequestRejected('rename a file in my Google Drive');
});
test('Drive rename cannot be started from raw text', async () => {
  await assertRawGoogleRequestRejected('rename a file in my Google Drive');
});
test('Drive editing raw phrase is rejected without a structured intent', async () => {
  await assertRawGoogleRequestRejected('edit a file in my Google Drive');
});
test('Drive editing does not start from an unvalidated raw phrase', async () => {
  await assertRawGoogleRequestRejected('edit a file in my Google Drive');
});
test('Google Drive folder creation verification requests and checks the folder MIME type', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({url:String(url),method:options.method || 'GET'});
    const payload = options.method === 'POST'
      ? {id:'folder-1',name:'Client Contracts',mimeType:'application/vnd.google-apps.folder',webViewLink:'https://drive.google.com/drive/folders/folder-1'}
      : {id:'folder-1',name:'Client Contracts',mimeType:'application/vnd.google-apps.folder',webViewLink:'https://drive.google.com/drive/folders/folder-1'};
    return new Response(JSON.stringify(payload),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const prepared = await adapter.prepare({email:'b@example.com',name:'Client Contracts'},{
    userId:'27820000000',action:'drive.createFolder'
  });
  const submission = await adapter.execute(prepared.operation,{userId:'27820000000',idempotencyKey:'folder-exec-1'});
  const verified = await adapter.verify(submission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(submission.action,'createFolder');
  assert.equal(verified.verified,true);
  assert.equal(verified.evidence.mimeType,'application/vnd.google-apps.folder');
  assert.match(calls[1].url,/fields=id,name,mimeType,webViewLink/);
});

test('Google Drive rejects unsafe folder IDs before constructing a Drive query', async () => {
  const calls = [];
  const adapter = new GoogleWorkspaceAdapter({
    oauth: mockOAuth(),
    fetchImpl: async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({files:[]}),{status:200,headers:{'Content-Type':'application/json'}});
    }
  });
  await assert.rejects(
    adapter.listDriveFiles({userId:'27820000000',email:'b@example.com',folderId:"abc' or '1'='1"}),
    /Invalid Google Drive folder ID/
  );
  assert.equal(calls.length,0);
});


test('Google Drive multipart uploads use actual CRLF separators', async () => {
  const { fetchImpl, calls } = mockGoogleFetch();
  const adapter = new GoogleWorkspaceAdapter({ oauth:mockOAuth(), fetchImpl });
  const prepared = await adapter.prepare({
    email:'b@example.com',name:'proof.txt',mimeType:'text/plain',content:'hello'
  },{userId:'27820000000',action:'drive.create'});
  await adapter.execute(prepared.operation,{userId:'27820000000',idempotencyKey:'drive-crlf-1'});
  const upload = calls.find(call => call.url.includes('/upload/drive/v3/files'));
  assert.ok(upload);
  assert.ok(upload.options.body.includes('\r\n'));
  assert.equal(upload.options.body.includes('\\r\\n'),false);
});


test('Google Drive update verification compares the saved content, not only file existence', async () => {
  const calls = [];
  const expectedContent = 'Updated contract terms.';
  const fetchImpl = async (url, options = {}) => {
    calls.push({url:String(url),options});
    if (String(url).includes('alt=media')) {
      return new Response(expectedContent,{status:200,headers:{'Content-Type':'text/plain'}});
    }
    return new Response(JSON.stringify({
      id:'file-update-1',name:'contract.txt',mimeType:'text/plain',
      webViewLink:'https://drive.google.com/file/d/file-update-1'
    }),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const prepared = await adapter.prepare({
    email:'b@example.com',fileId:'file-update-1',name:'contract.txt',
    mimeType:'text/plain',content:expectedContent
  },{userId:'27820000000',action:'drive.update'});
  const submission = await adapter.execute(prepared.operation,{userId:'27820000000',idempotencyKey:'drive-update-1'});
  const verified = await adapter.verify(submission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(verified.verified,true);
  assert.equal(verified.evidence.contentStatus,'MATCH');
  assert.ok(calls.some(call=>call.url.includes('alt=media')));
});


test('Google Drive response reader caps streamed text when Content-Length is absent', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('a'.repeat(200 * 1024)));
      controller.enqueue(new TextEncoder().encode('b'.repeat(200 * 1024)));
    }
  });
  const result = await readGoogleResponseTextLimited(new Response(stream), 256 * 1024);
  assert.equal(result.truncated, true);
  assert.equal(new TextEncoder().encode(result.text).byteLength, 256 * 1024);
});

test('Google Drive response reader preserves complete small text', async () => {
  const result = await readGoogleResponseTextLimited(new Response('verified document text'), 1024);
  assert.deepEqual(result, { text: 'verified document text', truncated: false });
});


test('Gmail reply raw phrase cannot start an unvalidated write', async () => {
  await assertRawGoogleRequestRejected('reply to this email');
});
test('Gmail reply adapter sends inside the original thread with reply headers', async () => {
  const { fetchImpl, calls } = mockGoogleFetch();
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const prepared = await adapter.prepare({
    email:'b@example.com',
    message:{to:'accounts@example.com',subject:'Re: Invoice',text:'Thanks.',threadId:'thread-1',inReplyTo:'<original-123@example.com>',references:'<prior-123@example.com>'}
  },{userId:'27820000000',action:'gmail.reply'});
  assert.equal(prepared.operation.threadId,'thread-1');
  const raw = atob(prepared.operation.raw.replace(/-/g,'+').replace(/_/g,'/'));
  assert.match(raw,/In-Reply-To: <original-123@example.com>/);
  assert.match(raw,/References: <prior-123@example.com> <original-123@example.com>/);
  const submission = await adapter.execute(prepared.operation,{userId:'27820000000',executionId:'reply-1'});
  assert.equal(submission.action,'reply');
  const sendCall = calls.find(call=>call.url.includes('/messages/send'));
  assert.equal(JSON.parse(sendCall.options.body).threadId,'thread-1');
  const verified = await adapter.verify(submission,{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(verified.verified,true);
});

test('Gmail archive and trash are prepared as explicit, scoped operations and verified', async () => {
  const { fetchImpl, calls } = mockGoogleFetch();
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const archive = await adapter.prepare({
    email:'b@example.com',
    message:{messageId:'archive-me',subject:'Invoice',from:'accounts@example.com'}
  },{userId:'27820000000',action:'gmail.archive'});
  assert.equal(archive.preview.action,'Archive email');
  assert.equal(calls.length,0);
  const archived = await adapter.execute(archive.operation,{userId:'27820000000',executionId:'archive-1'});
  assert.equal(archived.action,'archive');
  assert.ok(calls.some(c=>c.url.includes('/messages/archive-me/modify') && JSON.parse(c.options.body).removeLabelIds.includes('INBOX')));
  const archiveCheck = await adapter.verify({...archived,provider:'gmail'},{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(archiveCheck.verified,true);

  const trash = await adapter.prepare({
    email:'b@example.com',
    message:{messageId:'trash-me',subject:'Old mail'}
  },{userId:'27820000000',action:'gmail.trash'});
  assert.equal(trash.preview.action,'Move email to Trash');
  const trashed = await adapter.execute(trash.operation,{userId:'27820000000',executionId:'trash-1'});
  assert.equal(trashed.action,'trash');
  assert.ok(calls.some(c=>c.url.includes('/messages/trash-me/trash')));
  const trashCheck = await adapter.verify({...trashed,provider:'gmail'},{userId:'27820000000',accountId:'b@example.com'});
  assert.equal(trashCheck.verified,true);
});

test('WhatsApp Gmail archive and trash require exact preview and explicit approval', async () => {
  const {engine,calls}=whatsappEmailHarness();
  engine.session.selectedGmailMessage={
    id:'mail-77',threadId:'thread-77',from:'Accounts <accounts@example.com>',
    senderAddress:'accounts@example.com',subject:'Old invoice',email:'b@example.com'
  };
  setGmailActionIntent(engine, 'archive this email', 'GOOGLE_GMAIL_ARCHIVE');
  const archive=await engine.handleIncomingMessage('27820000000','archive this email');
  assert.match(archive.text,/Archive email — not done yet/);
  assert.match(archive.text,/Old invoice/);
  assert.equal(calls.preparedInput.action,'gmail.archive');
  assert.equal(calls.execute,0);
  const approved=await engine.handleIncomingMessage('27820000000','YES');
  assert.match(approved.text,/confirms|verified|completed/i);
  assert.equal(calls.execute,1);

  engine.session.selectedGmailMessage={
    id:'mail-88',threadId:'thread-88',from:'Accounts <accounts@example.com>',
    senderAddress:'accounts@example.com',subject:'Spam invoice',email:'b@example.com'
  };
  setGmailActionIntent(engine, 'delete this email', 'GOOGLE_GMAIL_TRASH');
  const trash=await engine.handleIncomingMessage('27820000000','delete this email');
  assert.match(trash.text,/Move email to Trash — not done yet/);
  assert.equal(calls.preparedInput.action,'gmail.trash');
  assert.equal(calls.execute,1);
  await engine.handleIncomingMessage('27820000000','YES');
  assert.equal(calls.execute,2);
});


test('Gmail archive cannot override a current-step answer classification', async () => {
  const { engine, calls } = whatsappEmailHarness();
  engine.session.selectedGmailMessage = {
    id: 'mail-99', threadId: 'thread-99', from: 'Accounts <accounts@example.com>',
    senderAddress: 'accounts@example.com', subject: 'Current invoice', email: 'b@example.com'
  };
  engine._lastAiInterpretation = {
    text: 'archive this email',
    result: {
      ok: true,
      interpretation: {
        tasks: [{ intent: 'GOOGLE_GMAIL_ARCHIVE', summary: 'archive selected email', evidence: 'archive this email', missing: [], confidence: 0.98 }],
        active_journey_response: { is_answer: true, is_help_request: false, evidence: 'archive this email' },
        clarifying_question: null
      }
    }
  };
  await engine.handleIncomingMessage('27820000000', 'archive this email');
  assert.equal(calls.prepare, 0, 'a message classified as an answer must never trigger Gmail archive');
  assert.equal(calls.execute, 0);
});


test('Google Calendar uses a stable client event ID and reconciles accepted events without duplication', async () => {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({url:String(url),options});
    if (options.method === 'POST') {
      const event = JSON.parse(options.body);
      return new Response(JSON.stringify({id:event.id,htmlLink:'https://calendar.google.com/event?eid='+event.id}),{status:200,headers:{'Content-Type':'application/json'}});
    }
    const eventId = decodeURIComponent(String(url).split('/').pop());
    return new Response(JSON.stringify({id:eventId,htmlLink:'https://calendar.google.com/event?eid='+eventId}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const prepared = await adapter.prepare({
    email:'b@example.com',event:{summary:'Supplier meeting',start:{dateTime:'2026-12-20T09:00:00+02:00'},end:{dateTime:'2026-12-20T10:00:00+02:00'}}
  },{userId:'27820000000',action:'calendar.create'});
  assert.match(prepared.operation.eventId,/^[a-f0-9]{32}$/);
  assert.equal(prepared.operation.event.id,prepared.operation.eventId);
  const submission = await adapter.execute(prepared.operation,{userId:'27820000000',idempotencyKey:'calendar-exec-1'});
  assert.equal(JSON.parse(calls[0].options.body).id,prepared.operation.eventId);
  const lookup = await adapter.lookupByIdempotencyKey(prepared.operation,{userId:'27820000000',idempotencyKey:'calendar-exec-1'});
  assert.equal(lookup.status,'FOUND');
  assert.equal(lookup.submission.eventId,prepared.operation.eventId);
  assert.equal(submission.eventId,prepared.operation.eventId);
  assert.equal(calls.length,2);
});

test('Google Calendar permits resubmission only after an authoritative 404 lookup', async () => {
  let createCalls = 0;
  let lookupCalls = 0;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === 'POST') {
      createCalls++;
      const event = JSON.parse(options.body);
      return new Response(JSON.stringify({id:event.id}),{status:200,headers:{'Content-Type':'application/json'}});
    }
    lookupCalls++;
    return new Response(JSON.stringify({error:{message:'Not found'}}),{status:404,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const prepared = await adapter.prepare({
    email:'b@example.com',event:{summary:'Site visit',start:{dateTime:'2026-12-20T09:00:00+02:00'},end:{dateTime:'2026-12-20T10:00:00+02:00'}}
  },{userId:'27820000000',action:'calendar.create'});
  const lookup = await adapter.lookupByIdempotencyKey(prepared.operation,{userId:'27820000000'});
  assert.deepEqual(lookup,{status:'NOT_FOUND',definitive:true});
  await adapter.execute(prepared.operation,{userId:'27820000000'});
  assert.equal(lookupCalls,1);
  assert.equal(createCalls,1);
});

test('Google Workspace does not claim retry support for Gmail sends or Drive writes', async () => {
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl:async()=>new Response('{}',{status:200})});
  const result = await adapter.lookupByIdempotencyKey({kind:'gmail.send',email:'b@example.com'},{userId:'27820000000'});
  assert.deepEqual(result,{status:'UNSUPPORTED'});
});


test('end-to-end universal execution recovers a Calendar timeout without creating a duplicate', async () => {
  let postAttempts = 0;
  let lookupAttempts = 0;
  let providerEvent = null;
  const fetchImpl = async (url, options = {}) => {
    if (options.method === 'POST') {
      postAttempts++;
      providerEvent = JSON.parse(options.body);
      // Simulate Google accepting the event while the response is lost.
      throw new Error('simulated connection reset after provider acceptance');
    }
    lookupAttempts++;
    if (!providerEvent) return new Response(JSON.stringify({error:{message:'Not found'}}),{status:404});
    return new Response(JSON.stringify({
      id:providerEvent.id,summary:providerEvent.summary,
      htmlLink:'https://calendar.google.com/event?eid='+providerEvent.id
    }),{status:200,headers:{'Content-Type':'application/json'}});
  };
  const adapter = new GoogleWorkspaceAdapter({oauth:mockOAuth(),fetchImpl});
  const registry = new ConnectorRegistry().register({
    provider:'google-workspace',domains:['calendar'],adapter
  });
  const service = new ExecutionService({
    registry,store:new MemoryExecutionStore(),idFactory:()=> 'calendar-recovery-e2e-1'
  });
  const prepared = await service.prepare({
    userId:'27820000000',provider:'google-workspace',domain:'calendar',action:'calendar.create',
    input:{
      email:'b@example.com',
      event:{
        summary:'Supplier meeting',
        start:{dateTime:'2026-12-20T09:00:00+02:00'},
        end:{dateTime:'2026-12-20T10:00:00+02:00'}
      }
    }
  });
  const uncertain = await service.approveAndExecute({
    executionId:prepared.id,userId:'27820000000',approval:true,previewVersion:prepared.previewVersion
  });
  assert.equal(uncertain.state,EXECUTION_STATES.UNKNOWN);
  const recovered = await service.recoverUnknown({executionId:prepared.id,userId:'27820000000'});
  assert.equal(recovered.state,EXECUTION_STATES.SUCCEEDED);
  assert.equal(postAttempts,1,'the original event POST must not be repeated');
  assert.equal(lookupAttempts,2,'one lookup for recovery and one for final verification');
  assert.equal(recovered.submission.eventId,providerEvent.id);
});
