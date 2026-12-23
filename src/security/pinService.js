import { CoreError } from "../core/index.js";

const encoder=new TextEncoder();
const ITERATIONS=310000;
const PIN_PATTERN=/^\d{6,12}$/;
function equalHex(a,b) {
  if(typeof a!=="string"||typeof b!=="string"||a.length!==b.length)return false;
  let mismatch=0;for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);
  return mismatch===0;
}
function hex(bytes){return Array.from(new Uint8Array(bytes)).map(b=>b.toString(16).padStart(2,"0")).join("");}
async function derive(pin,pepper,salt,iterations) {
  const material=await crypto.subtle.importKey("raw",encoder.encode(pin+":"+pepper),"PBKDF2",false,["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations},material,256));
}
function fromHex(value) {
  if(!/^(?:[0-9a-f]{2})+$/i.test(value))throw new CoreError("PIN_RECORD_INVALID");
  return Uint8Array.from(value.match(/.{2}/g),v=>parseInt(v,16));
}

export class D1PinStore {
  constructor(db,{pepper,clock=()=>Date.now(),random=()=>crypto.getRandomValues(new Uint8Array(16)),
    maxFailures=5,lockMs=15*60*1000}={}) {
    if(!db?.prepare||!pepper)throw new CoreError("PIN_SERVICE_CONFIGURATION_REQUIRED");
    this.db=db;this.pepper=pepper;this.clock=clock;this.random=random;this.maxFailures=maxFailures;this.lockMs=lockMs;
  }
  async enroll({actorId,pin,authorization}) {
    if(!actorId||!PIN_PATTERN.test(pin??""))throw new CoreError("PIN_FORMAT_INVALID");
    if(!authorization||typeof authorization.assert!=="function")throw new CoreError("PIN_ENROLLMENT_AUTHORIZATION_REQUIRED");
    await authorization.assert({actorId,action:"PIN_ENROLL"});
    const salt=this.random(),hash=await derive(pin,this.pepper,salt,ITERATIONS),now=this.clock();
    const result=await this.db.prepare(`INSERT OR IGNORE INTO mrai_actor_security
      (actor_id,pin_salt,pin_hash,pin_iterations,pin_version,failed_attempts,locked_until,pin_set_at)
      VALUES(?,?,?,?,1,0,NULL,?)`).bind(actorId,hex(salt),hash,ITERATIONS,now).run();
    if(result.meta?.changes!==1)throw new CoreError("PIN_ALREADY_ENROLLED");
    return {enrolled:true};
  }
  async hasPin(actorId) {
    const row=await this.db.prepare("SELECT 1 AS present FROM mrai_actor_security WHERE actor_id=?").bind(actorId).first();
    return !!row;
  }
  async verify({actorId,pin,identityId,identityStore}) {
    if(!actorId||!identityId||!identityStore||!PIN_PATTERN.test(pin??""))throw new CoreError("PIN_VERIFICATION_INPUT_INVALID");
    const row=await this.db.prepare("SELECT pin_salt,pin_hash,pin_iterations,pin_version,failed_attempts,locked_until FROM mrai_actor_security WHERE actor_id=?")
      .bind(actorId).first();
    if(!row)throw new CoreError("PIN_NOT_ENROLLED");
    const now=this.clock();
    if(row.locked_until&&row.locked_until>now)throw new CoreError("PIN_TEMPORARILY_LOCKED");
    const candidate=await derive(pin,this.pepper,fromHex(row.pin_salt),row.pin_iterations);
    if(equalHex(candidate,row.pin_hash)) {
      const result=await this.db.prepare(`UPDATE mrai_actor_security SET failed_attempts=0,locked_until=NULL
        WHERE actor_id=? AND pin_version=? AND pin_hash=? AND (locked_until IS NULL OR locked_until<=?)`)
        .bind(actorId,row.pin_version,row.pin_hash,now).run();
      if(result.meta?.changes!==1)throw new CoreError("PIN_STATE_CHANGED_RETRY");
      return identityStore.activateSession({actorId,identityId});
    }
    await this.db.prepare(`UPDATE mrai_actor_security SET failed_attempts=failed_attempts+1,
      locked_until=CASE WHEN failed_attempts+1>=? THEN ? ELSE locked_until END
      WHERE actor_id=? AND pin_version=? AND (locked_until IS NULL OR locked_until<=?)`)
      .bind(this.maxFailures,now+this.lockMs,actorId,row.pin_version,now).run();
    throw new CoreError("PIN_INVALID");
  }
}
