import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectApplicationService, redactProjectForRead } from '../src/core/projects/d1ProjectApplicationService.js';

const KEY = 'test-only-project-application-encryption-key';

test('project application service requires a trusted workspace authority resolver', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  assert.throws(() => createD1ProjectApplicationService({
    db,
    encryptionSecret: KEY
  }), /trusted workspace authority resolver/);
});

test('project application service rejects invalid input before reading project state', async () => {
  let reads = 0;
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async first() { reads += 1; return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    batch() { return Promise.resolve([]); }
  };
  const service = createD1ProjectApplicationService({
    db,
    encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async () => null,
    now: () => 100
  });
  const result = await service.applyCommand({ actorId: 'actor-1', projectId: '', command: {} });
  assert.deepEqual(result, { ok: false, code: 'PROJECT_APPLICATION_INPUT_INVALID' });
  assert.equal(reads, 0);
});

test('project application service does not expose or mutate a project that cannot be found', async () => {
  let resolverCalls = 0;
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async first() { return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    batch() { return Promise.resolve([]); }
  };
  const service = createD1ProjectApplicationService({
    db,
    encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async () => {
      resolverCalls += 1;
      return null;
    },
    now: () => 100
  });
  const result = await service.applyCommand({
    actorId: 'actor-1',
    projectId: 'project-1',
    command: { commandId: 'command-1', expectedVersion: 1, type: 'PROJECT_ACTIVATE' }
  });
  assert.deepEqual(result, { ok: false, code: 'PROJECT_NOT_FOUND' });
  assert.equal(resolverCalls, 0);
});


import { createProjectRecord } from '../src/core/projects/projectDomain.js';
import { encryptCoreRecord } from '../src/core/persistence/encryptedRecord.js';

test('project application service fails closed when organisation authority is not granted', async () => {
  const project = createProjectRecord({
    projectId: 'project-1',
    workspaceId: 'workspace-1',
    ownerActorId: 'owner-1',
    profileId: 'construction_project_practice',
    name: 'Build a clinic',
    objective: 'Coordinate the clinic construction',
    now: 100
  }).project;
  const encrypted = await encryptCoreRecord(project, KEY, {
    table: 'core_v2_projects',
    actorId: project.ownerActorId,
    recordId: project.projectId,
    version: project.version,
    status: project.status
  });
  const row = {
    project_id: project.projectId,
    workspace_id: project.workspaceId,
    owner_actor_id: project.ownerActorId,
    status: project.status,
    version: project.version,
    record_json: encrypted,
    created_at: project.createdAt,
    updated_at: project.updatedAt
  };
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              calls.push({ sql, values });
              return sql.includes('FROM core_v2_projects') ? row : null;
            },
            async all() {
              calls.push({ sql, values });
              return { results: [] };
            },
            async run() {
              calls.push({ sql, values });
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    },
    async batch() { return []; }
  };
  const service = createD1ProjectApplicationService({
    db,
    encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async ({ actorId, workspaceId }) => ({
      actorId,
      workspaceId,
      organizationId: 'org-1',
      businessId: null
    }),
    now: () => 200
  });
  const result = await service.applyCommand({
    actorId: 'member-2',
    projectId: 'project-1',
    command: { commandId: 'activate-1', expectedVersion: 1, type: 'PROJECT_ACTIVATE' }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'PROJECT_ACCESS_NOT_AUTHORIZED');
  assert.equal(calls.some(call => /UPDATE core_v2_projects/.test(call.sql)), false);
});

