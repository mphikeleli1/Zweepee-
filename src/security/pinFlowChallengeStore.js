import { CoreError } from "../core/index.js";
const encoder=new TextEncoder();
async function tokenHash(token,secret) {
  const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const digest=await crypto.subtle.sign("HMAC",key,encoder.encode(token));
  return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");
}
export class D1PinFlowChallengeStore {
  constructor(db,{pepper,clock=()=>Date.now()}={}) {
    if(!db?.prepare||!pepper)throw new CoreError("PIN_FLOW_STORE_CONFIGURATION_REQUIRED");
    this.db=db;this.pepper=pepper;this.clock=clock;
  }
  async issue({actorId,identityId,mode,ttlMs=300000}) {
    if(!["ENROLL","VERIFY"].includes(mode))throw new CoreError("PIN_FLOW_MODE_INVALID");
    const token=crypto.randomUUID()+crypto.randomUUID();
    const hash=await tokenHash(token,this.pepper),now=this.clock();
    await this.db.prepare("INSERT INTO mrai_pin_flow_challenges(token_hash,actor_id,identity_id,mode,created_at,expires_at) VALUES(?,?,?,?,?,?)")
      .bind(hash,actorId,identityId,mode,now,now+ttlMs).run();
    return {token,mode,expiresAt:now+ttlMs};
  }
  async consume({token,actorId,identityId}) {
    if(!token||!actorId||!identityId)throw new CoreError("PIN_FLOW_CHALLENGE_INVALID");
    const hash=await tokenHash(token,this.pepper),now=this.clock();
    const row=await this.db.prepare("SELECT mode FROM mrai_pin_flow_challenges WHERE token_hash=? AND actor_id=? AND identity_id=? AND consumed_at IS NULL AND expires_at>?")
      .bind(hash,actorId,identityId,now).first();
    if(!row)throw new CoreError("PIN_FLOW_CHALLENGE_EXPIRED_OR_USED");
    const result=await this.db.prepare("UPDATE mrai_pin_flow_challenges SET consumed_at=? WHERE token_hash=? AND actor_id=? AND identity_id=? AND consumed_at IS NULL AND expires_at>?")
      .bind(now,hash,actorId,identityId,now).run();
    if(result.meta?.changes!==1)throw new CoreError("PIN_FLOW_CHALLENGE_REPLAYED");
    return {mode:row.mode};
  }
}
