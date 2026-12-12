import './legacy-session-test-adapter.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { GoogleWorkspaceAdapter, GoogleWorkspaceOAuth, readGoogleResponseTextLimited } from '../src/integrations/googleWorkspace.js';
import { D1ExecutionStore } from '../src/execution/d1Store.js';
import { createUniversalExecutionRuntime } from '../src/execution/runtime.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { normalizeInterpretation } from '../src/intentLayer.js';
import { createInterpretationEnvelope, validateInterpretationEnvelope, getGoogleWorkspaceJourneyContext, buildJourneyStateSnapshot } from '../src/lib/interpretationEnvelope.js';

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
    else if (String(url).includes('/calendar/v3/calendars/primary/events') && options.method === 'POST') payload = { id:'event-1', htmlLink:'https://calendar.google.com/event?eid=event-1' };
    else if (String(url).includes('/calendar/v3/calendars/primary/events/event-1')) payload = { id:'event-1', htmlLink:'https://calendar.google.com/event?eid=event-1' };
    else if (String(url).includes('/docs/v1/documents') && options.method === 'POST' && !String(url).includes(':batchUpdate')) payload = { documentId:'doc-1', title:'CV' };
    else if (String(url).includes('/docs/v1/documents/doc-1:batchUpdate')) payload = { replies:[] };
    else if (String(url).includes('/docs/v1/documents/doc-1')) payload = { documentId:'doc-1', title:'CV' };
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
    GOOGLE_TOKEN_ENCRYPTION_KEY:'a-secure-test-secret-with-more-than-32-characters',
    EXECUTION_DATA_ENCRYPTION_KEY:'another-secure-test-secret-with-more-than-32-characters'
  });
  assert.ok(runtime.googleOAuth);
  assert.deepEqual(runtime.registry.list(),[{
    provider:'google-workspace',domains:['email','calendar','documents']
  }]);
});