test('available evidence registration rejects caller-supplied invalid identity before reading state', async()=>{
 let reads=0;
 const db={prepare(){return {bind(){return {async first(){reads++;return null;},async all(){return {results:[]};}};}}},batch(){return Promise.resolve([]);}};
 const service=createD1ProjectApplicationService({db,encryptionSecret:KEY,
   resolveWorkspaceAuthorityContext:async()=>null,now:()=>100});
 const result=await service.registerAvailableEvidence({actorId:'actor-1',projectId:'project-1',evidenceId:'',commandId:'cmd-1',title:'Report',kind:'REPORT'});
 assert.equal(result.code,'PROJECT_EVIDENCE_REGISTRATION_INPUT_INVALID');
 assert.equal(reads,0);
});
test('authorised project member can read the operational queue without evidence storage metadata', async () => {
  const project = createProjectRecord({
    projectId: 'project-queue', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
    profileId: 'construction_project_practice', name: 'Clinic project',
    objective: 'Coordinate delivery', now: 100
  }).project;
  project.workItems = [{
    workItemId: 'task-1', title: 'Prepare site report', type: 'TASK',
    status: 'IN_PROGRESS', priority: 'HIGH', ownerActorId: 'owner-1',
    dueAt: 150, dependsOn: []
  }];
  project.evidenceRecords = [{
    evidenceId: 'evidence-1', title: 'Restricted drawing', classification: 'RESTRICTED',
    storageRef: 'secret-r2-reference'
  }];
  const encrypted = await encryptCoreRecord(project, KEY, {
    table: 'core_v2_projects', actorId: project.ownerActorId,
    recordId: project.projectId, version: project.version, status: project.status
  });
  const row = {
    project_id: project.projectId, workspace_id: project.workspaceId,
    owner_actor_id: project.ownerActorId, status: project.status,
    version: project.version, record_json: encrypted,
    created_at: project.createdAt, updated_at: project.updatedAt
  };
  let canRead = false;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() { return sql.includes('FROM core_v2_projects') ? row : null; },
            async all() {
              return { results: sql.includes('FROM core_v2_authority_grants') && canRead
                ? [{ max_amount_minor: null, currency: null }] : [] };
            },
            async run() { return { meta: { changes: 0 } }; }
          };
        }
      };
    },
    async batch() { return []; }
  };
  const service = createD1ProjectApplicationService({
    db, encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async ({ actorId, workspaceId }) => ({
      actorId, workspaceId, organizationId: 'org-1', businessId: null
    }),
    now: () => 200
  });
  const ownerView = await service.readWorkQueue({ actorId: 'owner-1', projectId: 'project-queue' });
  assert.equal(ownerView.ok, true);
  const denied = await service.readWorkQueue({ actorId: 'team-member', projectId: 'project-queue' });
  assert.equal(denied.code, 'PROJECT_ACCESS_NOT_AUTHORIZED');
  canRead = true;
  const result = await service.readWorkQueue({ actorId: 'team-member', projectId: 'project-queue' });
  assert.equal(result.ok, true);
  assert.equal(result.project.name, 'Clinic project');
  assert.equal(result.queue.summary.open, 1);
  assert.equal(result.queue.items[0].workItemId, 'task-1');
  assert.equal(Object.hasOwn(result, 'evidenceRecords'), false);
  assert.equal(JSON.stringify(result).includes('secret-r2-reference'), false);
  const calendar = await service.readScheduleCalendar({
    actorId: 'team-member', projectId: 'project-queue', timeZone: 'Africa/Johannesburg'
  });
  assert.equal(calendar.ok, true);
  assert.equal(calendar.calendar.entries.length, 1);
  assert.equal(calendar.calendar.entries[0].workItemId, 'task-1');
  assert.equal(JSON.stringify(calendar).includes('secret-r2-reference'), false);
});

