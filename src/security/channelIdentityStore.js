const encoder=new TextEncoder();
const hex=(bytes)=>Array.from(new Uint8Array(bytes)).map(b=>b.toString(16).padStart(2,"0")).join("");

async function keyedDigest(secret,value) {
  if(!secret)throw new Error("IDENTITY_PEPPER_REQUIRED");
  const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return hex(await crypto.subtle.sign("HMAC",key,encoder.encode(value)));
}

export class D1ChannelIdentityStore {
  constructor(db,{identityPepper,clock=()=>Date.now(),id=()=>crypto.randomUUID()}={}) {
    if(!db?.prepare||!identityPepper)throw new Error("IDENTITY_STORE_CONFIGURATION_REQUIRED");
    this.db=db;this.identityPepper=identityPepper;this.clock=clock;this.id=id;
  }
  async resolveActor({provider,senderId,providerAccountId}) {
    if(provider!=="whatsapp"||!senderId||!providerAccountId)throw new Error("CHANNEL_IDENTITY_INCOMPLETE");
    const digest=await keyedDigest(this.identityPepper,provider+":"+providerAccountId+":"+senderId);
    const actorId="actor_"+digest.slice(0,40);
    const identityId=this.id(),now=this.clock();
    await this.db.prepare("INSERT OR IGNORE INTO mrai_actors(actor_id,created_at) VALUES(?,?)")
      .bind(actorId,now).run();
    await this.db.prepare(`INSERT OR IGNORE INTO mrai_channel_identities
      (identity_id,actor_id,channel,provider_account_id,external_id_hash,created_at)
      VALUES(?,?,'whatsapp',?,?,?)`).bind(identityId,actorId,providerAccountId,digest,now).run();
    const identity=await this.db.prepare(`SELECT identity_id FROM mrai_channel_identities
      WHERE channel='whatsapp' AND provider_account_id=? AND external_id_hash=?`)
      .bind(providerAccountId,digest).first();
    if(!identity)throw new Error("CHANNEL_IDENTITY_RESOLUTION_FAILED");
    const session=await this.db.prepare(`SELECT auth_expires_at FROM mrai_channel_sessions
      WHERE identity_id=? AND revoked_at IS NULL`).bind(identity.identity_id).first();
    return {actorId,identityId:identity.identity_id,authenticated:!!session&&session.auth_expires_at>now};
  }
  async activateSession({actorId,identityId,ttlMs=15*60*1000}) {
    const now=this.clock();
    const result=await this.db.prepare(`INSERT INTO mrai_channel_sessions
      (identity_id,actor_id,auth_expires_at,last_verified_at,revoked_at)
      SELECT identity_id,actor_id,?, ?, NULL FROM mrai_channel_identities
      WHERE identity_id=? AND actor_id=?
      ON CONFLICT(identity_id) DO UPDATE SET actor_id=excluded.actor_id,
        auth_expires_at=excluded.auth_expires_at,last_verified_at=excluded.last_verified_at,revoked_at=NULL`)
      .bind(now+ttlMs,now,identityId,actorId).run();
    if(result.meta?.changes!==1)throw new Error("CHANNEL_SESSION_ACTIVATION_FAILED");
    return {authenticated:true,expiresAt:now+ttlMs};
  }
  async revokeSession({actorId,identityId}) {
    await this.db.prepare("UPDATE mrai_channel_sessions SET revoked_at=? WHERE actor_id=? AND identity_id=? AND revoked_at IS NULL")
      .bind(this.clock(),actorId,identityId).run();
  }
}
