import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimWhatsAppInboundAction,
  completeWhatsAppInboundAction,
  markWhatsAppInboundActionUncertain,
  createInboundActionTrackedTransport, isInboundEventReplaySafe
} from '../src/whatsapp/inboundActionLedger.js';

function fakeDb() {
  const rows = new Map();
  return {
    rows,
    prepare(sql) {
      return { bind(...args) {
        return {
          async run() {
            if (sql.includes('INSERT OR IGNORE INTO whatsapp_inbound_actions')) {
              const [provider,messageId,actionKey,actionType,requestHash,token,createdAt,updatedAt] = args;
              const key = [provider,messageId,actionKey].join(':');
              if (rows.has(key)) return { meta: { changes: 0 } };
              rows.set(key,{provider,messageId,actionKey,action_type:actionType,request_hash:requestHash,status:'PROCESSING',token,created_at:createdAt,updated_at:updatedAt});
              return { meta: { changes: 1 } };
            }
            if (sql.includes("SET status='COMPLETED'")) {
              const [providerReference,completedAt,updatedAt,provider,messageId,actionKey,token] = args;
              const row=rows.get([provider,messageId,actionKey].join(':'));
              if (!row || row.status!=='PROCESSING' || row.token!==token) return {meta:{changes:0}};
              Object.assign(row,{status:'COMPLETED',token:null,provider_reference:providerReference,completed_at:completedAt,updated_at:updatedAt});
              return {meta:{changes:1}};
            }
            if (sql.includes("SET status='UNCERTAIN'")) {
              const [errorCode,updatedAt,provider,messageId,actionKey,token] = args;
              const row=rows.get([provider,messageId,actionKey].join(':'));
              if (!row || row.status!=='PROCESSING' || row.token!==token) return {meta:{changes:0}};
              Object.assign(row,{status:'UNCERTAIN',token:null,error_code:errorCode,updated_at:updatedAt});
              return {meta:{changes:1}};
            }
            throw new Error('Unexpected SQL: '+sql);
          },
          async first() {
            const [provider,messageId,actionKey]=args;
            return rows.get([provider,messageId,actionKey].join(':')) || null;
          }
        };
      }};
    }
  };
}

test('action claim is unique and completed actions are not executed twice', async () => {
  const db=fakeDb();
  const first=await claimWhatsAppInboundAction(db,'GREEN_API','m1','send-1','WHATSAPP_SEND','same request');
  assert.equal(first.claimed,true);
  await completeWhatsAppInboundAction(db,'GREEN_API','m1','send-1',first.token,'provider-message-1');
  const duplicate=await claimWhatsAppInboundAction(db,'GREEN_API','m1','send-1','WHATSAPP_SEND','same request');
  assert.equal(duplicate.claimed,false);
  assert.equal(duplicate.completed,true);
  assert.equal(duplicate.providerReference,'provider-message-1');
});

test('ambiguous action outcome is quarantined and cannot be reclaimed', async () => {
  const db=fakeDb();
  const first=await claimWhatsAppInboundAction(db,'GREEN_API','m1','send-1','WHATSAPP_SEND','same request');
  await markWhatsAppInboundActionUncertain(db,'GREEN_API','m1','send-1',first.token,'network timeout');
  await assert.rejects(
    () => claimWhatsAppInboundAction(db,'GREEN_API','m1','send-1','WHATSAPP_SEND','same request'),
    /WHATSAPP_ACTION_REQUIRES_RECONCILIATION/
  );
});

test('same action identity cannot be reused with changed content', async () => {
  const db=fakeDb();
  await claimWhatsAppInboundAction(db,'GREEN_API','m1','send-1','WHATSAPP_SEND','original');
  await assert.rejects(
    () => claimWhatsAppInboundAction(db,'GREEN_API','m1','send-1','WHATSAPP_SEND','changed'),
    /WHATSAPP_ACTION_IDENTITY_CONFLICT/
  );
});

test('tracked transport records a successful send and suppresses duplicate execution', async () => {
  const db=fakeDb();
  let sends=0;
  const adapter={async sendMessage(){sends++;return {success:true,messageId:'out-1'};}};
  const tracked=createInboundActionTrackedTransport(adapter,db,'GREEN_API','m1');
  const first=await tracked.sendMessage('+27123456789',{text:'Order received'});
  const replay=createInboundActionTrackedTransport(adapter,db,'GREEN_API','m1');
  const second=await replay.sendMessage('+27123456789',{text:'Order received'});
  assert.equal(first.messageId,'out-1');
  assert.equal(second.duplicate,true);
  assert.equal(sends,1);
});

test('tracked transport marks a failed provider call uncertain and refuses resend', async () => {
  const db=fakeDb();
  let sends=0;
  const adapter={async sendMessage(){sends++;throw new Error('timeout');}};
  const tracked=createInboundActionTrackedTransport(adapter,db,'GREEN_API','m1');
  await assert.rejects(()=>tracked.sendMessage('+27123456789',{text:'Order received'}),/timeout/);
  const retry=createInboundActionTrackedTransport(adapter,db,'GREEN_API','m1');
  await assert.rejects(()=>retry.sendMessage('+27123456789',{text:'Order received'}),/WHATSAPP_ACTION_REQUIRES_RECONCILIATION/);
  assert.equal(sends,1);
});

test('whole inbound event replay is allowed only with zero recorded side effects', () => {
  assert.equal(isInboundEventReplaySafe(0), true);
  assert.equal(isInboundEventReplaySafe(1), false);
  assert.equal(isInboundEventReplaySafe(4), false);
  assert.equal(isInboundEventReplaySafe(-1), false);
  assert.equal(isInboundEventReplaySafe(undefined), false);
  assert.equal(isInboundEventReplaySafe(NaN), false);
});