test('project reminders require explicit consent and the dedicated manage permission', async () => {
  const project = createProjectRecord({
    projectId: 'project-reminders', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
    profileId: 'construction_project_practice', name: 'Clinic project',
    objective: 'Coordinate delivery', now: 100
  }).project;
  const encrypted = await encryptCoreRecord(project, KEY, {
    table: 'core_v2_projects', actorId: project.ownerActorId,
    recordId: project.projectId, version: project.version, status: project.status
  });
  const row = {
    project_id: project.projectId, workspace_id: project.workspaceId,
    owner_actor_id: project.ownerActorId, status: project.status,
    version: project.version, record_json: encrypted,
    created_at: project.createdAt, updated_at: project.updatedAt
  };
  const allowedPermissions = new Set();
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() { return sql.includes('FROM core_v2_projects') ? row : null; },
            async all() {
              return { results: sql.includes('FROM core_v2_authority_grants') && allowedPermissions.has(values[2])
                ? [{ max_amount_minor: null, currency: null }] : [] };
            },
            async run() {
              writes.push({ sql, values });
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    },
    async batch() { return []; }
  };
  const service = createD1ProjectApplicationService({
    db, encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async ({ actorId, workspaceId }) => ({
      actorId, workspaceId, organizationId: 'org-1', businessId: null
    }),
    now: () => 200
  });
  const noConsent = await service.configureWorkReminders({
    actorId: 'team-member', projectId: 'project-reminders', enabled: true, consent: false
  });
  assert.equal(noConsent.code, 'PROJECT_REMINDER_CONSENT_REQUIRED');
  const denied = await service.configureWorkReminders({
    actorId: 'team-member', projectId: 'project-reminders', enabled: true, consent: true
  });
  assert.equal(denied.code, 'PROJECT_REMINDER_MANAGEMENT_NOT_AUTHORIZED');
  allowedPermissions.add('project.reminder.manage');
  const noReadAuthority = await service.configureWorkReminders({
    actorId: 'team-member', projectId: 'project-reminders', enabled: true, consent: true,
    receiveEscalations: true, timeZone: 'Africa/Johannesburg', leadTimesMs: [3600000, 0]
  });
  assert.equal(noReadAuthority.code, 'PROJECT_ESCALATION_READ_AUTHORITY_REQUIRED');
  allowedPermissions.add('project.read');
  const enabled = await service.configureWorkReminders({
    actorId: 'team-member', projectId: 'project-reminders', enabled: true, consent: true,
    receiveEscalations: true, timeZone: 'Africa/Johannesburg', leadTimesMs: [3600000, 0]
  });
  assert.equal(enabled.ok, true);
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.receiveEscalations, true);
  assert.equal(writes.some((write) => /INSERT INTO core_v2_project_reminder_preferences/.test(write.sql)), true);
  allowedPermissions.clear();
  const revoked = await service.configureWorkReminders({
    actorId: 'team-member', projectId: 'project-reminders', enabled: false, consent: false
  });
  assert.equal(revoked.ok, true);
  assert.equal(revoked.enabled, false);
  assert.equal(writes.some((write) => /SET state='CANCELLED'/.test(write.sql)), true);
  const ownerEnabled = await service.configureWorkReminders({
    actorId: 'owner-1', projectId: 'project-reminders', enabled: true, consent: true,
    receiveEscalations: true, timeZone: 'Africa/Johannesburg', leadTimesMs: [3600000, 0]
  });
  assert.equal(ownerEnabled.ok, true);
  assert.equal(ownerEnabled.receiveEscalations, true);
});

