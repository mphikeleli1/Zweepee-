const PREFIX='mem:v1:';
const PURPOSE='PERSONAL_MEMORY';
const clean=v=>typeof v==='string'?v.trim():'';
const enc=b=>btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,'');
const dec=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
async function cryptoKeys(secret){if(typeof secret!=='string'||secret.length<32)throw new Error('MRAI_MEMORY_KEY_REQUIRED');const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));return {aes:await crypto.subtle.importKey('raw',raw,{name:'AES-GCM'},false,['encrypt','decrypt']),hmac:await crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-256'},false,['sign'])};}
async function ownerKey(owner,hmac){return enc(new Uint8Array(await crypto.subtle.sign('HMAC',hmac,new TextEncoder().encode(owner))));}
const aad=(owner,id)=>new TextEncoder().encode('mrai-memory:v1:'+owner+':'+id);
async function seal(value,aes,owner,id){const iv=crypto.getRandomValues(new Uint8Array(12));const p=new TextEncoder().encode(JSON.stringify(value));const c=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(owner,id)},aes,p);return PREFIX+enc(new Uint8Array([...iv,...new Uint8Array(c)]));}
async function unseal(value,aes,owner,id){if(!value?.startsWith(PREFIX))throw new Error('MRAI_MEMORY_CIPHERTEXT_INVALID');const b=dec(value.slice(PREFIX.length));const p=await crypto.subtle.decrypt({name:'AES-GCM',iv:b.slice(0,12),additionalData:aad(owner,id)},aes,b.slice(12));return JSON.parse(new TextDecoder().decode(p));}
/** Authenticated owner identity must come from the trusted WhatsApp identity layer, never message text. */
export function createPersonalMemoryStore({db,encryptionSecret,now=()=>Date.now(),uuid=()=>crypto.randomUUID()}={}){if(!db?.prepare)throw new TypeError('MRAI_MEMORY_D1_REQUIRED');if(typeof encryptionSecret!=='string'||encryptionSecret.length<32)throw new TypeError('MRAI_MEMORY_KEY_REQUIRED');
return Object.freeze({
async grantConsent(actor){const owner=clean(actor);if(!owner)return {ok:false,code:'OWNER_REQUIRED'};const k=await cryptoKeys(encryptionSecret),key=await ownerKey(owner,k.hmac),at=now();await db.prepare('INSERT INTO mrai_memory_consents(owner_key,purpose,granted_at,revoked_at) VALUES(?,?,?,NULL) ON CONFLICT(owner_key,purpose) DO UPDATE SET granted_at=excluded.granted_at,revoked_at=NULL').bind(key,PURPOSE,at).run();return {ok:true,grantedAt:at};},
async revokeConsent(actor){const owner=clean(actor);if(!owner)return {ok:false,code:'OWNER_REQUIRED'};const k=await cryptoKeys(encryptionSecret),key=await ownerKey(owner,k.hmac);await db.prepare('UPDATE mrai_memory_consents SET revoked_at=? WHERE owner_key=? AND purpose=? AND revoked_at IS NULL').bind(now(),key,PURPOSE).run();return {ok:true};},
async remember(actor,fact){const owner=clean(actor);if(!owner||!fact||typeof fact!=='object')return {ok:false,code:'FACT_INVALID'};const category=clean(fact.category).slice(0,60),statement=clean(fact.statement).slice(0,500),sourceType=clean(fact.sourceType);if(!category||!statement||!['WHATSAPP_MESSAGE','USER_UPLOAD','USER_CORRECTION','CONNECTED_SERVICE'].includes(sourceType))return {ok:false,code:'FACT_INVALID'};const k=await cryptoKeys(encryptionSecret),key=await ownerKey(owner,k.hmac),consent=await db.prepare('SELECT revoked_at FROM mrai_memory_consents WHERE owner_key=? AND purpose=? LIMIT 1').bind(key,PURPOSE).first();if(!consent||consent.revoked_at!==null)return {ok:false,code:'CONSENT_REQUIRED'};const id=uuid(),at=now(),payload={category,statement,sourceType,sourceRef:clean(fact.sourceRef).slice(0,160)||null,status:['USER_CONFIRMED','SYSTEM_VERIFIED'].includes(fact.status)?fact.status:'USER_PROVIDED',recordedAt:at,updatedAt:at};const ciphertext=await seal(payload,k.aes,owner,id);await db.prepare('INSERT INTO mrai_personal_memories(owner_key,memory_id,payload_ciphertext,created_at,updated_at) VALUES(?,?,?,?,?)').bind(key,id,ciphertext,at,at).run();return {ok:true,memory:{memoryId:id,...payload}};},
async list(actor,limit=50){const owner=clean(actor);if(!owner)return [];const k=await cryptoKeys(encryptionSecret),key=await ownerKey(owner,k.hmac),consent=await db.prepare('SELECT revoked_at FROM mrai_memory_consents WHERE owner_key=? AND purpose=? LIMIT 1').bind(key,PURPOSE).first();if(!consent||consent.revoked_at!==null)return [];const n=Math.max(1,Math.min(100,Number.isSafeInteger(limit)?limit:50)),rows=await db.prepare('SELECT memory_id,payload_ciphertext FROM mrai_personal_memories WHERE owner_key=? ORDER BY updated_at DESC LIMIT ?').bind(key,n).all(),out=[];for(const row of rows?.results||[])out.push({memoryId:row.memory_id,...await unseal(row.payload_ciphertext,k.aes,owner,row.memory_id)});return out;},
async correct(actor,id,changes){
const owner=clean(actor),memoryId=clean(id);
if(!owner||!memoryId||!changes||typeof changes!=='object'||Array.isArray(changes))return {ok:false,code:'INPUT_INVALID'};
const k=await cryptoKeys(encryptionSecret),key=await ownerKey(owner,k.hmac);
const consent=await db.prepare('SELECT revoked_at FROM mrai_memory_consents WHERE owner_key=? AND purpose=? LIMIT 1').bind(key,PURPOSE).first();
if(!consent||consent.revoked_at!==null)return {ok:false,code:'CONSENT_REQUIRED'};
const row=await db.prepare('SELECT payload_ciphertext FROM mrai_personal_memories WHERE owner_key=? AND memory_id=? LIMIT 1').bind(key,memoryId).first();
if(!row)return {ok:false,code:'MEMORY_NOT_FOUND'};
const current=await unseal(row.payload_ciphertext,k.aes,owner,memoryId);
const statement=changes.statement===undefined?current.statement:clean(changes.statement).slice(0,500);
const category=changes.category===undefined?current.category:clean(changes.category).slice(0,60);
if(!statement||!category)return {ok:false,code:'FACT_INVALID'};
const at=now(),payload={...current,statement,category,sourceType:'USER_CORRECTION',status:'USER_CONFIRMED',updatedAt:at};
const ciphertext=await seal(payload,k.aes,owner,memoryId);
await db.prepare('UPDATE mrai_personal_memories SET payload_ciphertext=?,updated_at=? WHERE owner_key=? AND memory_id=?').bind(ciphertext,at,key,memoryId).run();
return {ok:true,memory:{memoryId,...payload}};
},
async forget(actor,id){const owner=clean(actor),memoryId=clean(id);if(!owner||!memoryId)return {ok:false,code:'INPUT_INVALID'};const k=await cryptoKeys(encryptionSecret),key=await ownerKey(owner,k.hmac),r=await db.prepare('DELETE FROM mrai_personal_memories WHERE owner_key=? AND memory_id=?').bind(key,memoryId).run();return {ok:true,deleted:Boolean(r?.meta?.changes)};},
async forgetAll(actor){const owner=clean(actor);if(!owner)return {ok:false,code:'OWNER_REQUIRED'};const k=await cryptoKeys(encryptionSecret),key=await ownerKey(owner,k.hmac);await db.prepare('DELETE FROM mrai_personal_memories WHERE owner_key=?').bind(key).run();await db.prepare('UPDATE mrai_memory_consents SET revoked_at=? WHERE owner_key=? AND purpose=? AND revoked_at IS NULL').bind(now(),key,PURPOSE).run();return {ok:true};}
});}