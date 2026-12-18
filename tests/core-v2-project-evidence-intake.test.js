import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectEvidenceIntake } from '../src/core/projects/projectEvidenceIntake.js';

async function hashBytes(bytes) {
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function fixture({clean=true, scannerThrows=false, registerEvidence=null}={}) {
  const records = new Map();
  const objects = new Map();
  let seq=0, time=100;
  const ledger={
    async create(r){ if(records.has(r.evidenceId)) return {ok:false,code:'duplicate'}; records.set(r.evidenceId,{...r}); return {ok:true,record:{...r}}; },
    async get({evidenceId}){ return records.has(evidenceId)?{...records.get(evidenceId)}:null; },
    async markRegistered({evidenceId}){const r=records.get(evidenceId);if(!r||r.status!=='AVAILABLE')return {ok:false};r.registrationStatus='REGISTERED';return {ok:true};},
    async transition({evidenceId,expectedVersion,next,now}) {
      const r=records.get(evidenceId);
      if(!r || r.version!==expectedVersion) return {ok:false,code:'conflict'};
      const allowed={INITIATED:['QUARANTINED','REJECTED'],QUARANTINED:['SCANNING','REJECTED'],SCANNING:['AVAILABLE','QUARANTINED','REJECTED']};
      if(!allowed[r.status]?.includes(next.status)) return {ok:false,code:'transition'};
      const updated={...r,...next,version:r.version+1,updatedAt:now}; records.set(evidenceId,updated);
      return {ok:true,record:{...updated}};
    }
  };
  const makeStorage=(prefix)=>({
    async put(input){const id=prefix+'_'+String(++seq).padStart(16,'0'); const hash=await hashBytes(input.bytes);
      objects.set(id,{bytes:new Uint8Array(input.bytes),contentType:input.contentType,sha256:hash});
      return {ok:true,evidence:{storageRef:'ev:'+id,sha256:hash,byteLength:input.bytes.length,contentType:input.contentType}};},
    async get(input){const id=input.storageRef.slice(3),o=objects.get(id); return o?{ok:true,bytes:o.bytes,contentType:o.contentType,sha256:o.sha256,byteLength:o.bytes.length}:{ok:false};}
  });
  const intake=createProjectEvidenceIntake({
    ledger,quarantineStorage:makeStorage('q'),finalStorage:makeStorage('f'),systemActorId:'mrai-system-evidence',
    scanner:{async scan(){if(scannerThrows) throw Error('offline'); return {clean,provider:'test-scanner'};}},
    authorize:async()=>true,registerEvidence,
    now:()=>++time,idFactory:()=> 'evidence-'+String(++seq)
  });
  return {intake,records};
}
const bytes=new TextEncoder().encode('%PDF-1.7\\nEvidence test');
const input={actorId:'actor-1',workspaceId:'workspace-1',projectId:'project-1',classification:'INTERNAL',bytes,contentType:'application/pdf'};

test('only clean scan results reach AVAILABLE',async()=>{
 const {intake,records}=fixture();
 const result=await intake.ingest(input);
 assert.equal(result.ok,true);
 assert.equal(result.evidence.status,'AVAILABLE');
 assert.equal(records.get(result.evidence.evidenceId).scanResult,'CLEAN');
});
test('malicious and unavailable scans never promote to AVAILABLE',async()=>{
 const bad=fixture({clean:false});
 const rejected=await bad.intake.ingest(input);
 assert.equal(rejected.code,'PROJECT_EVIDENCE_REJECTED');
 assert.equal([...bad.records.values()][0].status,'REJECTED');
 const offline=fixture({scannerThrows:true});
 const retry=await offline.intake.ingest(input);
 assert.equal(retry.code,'PROJECT_EVIDENCE_SCANNER_UNAVAILABLE');
 assert.equal([...offline.records.values()][0].status,'QUARANTINED');
});
test('rejects spoofed file signatures before creating a ledger record',async()=>{
 const {intake,records}=fixture();
 const result=await intake.ingest({...input,bytes:new Uint8Array([1,2,3,4])});
 assert.equal(result.code,'PROJECT_EVIDENCE_UPLOAD_INVALID');
 assert.equal(records.size,0);
});
test('rejects invalid upload identity and type before creating ledger record',async()=>{
 const {intake,records}=fixture();
 const result=await intake.ingest({...input,contentType:'application/x-msdownload'});
 assert.equal(result.code,'PROJECT_EVIDENCE_UPLOAD_INVALID');
 assert.equal(records.size,0);
});

test('fails closed when project evidence upload authority is denied',async()=>{
 const {intake,records}=fixture();
 const denied=createProjectEvidenceIntake({
   ledger:{create:async()=>{throw Error('must not create');},transition:async()=>({ok:false}),get:async()=>null},
   quarantineStorage:{put:async()=>({}),get:async()=>({})},
   finalStorage:{put:async()=>({}),get:async()=>({})},
   scanner:{scan:async()=>({clean:true,provider:'scanner'})},
   authorize:async()=>false, systemActorId:'mrai-system-evidence', now:()=>200, idFactory:()=> 'evidence-denied'
 });
 const result=await denied.ingest(input);
 assert.equal(result.code,'PROJECT_EVIDENCE_UPLOAD_NOT_AUTHORIZED');
 assert.equal(records.size,0);
});

test('matches the encrypted storage adapter text MIME classification rules',async()=>{
 const plain=fixture();
 const textBytes=new TextEncoder().encode('Notes, with a comma');
 const accepted=await plain.intake.ingest({...input,bytes:textBytes,contentType:'text/plain'});
 assert.equal(accepted.ok,true);
 const csv=fixture();
 const csvBytes=new TextEncoder().encode('name,amount\\nA,10');
 const csvAccepted=await csv.intake.ingest({...input,bytes:csvBytes,contentType:'text/csv'});
 assert.equal(csvAccepted.ok,true);
});


test('automated lifecycle transitions are audited to the configured system actor, not the uploader',async()=>{
 const actors=[];
 const {intake}=fixture();
 const ledger={
   records:new Map(),
   async create(r){this.records.set(r.evidenceId,{...r});return {ok:true,record:{...r}};},
   async get({evidenceId}){return this.records.get(evidenceId)||null;},
   async transition(args){actors.push(args.actorId);const r=this.records.get(args.evidenceId);if(!r||r.version!==args.expectedVersion)return {ok:false,code:'conflict'};const updated={...r,...args.next,version:r.version+1,updatedAt:args.now};this.records.set(args.evidenceId,updated);return {ok:true,record:updated};}
 };
 const storage=()=>({put:async ({bytes,contentType})=>({ok:true,evidence:{storageRef:'ev:abcdefghijklmnop',sha256:await hashBytes(bytes),byteLength:bytes.length,contentType}}),get:async ({bytes})=>({ok:false})});
 const service=createProjectEvidenceIntake({ledger,quarantineStorage:storage(),finalStorage:storage(),scanner:{scan:async()=>({clean:true,provider:'scanner'})},authorize:async()=>true,systemActorId:'mrai-system-evidence'});
 await service.ingest(input);
 assert.ok(actors.length>0);
 assert.ok(actors.every(actor=>actor==='mrai-system-evidence'));
 assert.ok(!actors.includes(input.actorId));
});

test('requires an explicit trusted system actor for automated lifecycle attribution',()=>{
 assert.throws(()=>createProjectEvidenceIntake({ledger:{create(){},transition(){},get(){}},quarantineStorage:{put(){},get(){}},finalStorage:{put(){},get(){}},scanner:{scan(){}},authorize:()=>true}),/trusted system actor ID/);
});


test('quarantine storage exceptions become an explicit rejected state instead of escaping',async()=>{
 const records=new Map();
 const ledger={
  async create(r){records.set(r.evidenceId,{...r});return {ok:true,record:{...r}};},
  async get({evidenceId}){return records.get(evidenceId)||null;},
  async transition({evidenceId,expectedVersion,next,now}){const r=records.get(evidenceId);if(!r||r.version!==expectedVersion)return {ok:false};const updated={...r,...next,version:r.version+1,updatedAt:now};records.set(evidenceId,updated);return {ok:true,record:updated};}
 };
 const intake=createProjectEvidenceIntake({
  ledger,quarantineStorage:{put:async()=>{throw Error('R2 unavailable');},get:async()=>({ok:false})},
  finalStorage:{put:async()=>({ok:false}),get:async()=>({ok:false})},
  scanner:{scan:async()=>({clean:true,provider:'scanner'})},authorize:async()=>true,
  systemActorId:'mrai-system-evidence',now:()=>200,idFactory:()=> 'evidence-storage-error'
 });
 const result=await intake.ingest(input);
 assert.equal(result.code,'PROJECT_EVIDENCE_QUARANTINE_FAILED');
 assert.equal(records.get('evidence-storage-error').status,'REJECTED');
});

test('D1 transition exceptions return an explicit uncertain intake state',async()=>{
 let puts=0;
 const ledger={create:async record=>({ok:true,record}),transition:async()=>{throw Error('D1 timeout');},get:async()=>null};
 const storage={put:async ({bytes,contentType})=>{puts++;return {ok:true,evidence:{storageRef:'ev:abcdefghijklmnop',sha256:await hashBytes(bytes),byteLength:bytes.length,contentType}};},get:async()=>({ok:false})};
 const intake=createProjectEvidenceIntake({ledger,quarantineStorage:storage,finalStorage:storage,scanner:{scan:async()=>({clean:true,provider:'scanner'})},authorize:async()=>true,systemActorId:'mrai-system-evidence',now:()=>300,idFactory:()=> 'evidence-transition-error'});
 const result=await intake.ingest(input);
 assert.equal(result.code,'PROJECT_EVIDENCE_QUARANTINE_STATE_UNCERTAIN');
 assert.equal(result.retrySafe,false);
 assert.equal(puts,1);
});

test('D1 create exceptions return an explicit uncertain result without storing bytes',async()=>{
 let puts=0;
 const storage={put:async()=>{puts++;return {ok:false};},get:async()=>({ok:false})};
 const intake=createProjectEvidenceIntake({ledger:{create:async()=>{throw Error('D1 timeout');},transition:async()=>({ok:false}),get:async()=>null},quarantineStorage:storage,finalStorage:storage,scanner:{scan:async()=>({clean:true,provider:'scanner'})},authorize:async()=>true,systemActorId:'mrai-system-evidence',now:()=>300,idFactory:()=> 'evidence-create-error'});
 const result=await intake.ingest(input);
 assert.equal(result.code,'PROJECT_EVIDENCE_CREATE_UNCERTAIN');
 assert.equal(result.retrySafe,false);
 assert.equal(puts,0);
});
test('a clean file is not reported as fully ingested until project aggregate registration succeeds',async()=>{
 const records=new Map();
 const base=fixture();
 const intake=createProjectEvidenceIntake({
   ledger:{create:async r=>{records.set(r.evidenceId,{...r});return {ok:true,record:{...r}};},get:async({evidenceId})=>records.get(evidenceId),markRegistered:async({evidenceId})=>{const r=records.get(evidenceId);r.registrationStatus='REGISTERED';return {ok:true};},transition:async({evidenceId,expectedVersion,next,now})=>{const r=records.get(evidenceId);const updated={...r,...next,version:expectedVersion+1,updatedAt:now};records.set(evidenceId,updated);return {ok:true,record:updated};}},
   quarantineStorage:{put:async({bytes,contentType})=>({ok:true,evidence:{storageRef:'ev:abcdefghijklmnop',sha256:await hashBytes(bytes),byteLength:bytes.length,contentType}}),get:async({expectedSha256})=>({ok:true,bytes:new Uint8Array(bytes),contentType:'application/pdf',sha256:expectedSha256,byteLength:bytes.length})},
   finalStorage:{put:async({bytes,contentType})=>({ok:true,evidence:{storageRef:'ev:qrstuvwxyzABCDEF',sha256:await hashBytes(bytes),byteLength:bytes.length,contentType}}),get:async({expectedSha256})=>({ok:true,bytes:new Uint8Array(bytes),contentType:'application/pdf',sha256:expectedSha256,byteLength:bytes.length})},
   scanner:{scan:async()=>({clean:true,provider:'test-scanner'})},authorize:async()=>true,registerEvidence:async()=>({ok:false,code:'PROJECT_VERSION_CONFLICT'}),systemActorId:'mrai-system-evidence',now:()=>400,idFactory:()=> 'evidence-register-pending'
 });
 const result=await intake.ingest(input);
 assert.equal(result.ok,false);
 assert.equal(result.code,'PROJECT_EVIDENCE_REGISTRATION_PENDING');
 assert.equal(result.evidence.status,'AVAILABLE');
 assert.equal(records.get('evidence-register-pending').status,'AVAILABLE');
});

test('successful project aggregate registration is durably marked registered',async()=>{
 let calls=0;
 const {intake,records}=fixture({registerEvidence:async()=>{calls++;return {ok:true};}});
 const result=await intake.ingest(input);
 assert.equal(result.ok,true);
 assert.equal(calls,1);
 assert.equal(records.get(result.evidence.evidenceId).registrationStatus,'REGISTERED');
});