function whatsappEmailHarness() {
  const engine = Object.create(WhatsAppSessionEngine.prototype);
  engine.session = {};
  engine.onboardingEngine = { async getUserProfile() { return {}; } };
  engine.antiAbuse = { screenInboundMessage() { return { isBlocked:false }; } };
  engine.scamEngine = { maskOffPlatformContacts(value) { return value; } };
  engine.commerce = { async searchCatalog() { return []; } };
  engine.processHeavyweightRuleBookRequest = () => null;
  engine.employmentJourney = { async getPendingLeverQuestions() { return { success:false, pending:null }; } };
  engine.aiInterpreter = async (text, context = null) => {
    const message = String(text).trim();
    const contract = context?.activeJourney?.answerContract;
    if (contract?.type === 'choice') {
      const values = contract.values || [];
      const value = /^(yes|y|approve|send it)$/i.test(message) ? (values.includes('yes') ? 'yes' : values[0])
        : /^(no|n|cancel|stop)$/i.test(message) ? (values.includes('no') ? 'no' : values[values.length - 1])
        : /view/i.test(message) && values.includes('view') ? 'view'
        : /comment/i.test(message) && values.includes('comment') ? 'comment'
        : /edit/i.test(message) && values.includes('edit') ? 'edit'
        : null;
      if (value) return { ok:true, interpretation:{ tasks:[], active_journey_response:{ is_answer:true, evidence:text, answer_value:value } } };
    }
    if (contract?.type === 'free_text' || contract?.type === 'free_text_or_cancel') {
      const answerValue = contract.type === 'free_text_or_cancel' && /^(cancel|stop|no)$/i.test(message) ? 'cancel' : 'answer';
      return { ok:true, interpretation:{ tasks:[], active_journey_response:{ is_answer:true, evidence:text, answer_value:answerValue } } };
    }
    const operations = [
      [/^(show|list|open).*files.*folder/i,'DRIVE_LIST_FOLDER'],
      [/^(show|list|check|search|find).*drive|drive.*(search|file)/i,'DRIVE_SEARCH'],
      [/^(open|get|read).*drive file/i,'DRIVE_GET_FILE'],
      [/^(check|show|read|search).*inbox|gmail/i,'GMAIL_SEARCH'],
      [/^(open|read).*message/i,'GMAIL_GET_MESSAGE'],
      [/^(create|add|schedule).*calendar.*(event|appointment)|^(create|add|schedule).*event/i,'CALENDAR_CREATE'],
      [/calendar|upcoming events/i,'CALENDAR_LIST'],
      [/^(send|write|compose).*email/i,'EMAIL_SEND'],
      [/^(create|make).*document|google doc/i,'DOC_CREATE'],
      [/^(create|make|save).*file.*drive/i,'DRIVE_CREATE_FILE'],
      [/^(edit|update|replace).*file.*drive/i,'DRIVE_EDIT_FILE'],
      [/^(rename|change name).*file.*drive/i,'DRIVE_RENAME_FILE'],
      [/^(show|list|open).*files.*folder/i,'DRIVE_LIST_FOLDER'],
      [/^(create|make).*folder.*drive/i,'DRIVE_CREATE_FOLDER'],
      [/^(share|give access).*file.*drive/i,'DRIVE_SHARE_FILE'],
      [/^move.*file.*drive/i,'DRIVE_MOVE_FILE'],
      [/^(delete|trash|remove).*file.*drive/i,'DRIVE_DELETE_FILE']
    ];
    const match = operations.find(([pattern]) => pattern.test(message));
    if (match) {
      const entities = { operation:match[1] };
      if (match[1] === 'DRIVE_SEARCH') entities.query = message.replace(/^(?:search drive|find file|find document)\\s*/i,'').trim();
      if (match[1] === 'GMAIL_SEARCH' && /^search /i.test(message)) entities.query = message.replace(/^search (?:my )?(?:gmail|email|inbox)\\s*(?:for)?\\s*/i,'').trim();
      return { ok:true, interpretation:{ tasks:[{intent:'GOOGLE_WORKSPACE_ACTION',evidence:text,confidence:0.99,entities}], active_journey_response:{is_answer:false,evidence:'',answer_value:''} } };
    }
    const isNewRequest = /\\bjoke\\b/i.test(String(text));
    return { ok:true, interpretation:{ tasks:[{ intent:isNewRequest?'SMALL_TALK_GREETING':'OTHER', evidence:text, confidence:0.99 }], active_journey_response:{ is_answer:false, evidence:'', answer_value:'' } } };
  };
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
        return {subject:'Invoice',from:'accounts@example.com',to:'b@example.com',date:'Today',body:'Please review the invoice.',attachments:[]};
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


test('Google Workspace operations survive AI normalisation only as closed typed enums', () => {
  const good = normalizeInterpretation({
    language:'en',
    tasks:[{intent:'GOOGLE_WORKSPACE_ACTION',evidence:'please search my drive',confidence:0.99,entities:{operation:'DRIVE_SEARCH',query:'my drive'}}]
  },'please search my drive');
  assert.equal(good.tasks[0].entities.operation,'DRIVE_SEARCH');
  assert.equal(good.tasks[0].entities.query,'my drive');
  const freeTextAnswer = normalizeInterpretation({
    language:'en',tasks:[],
    active_journey_response:{is_answer:true,evidence:'Supplier meeting',answer_value:'answer'}
  },'Supplier meeting',{activeJourney:{type:'google_workspace_draft',answerContract:{type:'free_text'}}});
  assert.equal(freeTextAnswer.active_journey_response.is_answer,true);
  assert.equal(freeTextAnswer.active_journey_response.answer_value,'answer');
  const cancelAnswer = normalizeInterpretation({
    language:'en',tasks:[],
    active_journey_response:{is_answer:true,evidence:'stop this',answer_value:'cancel'}
  },'stop this',{activeJourney:{type:'google_workspace_draft',answerContract:{type:'free_text_or_cancel'}}});
  assert.equal(cancelAnswer.active_journey_response.answer_value,'cancel');
  const bad = normalizeInterpretation({
    language:'en',
    tasks:[{intent:'GOOGLE_WORKSPACE_ACTION',evidence:'please search my drive',confidence:0.99,entities:{operation:'DELETE_ALL_FILES'}}]
  },'please search my drive');
  assert.equal(bad.tasks[0].entities.operation,undefined);
});

test('Google Workspace continuation requires a whole-message AI answer and a versioned current draft', async () => {
  const session = { workspaceDraft:{kind:'calendar',step:'title',accountEmail:'b@example.com'} };
  const context = getGoogleWorkspaceJourneyContext(session);
  assert.equal(context.type,'google_workspace_draft');
  assert.equal(context.step,'title');
  const roleContext = getGoogleWorkspaceJourneyContext({driveManagementDraft:{mode:'share',step:'role'}});
  assert.deepEqual(roleContext.answerContract.values,['view','comment','edit','cancel']);
  assert.equal(getGoogleWorkspaceJourneyContext({driveFileResults:{files:[{id:'d1'}]},gmailInboxResults:{messages:[{id:'m1'}]}}),null);
  const snapshotA = buildJourneyStateSnapshot(session);
  const snapshotB = buildJourneyStateSnapshot({...session,workspaceDraft:{...session.workspaceDraft,step:'start'}});
  assert.notDeepEqual(snapshotA,snapshotB);
  const stateVersion = 'test-version';
  const result = createInterpretationEnvelope({
    interpretationResult:{ok:true,interpretation:{tasks:[],active_journey_response:{is_answer:true,evidence:'Supplier meeting',answer_value:'answer'}}},
    messageId:'message-1',actorId:'27820000000',rawText:'Supplier meeting',
    stateVersion,activeJourneyType:'google_workspace_draft',allowedIntents:['GOOGLE_WORKSPACE_ACTION']
  });
  assert.equal(result.ok,true);
  assert.equal(result.envelope.activeJourneyResponse.isAnswer,true);
  assert.equal(result.envelope.activeJourneyResponse.answerValue,'answer');
  assert.equal(result.envelope.activeJourneyType,'google_workspace_draft');
  assert.equal(validateInterpretationEnvelope(result.envelope,{
    actorId:'27820000000',messageId:'message-1',allowedIntents:['GOOGLE_WORKSPACE_ACTION'],stateVersion
  }).ok,true);
  assert.equal(validateInterpretationEnvelope(result.envelope,{
    actorId:'27820000000',messageId:'message-1',allowedIntents:['GOOGLE_WORKSPACE_ACTION'],stateVersion:'stale-version'
  }).ok,false);
  assert.equal(validateInterpretationEnvelope(result.envelope,{
    actorId:'27820000000',messageId:'message-1',allowedIntents:['GOOGLE_WORKSPACE_ACTION'],stateVersion,activeJourneyType:'google_drive_management'
  }).ok,false);
});

 

test('A Google Workspace draft can continue while an older execution preview stays parked', async () => {
  const { engine, calls } = whatsappEmailHarness();
  engine.session.pendingUniversalExecution = {id:'parked-execution',previewVersion:7,service:'Google Docs',action:'create document'};
  engine.session.workspaceDraft = {kind:'calendar',step:'title',accountEmail:'b@example.com'};
  const result = await engine.handleIncomingMessage('27820000000','Supplier meeting');
  assert.match(result.text,/When does it start/);
  assert.equal(engine.session.workspaceDraft.title,'Supplier meeting');
  assert.equal(engine.session.pendingUniversalExecution.id,'parked-execution');
  assert.equal(calls.execute,0);
});


test('A Google Docs answer cannot be consumed as a stale Drive file selection', async () => {
  const { engine, calls } = whatsappEmailHarness();
  engine.session.workspaceDraft = {kind:'calendar',step:'title',accountEmail:'b@example.com'};
  engine.session.driveFileResults = {email:'b@example.com',files:[{id:'drive-1',name:'Old result.txt'}]};
  const result = await engine.handleIncomingMessage('27820000000','1');
  assert.match(result.text,/When does it start/);
  assert.equal(engine.session.workspaceDraft.title,'1');
  assert.equal(calls.driveReadArgs,undefined);
});


test('Google Workspace incidental mentions do not create an operation contract', async () => {
  const { engine, calls } = whatsappEmailHarness();
  engine.aiInterpreter = async text => ({ok:true,interpretation:{
    tasks:[{intent:'SMALL_TALK_GREETING',evidence:text,confidence:0.99,entities:{}}],
    active_journey_response:{is_answer:false,evidence:'',answer_value:''}
  }});
  const result = await engine.handleIncomingMessage('27820000000','Tell me a joke about Google Drive');
  assert.equal(calls.driveSearchArgs,undefined);
  assert.equal(calls.execute,0);
  assert.ok(result.text);
});

test('WhatsApp Drive folder creation requires explicit approval', async () => {
  const { engine, calls } = whatsappEmailHarness();
  const start = await engine.handleIncomingMessage('27820000000','create a folder in my Google Drive');
  assert.match(start.text,/What should the new folder be called/);
  const preview = await engine.handleIncomingMessage('27820000000','Client Contracts');
  assert.match(preview.text,/folder preview — not created/);
  assert.match(preview.text,/Client Contracts/);
  assert.equal(calls.preparedInput.action,'drive.createFolder');
  assert.equal(calls.preparedInput.input.name,'Client Contracts');
  assert.equal(calls.execute,0);
  const approved = await engine.handleIncomingMessage('27820000000','YES');
  assert.match(approved.text,/Google Drive confirms/);
  assert.equal(calls.execute,1);
});

test('WhatsApp can browse files inside a selected Drive folder read-only', async () => {
  const { engine, calls } = whatsappEmailHarness();
  const start = await engine.handleIncomingMessage('27820000000','show files in a folder in my Google Drive');
  assert.match(start.text,/Which Drive folder should I open/);
  const matches = await engine.handleIncomingMessage('27820000000','Client Contracts');
  assert.match(matches.text,/Choose the folder to open/);
  const files = await engine.handleIncomingMessage('27820000000','1');
  assert.match(files.text,/Files in Client Contracts/);
  assert.match(files.text,/Project proposal/);
  assert.equal(calls.driveFolderSearchArgs.query,'Client Contracts');
  assert.equal(calls.driveSearchArgs.folderId,'folder-1');
  assert.equal(calls.execute,0);
});

test('WhatsApp Drive search lists professional files and retrieves a selected file read-only', async () => {
  const { engine, calls } = whatsappEmailHarness();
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

test('WhatsApp Drive file creation requires an exact preview and explicit approval', async () => {
  const { engine, calls } = whatsappEmailHarness();
  const start = await engine.handleIncomingMessage('27820000000','create file in my Google Drive');
  assert.match(start.text,/What should the file be called/);
  const named = await engine.handleIncomingMessage('27820000000','Quarterly plan.txt');
  assert.match(named.text,/Send the exact text/);
  const preview = await engine.handleIncomingMessage('27820000000','Targets: 10 new clients by March.');
  assert.match(preview.text,/not created/);
  assert.match(preview.text,/Quarterly plan.txt/);
  assert.equal(calls.preparedInput.action,'drive.create');
  assert.equal(calls.preparedInput.input.content,'Targets: 10 new clients by March.');
  assert.equal(calls.execute,0);
  const approved = await engine.handleIncomingMessage('27820000000','YES');
  assert.match(approved.text,/Google Drive confirms/);
  assert.equal(calls.execute,1);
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

test('D1 execution store refuses to start without a strong encryption secret', () => {
  assert.throws(() => new D1ExecutionStore({prepare(){}},'short'),/encryption key is required/i);
});


test('WhatsApp Drive rename requires file selection, exact preview and explicit approval', async () => {
  const { engine, calls } = whatsappEmailHarness();
  const start = await engine.handleIncomingMessage('27820000000','rename a file in my Google Drive');
  assert.match(start.text,/Which Drive file should I rename/);
  const results = await engine.handleIncomingMessage('27820000000','Project proposal');
  assert.match(results.text,/Which file should I rename/);
  assert.match(results.text,/Project proposal/);
  const selected = await engine.handleIncomingMessage('27820000000','1');
  assert.match(selected.text,/What should the new file name be/);
  const preview = await engine.handleIncomingMessage('27820000000','Final proposal.docx');
  assert.match(preview.text,/rename preview — not changed/);
  assert.match(preview.text,/Final proposal.docx/);
  assert.equal(calls.preparedInput.action,'drive.rename');
  assert.equal(calls.preparedInput.input.fileId,'drive-1');
  assert.equal(calls.preparedInput.input.name,'Final proposal.docx');
  assert.equal(calls.execute,0);
  const approved = await engine.handleIncomingMessage('27820000000','YES');
  assert.match(approved.text,/Google Drive confirms/);
  assert.equal(calls.execute,1);
});

test('WhatsApp Drive rename can be cancelled before approval without changing Drive', async () => {
  const { engine, calls } = whatsappEmailHarness();
  await engine.handleIncomingMessage('27820000000','rename a file in my Google Drive');
  await engine.handleIncomingMessage('27820000000','Project proposal');
  await engine.handleIncomingMessage('27820000000','1');
  const cancelled = await engine.handleIncomingMessage('27820000000','CANCEL');
  assert.match(cancelled.text,/cancelled/i);
  assert.equal(calls.execute,0);
});


test('WhatsApp Drive text editing reads the original and requires approval before replacing it', async () => {
  const { engine, calls } = whatsappEmailHarness();
  engine.universalExecution.googleOAuth.getDriveFile = async ({fileId}) => ({
    id:fileId,name:'Notes.txt',mimeType:'text/plain',content:'Original notes',
    webViewLink:'https://drive.google.com/file/d/drive-1/view'
  });
  const start = await engine.handleIncomingMessage('27820000000','edit a file in my Google Drive');
  assert.match(start.text,/Which Drive text file should I edit/);
  const results = await engine.handleIncomingMessage('27820000000','Notes');
  assert.match(results.text,/Which file should I edit/);
  const selected = await engine.handleIncomingMessage('27820000000','1');
  assert.match(selected.text,/Send the complete replacement text/);
  const preview = await engine.handleIncomingMessage('27820000000','Updated notes with the new plan.');
  assert.match(preview.text,/edit preview — not saved/);
  assert.match(preview.text,/replaces the entire existing file/);
  assert.equal(calls.preparedInput.action,'drive.update');
  assert.equal(calls.preparedInput.input.fileId,'drive-1');
  assert.equal(calls.preparedInput.input.content,'Updated notes with the new plan.');
  assert.equal(calls.execute,0);
  const approved = await engine.handleIncomingMessage('27820000000','YES');
  assert.match(approved.text,/Google Drive confirms/);
  assert.equal(calls.execute,1);
});

test('WhatsApp Drive editing refuses unsupported non-text files without preparing a write', async () => {
  const { engine, calls } = whatsappEmailHarness();
  const result = await engine.handleIncomingMessage('27820000000','edit a file in my Google Drive');
  await engine.handleIncomingMessage('27820000000','Project proposal');
  const selected = await engine.handleIncomingMessage('27820000000','1');
  assert.match(selected.text,/only replace content safely in readable text files/i);
  assert.equal(calls.prepare,0);
  assert.equal(calls.execute,0);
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


test('a new AI-interpreted request does not approve or erase a pending Google preview', async () => {
  const { engine, calls } = whatsappEmailHarness();
  await engine.handleIncomingMessage('27820000000','send an email');
  await engine.handleIncomingMessage('27820000000','sales@example.com');
  await engine.handleIncomingMessage('27820000000','Partnership enquiry');
  await engine.handleIncomingMessage('27820000000','Hello from mrAI.');
  const pendingBefore = { ...engine.session.pendingUniversalExecution };
  const result = await engine.handleIncomingMessage('27820000000','tell me a joke');
  assert.ok(result.text);
  assert.equal(calls.execute,0);
  assert.equal(engine.session.pendingUniversalExecution.id,pendingBefore.id);
  assert.equal(engine.session.pendingUniversalExecution.previewVersion,pendingBefore.previewVersion);
  assert.doesNotMatch(result.text,/awaiting approval/i);
});
