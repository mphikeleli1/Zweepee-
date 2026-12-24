import { CoreError } from "../core/index.js";
const encoder=new TextEncoder();
const hex=bytes=>Array.from(new Uint8Array(bytes)).map(b=>b.toString(16).padStart(2,"0")).join("");
async function digest(token,pepper) {
  const key=await crypto.subtle.importKey("raw",encoder.encode(pepper),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return hex(await crypto.subtle.sign("HMAC",key,encoder.encode(token)));
}
export class D1ActionApprovalFlowStore {
  constructor(db,{pepper,clock=()=>Date.now(),id=()=>crypto.randomUUID()}={}) {
    if(!db?.prepare||!db?.batch||!pepper)throw new CoreError("ACTION_APPROVAL_FLOW_CONFIGURATION_REQUIRED");
    this.db=db;this.pepper=pepper;this.clock=clock;this.id=id;
  }
  async issue({actorId,identityId,planId,ttlMs=300000}) {
    if(!actorId||!identityId||!planId)throw new CoreError("ACTION_APPROVAL_FLOW_INPUT_INVALID");
    const row=await this.db.prepare(`SELECT p.plan_id,p.actor_id,p.task_id,p.action,p.target,p.payload_hash,p.state_version,
      t.status,t.state_version AS current_version
      FROM mrai_action_plans p JOIN mrai_tasks t ON t.task_id=p.task_id AND t.actor_id=p.actor_id
      JOIN mrai_channel_identities i ON i.identity_id=? AND i.actor_id=p.actor_id
      JOIN mrai_channel_conversations c ON c.identity_id=i.identity_id AND c.actor_id=p.actor_id
        AND c.active_task_id=p.task_id
      WHERE p.plan_id=? AND p.actor_id=? AND p.identity_id=?`).bind(identityId,planId,actorId,identityId).first();
    if(!row||row.status!=="READY_FOR_VALIDATION"||row.current_version!==row.state_version)
      throw new CoreError("ACTION_APPROVAL_PLAN_STALE");
    const token="act_"+crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
    const tokenHash=await digest(token,this.pepper),now=this.clock();
    await this.db.prepare(`INSERT INTO mrai_action_approval_challenges
      (token_hash,actor_id,identity_id,task_id,plan_id,action,target,payload_hash,state_version,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(tokenHash,actorId,identityId,row.task_id,row.plan_id,row.action,
        row.target,row.payload_hash,row.state_version,now,now+ttlMs).run();
    return {token,expiresAt:now+ttlMs,planId};
  }
  async inspect({token,actorId,identityId}) {
    if(!token||!actorId||!identityId)throw new CoreError("ACTION_APPROVAL_FLOW_INPUT_INVALID");
    const tokenHash=await digest(token,this.pepper),now=this.clock();
    const row=await this.db.prepare(`SELECT plan_id,consumed_at,expires_at,result_json FROM mrai_action_approval_challenges
      WHERE token_hash=? AND actor_id=? AND identity_id=?`)
      .bind(tokenHash,actorId,identityId).first();
    if(!row||(!row.consumed_at&&row.expires_at<=now)||(row.consumed_at&&!row.result_json))
      throw new CoreError("ACTION_APPROVAL_CHALLENGE_EXPIRED_USED_OR_MISMATCHED");
    return {planId:row.plan_id,replayed:!!row.consumed_at};
  }
  async consume({token,actorId,identityId,decision}) {
    if(!token||!actorId||!identityId||!["APPROVE","DECLINE"].includes(decision))
      throw new CoreError("ACTION_APPROVAL_RESPONSE_INVALID");
    const tokenHash=await digest(token,this.pepper),now=this.clock();
    const challenge=await this.db.prepare(`SELECT * FROM mrai_action_approval_challenges
      WHERE token_hash=? AND actor_id=? AND identity_id=?`)
      .bind(tokenHash,actorId,identityId).first();
    if(!challenge||(!challenge.consumed_at&&challenge.expires_at<=now))
      throw new CoreError("ACTION_APPROVAL_CHALLENGE_EXPIRED_USED_OR_MISMATCHED");
    if(challenge.consumed_at) {
      if(challenge.decision!==decision||!challenge.result_json)
        throw new CoreError("ACTION_APPROVAL_CHALLENGE_REPLAYED");
      let prior;
      try{prior=JSON.parse(challenge.result_json);}catch{throw new CoreError("ACTION_APPROVAL_RESULT_INVALID");}
      return {...prior,replayed:true};
    }
    if(decision==="DECLINE") {
      const eventId=this.id();
      const declineResult={status:"DECLINED",planId:challenge.plan_id};
      const update=this.db.prepare(`UPDATE mrai_action_approval_challenges SET consumed_at=?,decision='DECLINE',result_json=?
        WHERE token_hash=? AND actor_id=? AND identity_id=? AND consumed_at IS NULL AND expires_at>?`)
        .bind(now,JSON.stringify(declineResult),tokenHash,actorId,identityId,now);
      const audit=this.db.prepare(`INSERT INTO mrai_audit_events
        (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
        SELECT ?,?,?, 'ACTION_APPROVAL_DECLINED',?,?,?,?
        WHERE EXISTS(SELECT 1 FROM mrai_action_approval_challenges
          WHERE token_hash=? AND actor_id=? AND identity_id=? AND consumed_at=?)`)
        .bind(eventId,actorId,challenge.task_id,challenge.state_version,challenge.state_version,
          JSON.stringify({planId:challenge.plan_id,action:challenge.action,target:challenge.target,
            payloadHash:challenge.payload_hash,source:"WHATSAPP_APPROVAL_FLOW"}),now,
          tokenHash,actorId,identityId,now);
      const results=await this.db.batch([update,audit]);
      if(results.some(r=>r?.meta?.changes!==1))throw new CoreError("ACTION_APPROVAL_CHALLENGE_REPLAYED");
      return declineResult;
    }
    const consentId=this.id(),approvalId=this.id(),eventId=this.id();
    const approvedResult={status:"APPROVED",approvalId,planId:challenge.plan_id,taskId:challenge.task_id};
    const consume=this.db.prepare(`UPDATE mrai_action_approval_challenges SET consumed_at=?,decision='APPROVE',result_json=?
      WHERE token_hash=? AND actor_id=? AND identity_id=? AND consumed_at IS NULL AND expires_at>?
      AND EXISTS(SELECT 1 FROM mrai_channel_sessions s WHERE s.identity_id=? AND s.actor_id=?
        AND s.revoked_at IS NULL AND s.auth_expires_at>?)
      AND EXISTS(SELECT 1 FROM mrai_tasks t WHERE t.task_id=? AND t.actor_id=? AND t.status='READY_FOR_VALIDATION'
        AND t.state_version=?)
      AND EXISTS(SELECT 1 FROM mrai_channel_conversations c WHERE c.identity_id=? AND c.actor_id=?
        AND c.active_task_id=?)
      AND EXISTS(SELECT 1 FROM mrai_action_plans p WHERE p.plan_id=? AND p.actor_id=? AND p.task_id=?
        AND p.action=? AND p.target=? AND p.payload_hash=? AND p.state_version=?)`)
      .bind(now,JSON.stringify(approvedResult),tokenHash,actorId,identityId,now,identityId,actorId,now,challenge.task_id,actorId,
        challenge.state_version,identityId,actorId,challenge.task_id,challenge.plan_id,actorId,challenge.task_id,challenge.action,challenge.target,
        challenge.payload_hash,challenge.state_version);
    const consent=this.db.prepare(`INSERT INTO mrai_consent_evidence
      (consent_id,actor_id,task_id,action,target,payload_hash,purpose,confirmation_source,granted_at,expires_at)
      SELECT ?,actor_id,task_id,action,target,payload_hash,'Approve this exact prepared provider action',
        'WHATSAPP_APPROVAL_FLOW',?,? FROM mrai_action_approval_challenges
      WHERE token_hash=? AND actor_id=? AND identity_id=? AND consumed_at=?
      AND EXISTS(SELECT 1 FROM mrai_tasks t WHERE t.task_id=mrai_action_approval_challenges.task_id
        AND t.actor_id=? AND t.status='READY_FOR_VALIDATION' AND t.state_version=mrai_action_approval_challenges.state_version)
      AND EXISTS(SELECT 1 FROM mrai_action_plans p WHERE p.plan_id=mrai_action_approval_challenges.plan_id
        AND p.actor_id=? AND p.payload_hash=mrai_action_approval_challenges.payload_hash
        AND p.state_version=mrai_action_approval_challenges.state_version)`)
      .bind(consentId,now,now+900000,tokenHash,actorId,identityId,now,actorId,actorId);
    const approval=this.db.prepare(`INSERT INTO mrai_action_approvals
      (approval_id,actor_id,task_id,action,target,payload_hash,state_version,identity_id,expires_at,status,created_at)
      SELECT ?,actor_id,task_id,action,target,payload_hash,state_version,identity_id,?,'PENDING',?
      FROM mrai_action_approval_challenges WHERE token_hash=? AND actor_id=? AND identity_id=? AND consumed_at=?
      AND EXISTS(SELECT 1 FROM mrai_consent_evidence c WHERE c.consent_id=? AND c.actor_id=? AND c.task_id=?
        AND c.action=? AND c.target=? AND c.payload_hash=? AND c.revoked_at IS NULL AND c.expires_at>?)
      AND EXISTS(SELECT 1 FROM mrai_tasks t WHERE t.task_id=mrai_action_approval_challenges.task_id
        AND t.actor_id=? AND t.status='READY_FOR_VALIDATION' AND t.state_version=mrai_action_approval_challenges.state_version)`)
      .bind(approvalId,now+300000,now,tokenHash,actorId,identityId,now,consentId,actorId,challenge.task_id,
        challenge.action,challenge.target,challenge.payload_hash,now,actorId);
    const audit=this.db.prepare(`INSERT INTO mrai_audit_events
      (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
      SELECT ?,?,?, 'ACTION_APPROVAL_GRANTED',?,?,?,?
      WHERE EXISTS(SELECT 1 FROM mrai_action_approvals WHERE approval_id=? AND actor_id=? AND status='PENDING')
      AND EXISTS(SELECT 1 FROM mrai_consent_evidence WHERE consent_id=? AND actor_id=? AND task_id=?
        AND action=? AND target=? AND payload_hash=? AND confirmation_source='WHATSAPP_APPROVAL_FLOW')`)
      .bind(eventId,actorId,challenge.task_id,challenge.state_version,challenge.state_version,
        JSON.stringify({planId:challenge.plan_id,approvalId,consentId,identityId,
          action:challenge.action,target:challenge.target,payloadHash:challenge.payload_hash,
          source:"WHATSAPP_APPROVAL_FLOW"}),now,approvalId,actorId,consentId,actorId,challenge.task_id,
        challenge.action,challenge.target,challenge.payload_hash);
    const results=await this.db.batch([consume,consent,approval,audit]);
    if(results.some(r=>r?.meta?.changes!==1))throw new CoreError("ACTION_APPROVAL_ATOMIC_COMMIT_FAILED");
    return approvedResult;
  }
}