test('project reminder scheduler methods reject non-system actors', async () => {
  let reads = 0;
  const service = createD1ProjectApplicationService({
    db: { prepare() { return { bind() { return {
      async first() { reads += 1; return null; },
      async all() { return { results: [] }; },
      async run() { return { meta: { changes: 0 } }; }
    }; } }; }, batch() { return Promise.resolve([]); } },
    encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async () => null,
    systemActorId: 'system-actor',
    now: () => 100
  });
  const result = await service.reconcileProjectReminders({
    actorId: 'attacker', projectId: 'project-1'
  });
  assert.equal(result.code, 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED');
  assert.equal(reads, 0);
});

test('project work queue read rejects invalid identity before reading storage', async () => {
  let reads = 0;
  const db = {
    prepare() {
      return { bind() { return {
        async first() { reads += 1; return null; },
        async all() { return { results: [] }; }
      }; } };
    },
    batch() { return Promise.resolve([]); }
  };
  const service = createD1ProjectApplicationService({
    db, encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async () => null,
    now: () => 100
  });
  const result = await service.readWorkQueue({ actorId: '', projectId: 'project-1' });
  assert.equal(result.code, 'PROJECT_WORK_QUEUE_QUERY_INVALID');
  assert.equal(reads, 0);
});

test('project read projections never expose internal evidence storage references',()=>{
 const projected=redactProjectForRead({projectId:'project-1',evidenceRecords:[
   {evidenceId:'evidence-1',classification:'INTERNAL',storageRef:'ev:secret-ref',title:'Report'}
 ]});
 assert.equal(projected.evidenceRecords.length,1);
 assert.equal(Object.hasOwn(projected.evidenceRecords[0],'storageRef'),false);
});


test('evidence audit history rejects invalid scope and limits before reading project state',async()=>{
 let reads=0;
 const db={prepare(){return {bind(){return {async first(){reads++;return null;},async all(){return {results:[]};}};}}},batch(){return Promise.resolve([]);}};
 const service=createD1ProjectApplicationService({db,encryptionSecret:KEY,resolveWorkspaceAuthorityContext:async()=>null,now:()=>100});
 const invalid=await service.readEvidenceAudit({actorId:'actor-1',projectId:'project-1',evidenceId:'',limit:100});
 const excessive=await service.readEvidenceAudit({actorId:'actor-1',projectId:'project-1',evidenceId:'evidence-1',limit:501});
 assert.equal(invalid.code,'PROJECT_EVIDENCE_AUDIT_QUERY_INVALID');
 assert.equal(excessive.code,'PROJECT_EVIDENCE_AUDIT_QUERY_INVALID');
 assert.equal(reads,0);
});

test('evidence authorisation rejects unrecognised permissions before reading project state',async()=>{
 let reads=0;
 const db={prepare(){return {bind(){return {async first(){reads++;return null;},async all(){return {results:[]};}};}}},batch(){return Promise.resolve([]);}};
 const service=createD1ProjectApplicationService({db,encryptionSecret:KEY,resolveWorkspaceAuthorityContext:async()=>null,now:()=>100});
 const result=await service.authorizeEvidenceAction({actorId:'actor-1',workspaceId:'workspace-1',projectId:'project-1',permission:'organization.owner'});
 assert.equal(result,false);
 assert.equal(reads,0);
});

test('evidence authorisation rejects workspace mismatch without consulting authority',async()=>{
 let authorityLookups=0;
 const project = createProjectRecord({projectId:'project-1',workspaceId:'workspace-1',ownerActorId:'owner-1',profileId:'construction_project_practice',name:'Clinic',objective:'Build clinic',now:100}).project;
 const encrypted = await encryptCoreRecord(project,KEY,{table:'core_v2_projects',actorId:project.ownerActorId,recordId:project.projectId,version:project.version,status:project.status});
 const row={project_id:project.projectId,workspace_id:project.workspaceId,owner_actor_id:project.ownerActorId,status:project.status,version:project.version,record_json:encrypted,created_at:project.createdAt,updated_at:project.updatedAt};
 const db={prepare(sql){return {bind(){return {async first(){return sql.includes('FROM core_v2_projects')?row:null;},async all(){return {results:[]};},async run(){return {meta:{changes:1}};}};}}},batch:async()=>[]};
 const service=createD1ProjectApplicationService({db,encryptionSecret:KEY,resolveWorkspaceAuthorityContext:async()=>{authorityLookups++;return null;},now:()=>200});
 const result=await service.authorizeEvidenceAction({actorId:'owner-1',workspaceId:'workspace-other',projectId:'project-1',permission:'project.evidence.upload'});
 assert.equal(result,false);
 assert.equal(authorityLookups,0);
});
test('system evidence recovery authority is bound to the configured service actor',async()=>{
 let reads=0;
 const db={prepare(){return {bind(){return {async first(){reads++;return null;},async all(){return {results:[]};}};}}},batch:async()=>[]};
 const service=createD1ProjectApplicationService({db,encryptionSecret:KEY,resolveWorkspaceAuthorityContext:async()=>null,systemActorId:'mrai-system-evidence',now:()=>100});
 assert.equal(await service.authorizeEvidenceRecovery({actorId:'other-system',workspaceId:'workspace-1',projectId:'project-1',evidenceId:'evidence-1'}),false);
 assert.equal(reads,0);
 const denied=await service.finalizePendingEvidenceDeletion({actorId:'other-system',projectId:'project-1',evidenceId:'evidence-1'});
 assert.equal(denied.code,'PROJECT_EVIDENCE_RECOVERY_NOT_AUTHORIZED');
 assert.equal(reads,0);
});

test('evidence consistency inspection rejects invalid limits before reading project state',async()=>{
 let reads=0;
 const db={prepare(){return {bind(){return {async first(){reads++;return null;},async all(){return {results:[]};}};}}},batch:async()=>[]};
 const service=createD1ProjectApplicationService({db,encryptionSecret:KEY,resolveWorkspaceAuthorityContext:async()=>null,now:()=>100});
 const invalid=await service.inspectEvidenceConsistency({actorId:'actor-1',projectId:'project-1',limit:0});
 const excessive=await service.inspectEvidenceConsistency({actorId:'actor-1',projectId:'project-1',limit:201});
 assert.equal(invalid.code,'PROJECT_EVIDENCE_CONSISTENCY_QUERY_INVALID');
 assert.equal(excessive.code,'PROJECT_EVIDENCE_CONSISTENCY_QUERY_INVALID');
 assert.equal(reads,0);
});
test('evidence consistency inspection does not reveal whether another project exists',async()=>{
 let resolverCalls=0;
 const db={prepare(){return {bind(){return {async first(){return null;},async all(){return {results:[]};}};}}},batch:async()=>[]};
 const service=createD1ProjectApplicationService({db,encryptionSecret:KEY,resolveWorkspaceAuthorityContext:async()=>{resolverCalls++;return null;},now:()=>100});
 const result=await service.inspectEvidenceConsistency({actorId:'actor-1',projectId:'project-1'});
 assert.deepEqual(result,{ok:false,code:'PROJECT_NOT_FOUND'});
 assert.equal(resolverCalls,0);
});

test('reminder dispatch preflight re-reads the claimed row, current project and explicit consent', async () => {
  const project = createProjectRecord({
    projectId: 'project-delivery', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
    profileId: 'construction_project_practice', name: 'Clinic project',
    objective: 'Coordinate delivery', now: 50
  }).project;
  project.status = 'ACTIVE';
  project.workItems = [{
    workItemId: 'task-1', title: 'Prepare report', type: 'TASK',
    status: 'IN_PROGRESS', priority: 'NORMAL', ownerActorId: 'owner-1',
    dueAt: 1000, dependsOn: []
  }];
  const encrypted = await encryptCoreRecord(project, KEY, {
    table: 'core_v2_projects', actorId: project.ownerActorId,
    recordId: project.projectId, version: project.version, status: project.status
  });
  const projectRow = {
    project_id: project.projectId, workspace_id: project.workspaceId,
    owner_actor_id: project.ownerActorId, status: project.status,
    version: project.version, record_json: encrypted,
    created_at: project.createdAt, updated_at: project.updatedAt
  };
  const claimed = {
    dedupe_key: 'project-delivery|task-1|owner-1|1000|900',
    project_id: 'project-delivery', workspace_id: 'workspace-1',
    work_item_id: 'task-1', recipient_actor_id: 'owner-1',
    reminder_kind: 'LEAD_TIME', due_at: 1000, scheduled_at: 100, state: 'CLAIMED'
  };
  const preference = {
    project_id: 'project-delivery', actor_id: 'owner-1', enabled: 1,
    receive_escalations: 0, channel: 'WHATSAPP', time_zone: 'Africa/Johannesburg',
    lead_times_json: '[900]', consented_at: 50, revoked_at: null, updated_at: 50
  };
  let preferencesEnabled = true;
  let claimedState = 'CLAIMED';
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.includes('FROM core_v2_projects')) return projectRow;
              if (sql.includes('FROM core_v2_project_reminder_outbox')) {
                return claimedState === 'CLAIMED' ? claimed : null;
              }
              return null;
            },
            async all() {
              if (sql.includes('FROM core_v2_project_reminder_preferences')) {
                return { results: preferencesEnabled ? [preference] : [] };
              }
              return { results: [] };
            },
            async run() { return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch() { return []; }
  };
  const service = createD1ProjectApplicationService({
    db, encryptionSecret: KEY, systemActorId: 'system-actor',
    resolveWorkspaceAuthorityContext: async () => null, now: () => 200
  });
  const reminder = {
    dedupeKey: claimed.dedupe_key, projectId: claimed.project_id,
    workspaceId: claimed.workspace_id, workItemId: claimed.work_item_id,
    recipientActorId: claimed.recipient_actor_id, reminderKind: claimed.reminder_kind,
    dueAt: claimed.due_at, scheduledAt: claimed.scheduled_at
  };
  const valid = await service.validateProjectReminderBeforeDispatch({
    actorId: 'system-actor', reminder
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.preference.actorId, 'owner-1');

  preferencesEnabled = false;
  const revoked = await service.validateProjectReminderBeforeDispatch({
    actorId: 'system-actor', reminder
  });
  assert.equal(revoked.code, 'PROJECT_REMINDER_CONSENT_REVOKED');

  preferencesEnabled = true;
  claimedState = 'PENDING';
  const noLongerClaimed = await service.validateProjectReminderBeforeDispatch({
    actorId: 'system-actor', reminder
  });
  assert.equal(noLongerClaimed.code, 'PROJECT_REMINDER_CLAIM_CHANGED');

  const denied = await service.validateProjectReminderBeforeDispatch({
    actorId: 'attacker', reminder
  });
  assert.equal(denied.code, 'PROJECT_REMINDER_SYSTEM_AUTHORITY_REQUIRED');
});

