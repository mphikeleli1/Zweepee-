import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonalMemoryStore } from '../src/memory/personalMemoryStore.js';
const SECRET='test-personal-memory-secret-at-least-32-characters';
function fixture(){const consents=new Map(),rows=new Map();const db={prepare(sql){return{bind(...a){return{
async run(){if(sql.startsWith('INSERT INTO mrai_memory_consents')){consents.set(a[0]+':'+a[1],{revoked_at:null});return{meta:{changes:1}};}if(sql.startsWith('UPDATE mrai_memory_consents')){const c=consents.get(a[1]+':'+a[2]);if(c)c.revoked_at=a[0];return{meta:{changes:c?1:0}};}if(sql.startsWith('INSERT INTO mrai_personal_memories')){rows.set(a[0]+':'+a[1],{owner_key:a[0],memory_id:a[1],payload_ciphertext:a[2],updated_at:a[4]});return{meta:{changes:1}};}if(sql.startsWith('UPDATE mrai_personal_memories')){const r=rows.get(a[2]+':'+a[3]);if(!r)return{meta:{changes:0}};r.payload_ciphertext=a[0];r.updated_at=a[1];return{meta:{changes:1}};}if(sql.startsWith('DELETE FROM mrai_personal_memories')){if(a.length===2)return{meta:{changes:rows.delete(a[0]+':'+a[1])?1:0}};let n=0;for(const[k,v]of rows)if(v.owner_key===a[0]){rows.delete(k);n++;}return{meta:{changes:n}};}throw Error(sql);},
async first(){if(sql.startsWith('SELECT revoked_at'))return consents.get(a[0]+':'+a[1])||null;if(sql.startsWith('SELECT payload_ciphertext'))return rows.get(a[0]+':'+a[1])||null;return null;},
async all(){return{results:[...rows.values()].filter(x=>x.owner_key===a[0]).sort((x,y)=>y.updated_at-x.updated_at).slice(0,a[1])};}
};}};}};return{db,rows};}
test('memory requires consent, encrypts facts and isolates owners',async()=>{const f=fixture(),s=createPersonalMemoryStore({db:f.db,encryptionSecret:SECRET,uuid:()=> 'm1',now:()=>100});const fact={category:'HOME',statement:'Moved into a new apartment',sourceType:'WHATSAPP_MESSAGE'};assert.deepEqual(await s.remember('A',fact),{ok:false,code:'CONSENT_REQUIRED'});await s.grantConsent('A');const saved=await s.remember('A',fact);assert.equal(saved.ok,true);const row=[...f.rows.values()][0];assert.match(row.payload_ciphertext,/^mem:v1:/);assert.equal(row.payload_ciphertext.includes('new apartment'),false);assert.equal((await s.list('B')).length,0);assert.equal((await s.list('A'))[0].statement,fact.statement);});
test('revoking consent blocks reads and writes; forget all deletes records and revokes',async()=>{const f=fixture(),s=createPersonalMemoryStore({db:f.db,encryptionSecret:SECRET,uuid:()=> 'm1'});await s.grantConsent('A');await s.remember('A',{category:'PURCHASE',statement:'Bought a fridge',sourceType:'USER_CORRECTION'});await s.revokeConsent('A');assert.deepEqual(await s.list('A'),[]);assert.deepEqual(await s.remember('A',{category:'HOME',statement:'Moved',sourceType:'WHATSAPP_MESSAGE'}),{ok:false,code:'CONSENT_REQUIRED'});await s.forgetAll('A');assert.equal(f.rows.size,0);});
test('invalid facts and weak keys are rejected',async()=>{const f=fixture();assert.throws(()=>createPersonalMemoryStore({db:f.db,encryptionSecret:'short'}),/MRAI_MEMORY_KEY_REQUIRED/);const s=createPersonalMemoryStore({db:f.db,encryptionSecret:SECRET});assert.deepEqual(await s.remember('A',{category:'',statement:'x',sourceType:'WHATSAPP_MESSAGE'}),{ok:false,code:'FACT_INVALID'});});

test('system-verified purchases are labelled correctly and users can correct their own memory',async()=>{
 const f=fixture(),s=createPersonalMemoryStore({db:f.db,encryptionSecret:SECRET,uuid:()=> 'verified-1',now:()=>200});
 await s.grantConsent('A');
 const saved=await s.remember('A',{category:'PURCHASE',statement:'Paid order at McDonald’s: Big Mac Meal.',sourceType:'CONNECTED_SERVICE',sourceRef:'order-123',status:'SYSTEM_VERIFIED'});
 assert.equal(saved.memory.status,'SYSTEM_VERIFIED');
 const duplicate=await s.remember('A',{category:'PURCHASE',statement:'Paid order at McDonald’s: Big Mac Meal.',sourceType:'CONNECTED_SERVICE',sourceRef:'order-123',status:'SYSTEM_VERIFIED'});
 assert.equal(duplicate.duplicate,true);
 assert.equal(f.rows.size,1);
 const corrected=await s.correct('A',saved.memory.memoryId,{statement:'Paid order at McDonald’s: Big Mac Meal and coffee.'});
 assert.equal(corrected.ok,true);
 assert.equal(corrected.memory.status,'USER_CONFIRMED');
 assert.equal((await s.list('A'))[0].statement,'Paid order at McDonald’s: Big Mac Meal and coffee.');
});


test('structured economic evidence is encrypted with the rest of the personal memory payload',async()=>{
 const f=fixture(),s=createPersonalMemoryStore({db:f.db,encryptionSecret:SECRET,uuid:()=> 'economic-1',now:()=>300});
 await s.grantConsent('A');
 const event={eventType:'RENT_PAYMENT',amountMinor:650000,currency:'ZAR',occurredAt:300,dueAt:300,paidAt:300,evidenceStatus:'PROVIDER_CONFIRMED'};
 const saved=await s.remember('A',{category:'economic_activity',statement:'Rent payment: ZAR 6500.00',sourceType:'CONNECTED_SERVICE',status:'SYSTEM_VERIFIED',attributes:{economicEvent:event}});
 assert.equal(saved.ok,true);
 const row=[...f.rows.values()][0];
 assert.equal(row.payload_ciphertext.includes('RENT_PAYMENT'),false);
 assert.equal((await s.list('A'))[0].attributes.economicEvent.eventType,'RENT_PAYMENT');
 assert.deepEqual(await s.remember('A',{category:'x',statement:'x',sourceType:'WHATSAPP_MESSAGE',attributes:{tooMuch:'x'.repeat(5000)}}),{ok:false,code:'ATTRIBUTES_INVALID'});
});