test('project WhatsApp link invitations are limited to project actors and delegated managers', async () => {
  const project = createProjectRecord({
    projectId: 'project-link', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
    profileId: 'construction_project_practice', name: 'Clinic project',
    objective: 'Coordinate delivery', now: 100
  }).project;
  project.workItems = [{
    workItemId: 'task-link', title: 'Prepare report', type: 'TASK',
    status: 'IN_PROGRESS', priority: 'NORMAL', ownerActorId: 'member-1',
    dueAt: 1000, dependsOn: []
  }];
  const encrypted = await encryptCoreRecord(project, KEY, {
    table: 'core_v2_projects', actorId: project.ownerActorId,
    recordId: project.projectId, version: project.version, status: project.status
  });
  const projectRow = {
    project_id: project.projectId, workspace_id: project.workspaceId,
    owner_actor_id: project.ownerActorId, status: project.status,
    version: project.version, record_json: encrypted,
    created_at: project.createdAt, updated_at: project.updatedAt
  };
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() {
              calls.push({ kind: 'first', sql, values });
              return sql.includes('FROM core_v2_projects') ? projectRow : null;
            },
            async all() {
              calls.push({ kind: 'all', sql, values });
              return { results: [] };
            },
            async run() {
              calls.push({ kind: 'run', sql, values });
              return { meta: { changes: sql.includes('INSERT INTO core_v2_whatsapp_actor_link_invitations') ? 1 : 0 } };
            }
          };
        }
      };
    },
    async batch(statements) {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    }
  };
  const service = createD1ProjectApplicationService({
    db, encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async ({ actorId, workspaceId }) => ({
      actorId, workspaceId, organizationId: 'org-1', businessId: null
    }),
    now: () => 200
  });

  const issued = await service.createProjectWhatsAppLinkInvitation({
    actorId: 'owner-1', projectId: 'project-link', targetActorId: 'member-1'
  });
  assert.equal(issued.ok, true);
  assert.match(issued.code, /^[A-F0-9]{24}$/);
  assert.equal(issued.delivery, 'INVITER_MUST_SHARE_CODE_PRIVATELY');

  const unrelated = await service.createProjectWhatsAppLinkInvitation({
    actorId: 'owner-1', projectId: 'project-link', targetActorId: 'unrelated-actor'
  });
  assert.equal(unrelated.code, 'WHATSAPP_LINK_TARGET_NOT_ON_PROJECT');

  const unauthorized = await service.createProjectWhatsAppLinkInvitation({
    actorId: 'member-1', projectId: 'project-link', targetActorId: 'owner-1'
  });
  assert.equal(unauthorized.code, 'PROJECT_REMINDER_MANAGEMENT_NOT_AUTHORIZED');
  assert.equal(calls.some(call => call.kind === 'run' &&
    call.sql.includes('INSERT INTO core_v2_whatsapp_actor_link_invitations') &&
    call.values.includes('unrelated-actor')), false);
});


test('project command preview validates live grants and domain state without writing', async () => {
  const project = createProjectRecord({
    projectId: 'project-preview', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
    profileId: 'construction_project_practice', name: 'Clinic project',
    objective: 'Coordinate delivery', now: 100
  }).project;
  const encrypted = await encryptCoreRecord(project, KEY, {
    table: 'core_v2_projects', actorId: project.ownerActorId,
    recordId: project.projectId, version: project.version, status: project.status
  });
  const row = {
    project_id: project.projectId, workspace_id: project.workspaceId,
    owner_actor_id: project.ownerActorId, status: project.status,
    version: project.version, record_json: encrypted,
    created_at: project.createdAt, updated_at: project.updatedAt
  };
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() { return sql.includes('FROM core_v2_projects') ? row : null; },
            async all() { return { results: [{ max_amount_minor: null, currency: null }] }; },
            async run() { writes.push(sql); return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch() { writes.push('BATCH'); return []; }
  };
  const service = createD1ProjectApplicationService({
    db, encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async ({ actorId, workspaceId }) => ({
      actorId, workspaceId, organizationId: 'org-1', businessId: null
    }),
    now: () => 200
  });
  const preview = await service.previewCommand({
    actorId: 'owner-1', projectId: 'project-preview',
    command: {
      commandId: 'preview-command', expectedVersion: 999, type: 'WORK_ITEM_CREATE',
      workItem: { workItemId: 'work-1', type: 'TASK', title: 'Inspect the site' }
    }
  });
  assert.equal(preview.ok, true);
  assert.equal(preview.command.expectedVersion, 1,
    'the service, not the caller, binds the command to the current version');
  assert.equal(preview.project.version, 1);
  assert.equal(preview.preview.resultingVersion, 2);
  assert.equal(writes.length, 0, 'preview must not write the project, approvals or other state');

  const invalid = await service.previewCommand({
    actorId: 'owner-1', projectId: 'project-preview',
    command: { commandId: 'invalid-command', type: 'WORK_ITEM_CREATE', workItem: { title: '' } }
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'PROJECT_WORK_ITEM_INVALID');
  assert.equal(writes.length, 0);
});
