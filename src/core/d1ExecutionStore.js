import { CoreError } from "./index.js";

const json = (value) => JSON.stringify(value);
export { hashActionPayload } from "./canonicalHash.js";
import { hashActionPayload } from "./canonicalHash.js";
const required = (values, code) => {
  if (values.some((value) => value === undefined || value === null || value === "")) throw new CoreError(code);
};

export function assertExecutableProviderConfiguration(config,expectedOperationClass,now) {
  if(!config || config.operation_class!==expectedOperationClass)
    throw new CoreError("ACTION_OPERATION_CLASS_CHANGED");
  if(config.readiness!=="VERIFIED" || config.execution_mode!=="CONSEQUENTIAL" ||
    !(config.verification_expires_at>now))
    throw new CoreError("ACTION_PROVIDER_NOT_VERIFIED");
}

export class D1ExecutionStore {
  constructor(db, { clock = () => Date.now(), id = () => crypto.randomUUID(), vault = null } = {}) {
    if (!db?.prepare || !db?.batch) throw new CoreError("CORE_DATABASE_UNAVAILABLE");
    this.db = db; this.clock = clock; this.id = id; this.vault = vault;
  }

  async assertApplicationProfileConfirmed({actorId,taskId,capability,operationClass,payload}) {
    if(operationClass!=="APPLICATION_SUBMISSION" || capability!=="EMPLOYMENT")return;
    const row=await this.db.prepare("SELECT interpretation_json FROM mrai_tasks WHERE task_id=? AND actor_id=?")
      .bind(taskId,actorId).first();
    if(!row || !row.interpretation_json)throw new CoreError("APPLICATION_PROFILE_REVIEW_REQUIRED");
    let reference;
    try{reference=JSON.parse(row.interpretation_json);}catch{throw new CoreError("APPLICATION_PROFILE_CONTEXT_INVALID");}
    if(typeof reference.contextVaultObjectId!=="string" || !this.vault)
      throw new CoreError("APPLICATION_PROFILE_CONTEXT_UNAVAILABLE");
    let stored;
    try{stored=await this.vault.read({actorId,objectId:reference.contextVaultObjectId});}
    catch{throw new CoreError("APPLICATION_PROFILE_CONTEXT_READ_FAILED");}
    let context;
    try{context=JSON.parse(new TextDecoder().decode(stored.data));}
    catch{throw new CoreError("APPLICATION_PROFILE_CONTEXT_INVALID");}
    const vacancyId=context && context.applicationDraft && context.applicationDraft.vacancy && context.applicationDraft.vacancy.id;
    const profile=context && context.applicantProfile;
    const profileForHash=profile && Object.fromEntries(Object.entries(profile).filter(function(entry){
      return !["reviewStatus","confirmedForVacancyId","confirmedProfileHash"].includes(entry[0]);
    }));
    const profileHash=profileForHash ? await hashActionPayload(profileForHash) : null;
    const payloadVacancyId=payload && (payload.vacancyId || (payload.vacancy && payload.vacancy.id) || payload.selectedVacancyId);
    if(!profile || profile.reviewStatus!=="CONFIRMED" || !vacancyId ||
      profile.confirmedForVacancyId!==vacancyId || profile.confirmedProfileHash!==profileHash ||
      payloadVacancyId!==vacancyId || payload.applicantProfileHash!==profileHash ||
      context.applicationDraft.status!=="PREPARATION_ONLY")
      throw new CoreError("APPLICATION_PROFILE_REVIEW_REQUIRED");
  }
  async savePlan({ actorId, identityId, taskId, action, target, payload, payloadHash, stateVersion, providerKey }) {
    required([actorId,identityId,taskId,action,target,payload,payloadHash,providerKey], "ACTION_PLAN_INCOMPLETE");
    if(typeof action!=="string"||!action.trim()||action.length>128||
      typeof target!=="string"||!target.trim()||target.length>2048||
      typeof providerKey!=="string"||!providerKey.trim()||providerKey.length>128||
      !payload||typeof payload!=="object"||Array.isArray(payload))
      throw new CoreError("ACTION_PLAN_MATERIAL_INVALID");
    if (!Number.isInteger(stateVersion)) throw new CoreError("ACTION_PLAN_VERSION_REQUIRED");
    if (await hashActionPayload(payload) !== payloadHash) throw new CoreError("ACTION_PAYLOAD_HASH_MISMATCH");
    const task = await this.db.prepare(`SELECT t.state_version,t.status,t.capability FROM mrai_tasks t
      JOIN mrai_channel_identities i ON i.identity_id=? AND i.actor_id=t.actor_id
      JOIN mrai_channel_conversations c ON c.identity_id=i.identity_id AND c.actor_id=t.actor_id
        AND c.active_task_id=t.task_id
      WHERE t.task_id=? AND t.actor_id=?`).bind(identityId,taskId,actorId).first();
    if (!task || task.state_version !== stateVersion || task.status !== "READY_FOR_VALIDATION") {
      throw new CoreError("ACTION_PLAN_TASK_NOT_READY");
    }
    const configured=await this.db.prepare("SELECT operation_class,readiness,execution_mode,verification_expires_at FROM mrai_provider_capabilities WHERE capability_key=? AND action_key=? AND provider_key=?")
      .bind(task.capability,action,providerKey).first();
    if(!configured || (configured.operation_class!=="GENERAL" && configured.operation_class!=="APPLICATION_SUBMISSION"))
      throw new CoreError("ACTION_OPERATION_CLASS_UNCONFIGURED");
    assertExecutableProviderConfiguration(configured,configured.operation_class,this.clock());
    const operationClass=configured.operation_class;
    await this.assertApplicationProfileConfirmed({actorId,taskId,capability:task.capability,operationClass,payload});
    if(!this.vault)throw new CoreError("ACTION_PLAN_VAULT_UNAVAILABLE");
    const targetHash=await hashActionPayload({target});
    let stored;
    try {
      stored=await this.vault.store({actorId,taskId,contentType:"application/json",
        filename:"action-plan-payload.json",data:new TextEncoder().encode(json({target,payload})),
        metadata:{purpose:"action-plan-payload",schemaVersion:1}});
    } catch {
      throw new CoreError("ACTION_PLAN_VAULT_WRITE_FAILED");
    }
    const planId=this.id(), now=this.clock();
    try {
      await this.db.prepare(`INSERT INTO mrai_action_plans
        (plan_id,actor_id,task_id,action,target,payload_json,payload_hash,state_version,provider_key,operation_class,identity_id,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).bind(planId,actorId,taskId,action,targetHash,
          json({contextVaultObjectId:stored.objectId}),payloadHash,stateVersion,providerKey,operationClass,identityId,now).run();
    } catch(error) {
      try{await this.vault.delete({actorId,objectId:stored.objectId});}catch{}
      throw error;
    }
    return { planId,actorId,identityId,taskId,action,targetHash,payloadHash,stateVersion,providerKey,operationClass };
  }

  async getPlan(planId,actorId) {
    const row=await this.db.prepare(`SELECT p.*,t.capability FROM mrai_action_plans p
      JOIN mrai_tasks t ON t.task_id=p.task_id AND t.actor_id=p.actor_id
      WHERE p.plan_id=? AND p.actor_id=?`).bind(planId,actorId).first();
    if(!row)return null;
    const payloadReference=JSON.parse(row.payload_json);
    if(!payloadReference?.contextVaultObjectId||!this.vault)throw new CoreError("ACTION_PLAN_PAYLOAD_VAULT_UNAVAILABLE");
    let stored;
    try{stored=await this.vault.read({actorId,objectId:payloadReference.contextVaultObjectId});}
    catch{throw new CoreError("ACTION_PLAN_VAULT_READ_FAILED");}
    let secret;
    try{secret=JSON.parse(new TextDecoder().decode(stored.data));}
    catch{throw new CoreError("ACTION_PLAN_SECRET_INVALID");}
    if(typeof secret?.target!=="string"||!secret.target.trim()||secret.target.length>2048||
      !secret.payload||typeof secret.payload!=="object"||Array.isArray(secret.payload))
      throw new CoreError("ACTION_PLAN_SECRET_INVALID");
    if(await hashActionPayload(secret.payload)!==row.payload_hash||
      await hashActionPayload({target:secret.target})!==row.target)
      throw new CoreError("ACTION_PLAN_INTEGRITY_CHECK_FAILED");
    return {planId:row.plan_id,actorId:row.actor_id,identityId:row.identity_id,taskId:row.task_id,capability:row.capability,
      action:row.action,target:secret.target,payload:secret.payload,payloadHash:row.payload_hash,
      stateVersion:row.state_version,providerKey:row.provider_key,operationClass:row.operation_class};
  }

  async getReceipt(receiptId,actorId) {
    const row=await this.db.prepare(`SELECT * FROM mrai_execution_receipts
      WHERE receipt_id=? AND actor_id=?`).bind(receiptId,actorId).first();
    if(!row)return null;
    const reference=JSON.parse(row.receipt_json);
    if(!reference?.contextVaultObjectId||!this.vault)
      throw new CoreError("EXECUTION_RECEIPT_VAULT_UNAVAILABLE");
    const stored=await this.vault.read({actorId,objectId:reference.contextVaultObjectId});
    const secret=JSON.parse(new TextDecoder().decode(stored.data));
    return {receiptId:row.receipt_id,attemptId:row.attempt_id,taskId:row.task_id,
      providerKey:row.provider_key,providerReference:secret.providerReference,
      receipt:secret.receipt,verifiedAt:row.verified_at};
  }

  async getApprovalState({approvalId,actorId}) {
    required([approvalId,actorId],"APPROVAL_STATE_LOOKUP_INCOMPLETE");
    const row=await this.db.prepare(`SELECT a.status,a.consumed_attempt_id,e.status AS attempt_status,e.attempt_id
      FROM mrai_action_approvals a LEFT JOIN mrai_execution_attempts e
      ON e.attempt_id=a.consumed_attempt_id AND e.actor_id=a.actor_id
      WHERE a.approval_id=? AND a.actor_id=?`).bind(approvalId,actorId).first();
    if(!row)return null;
    return {status:row.status,attemptId:row.attempt_id??null,attemptStatus:row.attempt_status??null};
  }

  async beginExecution({ planId, actorId, approvalId, idempotencyKey, expectedProviderKey=null }) {
    required([planId,actorId,approvalId,idempotencyKey], "EXECUTION_EVIDENCE_INCOMPLETE");
    const plan = await this.db.prepare("SELECT * FROM mrai_action_plans WHERE plan_id=? AND actor_id=?")
      .bind(planId,actorId).first();
    if (!plan) throw new CoreError("ACTION_PLAN_NOT_FOUND");
    if(typeof plan.identity_id!=="string"||!plan.identity_id)throw new CoreError("ACTION_PLAN_IDENTITY_UNBOUND");
    if(expectedProviderKey!==null&&plan.provider_key!==expectedProviderKey)
      throw new CoreError("ACTION_PLAN_PROVIDER_MISMATCH");
    const payloadReference=JSON.parse(plan.payload_json);
    if(typeof payloadReference?.contextVaultObjectId!=="string"||!this.vault)
      throw new CoreError("ACTION_PLAN_PAYLOAD_VAULT_UNAVAILABLE");
    let storedPlan;
    try{storedPlan=await this.vault.read({actorId,objectId:payloadReference.contextVaultObjectId});}
    catch{throw new CoreError("ACTION_PLAN_VAULT_READ_FAILED");}
    let secret;
    try{secret=JSON.parse(new TextDecoder().decode(storedPlan.data));}
    catch{throw new CoreError("ACTION_PLAN_SECRET_INVALID");}
    if(typeof secret?.target!=="string"||!secret.target.trim()||secret.target.length>2048||
      !secret.payload||typeof secret.payload!=="object"||Array.isArray(secret.payload)||
      await hashActionPayload(secret.payload)!==plan.payload_hash||
      await hashActionPayload({target:secret.target})!==plan.target)
      throw new CoreError("ACTION_PLAN_INTEGRITY_CHECK_FAILED");
    if(plan.operation_class!=="GENERAL" && plan.operation_class!=="APPLICATION_SUBMISSION")
      throw new CoreError("ACTION_OPERATION_CLASS_UNCONFIGURED");
    const currentOperation=await this.db.prepare(`SELECT c.operation_class,c.readiness,c.execution_mode,
      c.verification_expires_at,t.capability FROM mrai_provider_capabilities c
      JOIN mrai_tasks t ON t.capability=c.capability_key
      WHERE t.task_id=? AND t.actor_id=? AND c.action_key=? AND c.provider_key=?`)
      .bind(plan.task_id,actorId,plan.action,plan.provider_key).first();
    assertExecutableProviderConfiguration(currentOperation,plan.operation_class,this.clock());
    await this.assertApplicationProfileConfirmed({actorId,taskId:plan.task_id,capability:currentOperation.capability,
      operationClass:plan.operation_class,payload:secret.payload});
    const now=this.clock(), attemptId=this.id();
    const consume=this.db.prepare(`UPDATE mrai_action_approvals SET status='CONSUMED',consumed_at=?,consumed_attempt_id=?
      WHERE approval_id=? AND actor_id=? AND task_id=? AND action=? AND target=? AND payload_hash=?
      AND state_version=? AND identity_id=? AND status='PENDING' AND expires_at>?
      AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND state_version=? AND status='READY_FOR_VALIDATION')
      AND EXISTS(SELECT 1 FROM mrai_channel_conversations c WHERE c.identity_id=? AND c.actor_id=? AND c.active_task_id=?)
      AND EXISTS(SELECT 1 FROM mrai_consent_evidence WHERE actor_id=? AND task_id=? AND action=?
        AND target=? AND payload_hash=? AND revoked_at IS NULL AND expires_at>? AND granted_at<=?)`)
      .bind(now,attemptId,approvalId,actorId,plan.task_id,plan.action,plan.target,plan.payload_hash,plan.state_version,plan.identity_id,now,
        plan.task_id,actorId,plan.state_version,plan.identity_id,actorId,plan.task_id,actorId,plan.task_id,
        plan.action,plan.target,plan.payload_hash,now,now);
    const moveTask=this.db.prepare(`UPDATE mrai_tasks SET status='EXECUTING',state_version=state_version+1,active_plan_id=?,updated_at=?
      WHERE task_id=? AND actor_id=? AND state_version=? AND status='READY_FOR_VALIDATION'
      AND EXISTS(SELECT 1 FROM mrai_action_approvals WHERE approval_id=? AND status='CONSUMED'
        AND consumed_at=? AND consumed_attempt_id=?)`)
      .bind(planId,now,plan.task_id,actorId,plan.state_version,approvalId,now,attemptId);
    const attempt=this.db.prepare(`INSERT INTO mrai_execution_attempts
      (attempt_id,actor_id,task_id,plan_id,idempotency_key,provider_key,status,started_at,updated_at)
      SELECT ?,?,?,?,?,?,'STARTED',?,? WHERE EXISTS(
        SELECT 1 FROM mrai_action_approvals WHERE approval_id=? AND status='CONSUMED' AND consumed_at=? AND consumed_attempt_id=?)
      AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status='EXECUTING' AND state_version=? AND active_plan_id=?)`)
      .bind(attemptId,actorId,plan.task_id,planId,idempotencyKey,plan.provider_key,now,now,approvalId,now,
        attemptId,plan.task_id,actorId,plan.state_version+1,planId);
    const results=await this.db.batch([consume,moveTask,attempt]);
    if (results.some((r)=>r?.meta?.changes!==1)) throw new CoreError("EXECUTION_POLICY_OR_STATE_REJECTED");
    return { attemptId,planId,actorId,taskId:plan.task_id,providerKey:plan.provider_key,idempotencyKey,
      action:plan.action,target:secret.target,payload:secret.payload,payloadHash:plan.payload_hash,
      stateVersion:plan.state_version,operationClass:plan.operation_class };
  }

  async claimRecovery({ limit=10, leaseMs=60000 } = {}) {
    const now=this.clock();
    const rows=await this.db.prepare(`SELECT e.attempt_id,e.actor_id,e.task_id,e.plan_id,e.idempotency_key,
      e.provider_key,e.provider_reference,e.recovery_attempt_count,p.action,p.target,p.payload_json,
      p.payload_hash,p.state_version,p.operation_class,t.capability FROM mrai_execution_attempts e
      JOIN mrai_action_plans p ON p.plan_id=e.plan_id
      JOIN mrai_tasks t ON t.task_id=e.task_id AND t.actor_id=e.actor_id
      WHERE e.status IN ('UNCERTAIN','RECONCILING')
        AND (e.recovery_lease_expires_at IS NULL OR e.recovery_lease_expires_at<=?)
      ORDER BY e.updated_at ASC LIMIT ?`).bind(now,Math.max(1,Math.min(100,limit))).all();
    const claimed=[];
    for(const row of rows.results??[]) {
      const leaseToken=this.id();
      const result=await this.db.prepare(`UPDATE mrai_execution_attempts
        SET status='RECONCILING',recovery_lease_token=?,recovery_lease_expires_at=?,
            recovery_attempt_count=recovery_attempt_count+1,updated_at=?
        WHERE attempt_id=? AND status IN ('UNCERTAIN','RECONCILING')
          AND (recovery_lease_expires_at IS NULL OR recovery_lease_expires_at<=?)`)
        .bind(leaseToken,now+leaseMs,now,row.attempt_id,now).run();
      if(result.meta?.changes!==1)continue;
      try {
        const payloadReference=JSON.parse(row.payload_json);
        if(typeof payloadReference?.contextVaultObjectId!=="string"||!this.vault)
          throw new CoreError("RECOVERY_PAYLOAD_VAULT_UNAVAILABLE");
        let stored;
        try{stored=await this.vault.read({actorId:row.actor_id,objectId:payloadReference.contextVaultObjectId});}
        catch{throw new CoreError("RECOVERY_PAYLOAD_VAULT_READ_FAILED");}
        let secret;
        try{secret=JSON.parse(new TextDecoder().decode(stored.data));}
        catch{throw new CoreError("RECOVERY_PLAN_SECRET_INVALID");}
        if(typeof secret?.target!=="string"||!secret.payload)
          throw new CoreError("RECOVERY_PLAN_SECRET_INVALID");
        if(await hashActionPayload(secret.payload)!==row.payload_hash||
          await hashActionPayload({target:secret.target})!==row.target)
          throw new CoreError("RECOVERY_PLAN_INTEGRITY_CHECK_FAILED");
        if(row.operation_class!=="GENERAL" && row.operation_class!=="APPLICATION_SUBMISSION")
          throw new CoreError("ACTION_OPERATION_CLASS_UNCONFIGURED");
        const currentOperation=await this.db.prepare(`SELECT c.operation_class,c.readiness,c.execution_mode,
          c.verification_expires_at FROM mrai_provider_capabilities c
          JOIN mrai_tasks t ON t.capability=c.capability_key
          WHERE t.task_id=? AND t.actor_id=? AND c.action_key=? AND c.provider_key=?`)
          .bind(row.task_id,row.actor_id,row.action,row.provider_key).first();
        assertExecutableProviderConfiguration(currentOperation,row.operation_class,this.clock());
        await this.assertApplicationProfileConfirmed({actorId:row.actor_id,taskId:row.task_id,
          capability:row.capability,operationClass:row.operation_class,payload:secret.payload});
        claimed.push({attemptId:row.attempt_id,actorId:row.actor_id,taskId:row.task_id,planId:row.plan_id,
          idempotencyKey:row.idempotency_key,providerKey:row.provider_key,providerReference:row.provider_reference,
          action:row.action,target:secret.target,payload:secret.payload,payloadHash:row.payload_hash,
        stateVersion:row.state_version,operationClass:row.operation_class,
        recoveryAttemptCount:(row.recovery_attempt_count??0)+1,leaseToken});
      } catch(error) {
        try {
          await this.db.prepare(`UPDATE mrai_execution_attempts
            SET recovery_lease_token=NULL,recovery_lease_expires_at=NULL,updated_at=?
            WHERE attempt_id=? AND actor_id=? AND status='RECONCILING' AND recovery_lease_token=?`)
            .bind(this.clock(),row.attempt_id,row.actor_id,leaseToken).run();
        } catch {}
        throw error;
      }
    }
    return claimed;
  }

  async releaseRecovery({ attemptId, actorId, leaseToken }) {
    required([attemptId,actorId,leaseToken], "RECOVERY_LEASE_REQUIRED");
    const result=await this.db.prepare(`UPDATE mrai_execution_attempts
      SET recovery_lease_token=NULL,recovery_lease_expires_at=NULL,updated_at=?
      WHERE attempt_id=? AND actor_id=? AND status='RECONCILING' AND recovery_lease_token=?`)
      .bind(this.clock(),attemptId,actorId,leaseToken).run();
    if (result.meta?.changes!==1) throw new CoreError("RECOVERY_LEASE_LOST");
    return {released:true};
  }

  async markUncertain({ attemptId, actorId, failureCode="PROVIDER_OUTCOME_UNKNOWN" }) {
    const now=this.clock();
    const attempt=await this.db.prepare("SELECT task_id,plan_id FROM mrai_execution_attempts WHERE attempt_id=? AND actor_id=?")
      .bind(attemptId,actorId).first();
    if (!attempt) throw new CoreError("EXECUTION_ATTEMPT_NOT_FOUND");
    const results=await this.db.batch([
      this.db.prepare("UPDATE mrai_execution_attempts SET status='UNCERTAIN',failure_code=?,updated_at=? WHERE attempt_id=? AND actor_id=? AND status IN ('STARTED','RECONCILING') AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status IN ('EXECUTING','RECONCILING') AND active_plan_id=?)")
        .bind(failureCode,now,attemptId,actorId,attempt.task_id,actorId,attempt.plan_id),
      this.db.prepare("UPDATE mrai_tasks SET status='RECONCILING',state_version=state_version+1,updated_at=? WHERE task_id=? AND actor_id=? AND status IN ('EXECUTING','RECONCILING') AND active_plan_id=? AND EXISTS(SELECT 1 FROM mrai_execution_attempts WHERE attempt_id=? AND actor_id=? AND status='UNCERTAIN')")
        .bind(now,attempt.task_id,actorId,attempt.plan_id,attemptId,actorId)
    ]);
    if (results[0]?.meta?.changes!==1 || results[1]?.meta?.changes!==1) throw new CoreError("RECOVERY_STATE_CONFLICT");
    return { status:"RECONCILING" };
  }

  async markFailed({ attemptId, actorId, failureCode }) {
    required([attemptId,actorId,failureCode], "EXECUTION_FAILURE_EVIDENCE_INCOMPLETE");
    const now=this.clock();
    const attempt=await this.db.prepare("SELECT task_id,plan_id FROM mrai_execution_attempts WHERE attempt_id=? AND actor_id=?")
      .bind(attemptId,actorId).first();
    if (!attempt) throw new CoreError("EXECUTION_ATTEMPT_NOT_FOUND");
    const results=await this.db.batch([
      this.db.prepare("UPDATE mrai_execution_attempts SET status='FAILED',failure_code=?,updated_at=? WHERE attempt_id=? AND actor_id=? AND status='STARTED' AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status='EXECUTING' AND active_plan_id=?)")
        .bind(failureCode,now,attemptId,actorId,attempt.task_id,actorId,attempt.plan_id),
      this.db.prepare("UPDATE mrai_tasks SET status='FAILED',state_version=state_version+1,updated_at=? WHERE task_id=? AND actor_id=? AND status='EXECUTING' AND active_plan_id=? AND EXISTS(SELECT 1 FROM mrai_execution_attempts WHERE attempt_id=? AND actor_id=? AND status='FAILED')")
        .bind(now,attempt.task_id,actorId,attempt.plan_id,attemptId,actorId)
    ]);
    if (results[0]?.meta?.changes!==1 || results[1]?.meta?.changes!==1) throw new CoreError("EXECUTION_FAILURE_STATE_CONFLICT");
    return {status:"FAILED",attemptId};
  }

  async completeVerified({ attemptId, actorId, providerReference, receipt, leaseToken=null }) {
    required([attemptId,actorId,providerReference,receipt], "VERIFIED_RECEIPT_INCOMPLETE");
    const now=this.clock(), receiptId=this.id();
    const attempt=await this.db.prepare("SELECT task_id,provider_key,plan_id FROM mrai_execution_attempts WHERE attempt_id=? AND actor_id=?")
      .bind(attemptId,actorId).first();
    if (!attempt) throw new CoreError("EXECUTION_ATTEMPT_NOT_FOUND");
    if(!this.vault)throw new CoreError("EXECUTION_RECEIPT_VAULT_UNAVAILABLE");
    const providerReferenceHash=await hashActionPayload({providerReference});
    let storedReceipt;
    try {
      storedReceipt=await this.vault.store({actorId,taskId:attempt.task_id,contentType:"application/json",
        filename:"provider-receipt.json",data:new TextEncoder().encode(json({providerReference,receipt})),
        metadata:{purpose:"verified-provider-receipt",schemaVersion:1,attemptId}});
    } catch {
      await this.markUncertain({attemptId,actorId,failureCode:"RECEIPT_VAULT_WRITE_FAILED"});
      return {status:"RECONCILING",attemptId};
    }
    const receiptReference=json({contextVaultObjectId:storedReceipt.objectId});
    let results;
    try { results=await this.db.batch([
      this.db.prepare(`UPDATE mrai_execution_attempts SET status='SUCCEEDED',provider_reference=?,updated_at=?,
        recovery_lease_token=NULL,recovery_lease_expires_at=NULL
        WHERE attempt_id=? AND actor_id=? AND status IN ('STARTED','UNCERTAIN','RECONCILING')
        AND (? IS NULL OR recovery_lease_token=?)
        AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status IN ('EXECUTING','RECONCILING') AND active_plan_id=?)`)
        .bind(providerReferenceHash,now,attemptId,actorId,leaseToken,leaseToken,attempt.task_id,actorId,attempt.plan_id),
      this.db.prepare(`INSERT INTO mrai_execution_receipts
        (receipt_id,attempt_id,actor_id,task_id,provider_key,provider_reference,receipt_json,verified_at)
        SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mrai_execution_attempts
          WHERE attempt_id=? AND actor_id=? AND status='SUCCEEDED' AND provider_reference=?
          AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status IN ('EXECUTING','RECONCILING') AND active_plan_id=?))`)
        .bind(receiptId,attemptId,actorId,attempt.task_id,attempt.provider_key,providerReferenceHash,receiptReference,now,
          attemptId,actorId,providerReferenceHash,attempt.task_id,actorId,attempt.plan_id),
      this.db.prepare(`UPDATE mrai_tasks SET status='COMPLETED',state_version=state_version+1,updated_at=?
        WHERE task_id=? AND actor_id=? AND status IN ('EXECUTING','RECONCILING') AND active_plan_id=?
        AND EXISTS(SELECT 1 FROM mrai_execution_receipts WHERE attempt_id=? AND actor_id=?)`)
        .bind(now,attempt.task_id,actorId,attempt.plan_id,attemptId,actorId)
    ]); } catch(error) {
      try{await this.vault.delete({actorId,objectId:storedReceipt.objectId});}catch{}
      throw error;
    }
    if (results.some((r)=>r?.meta?.changes!==1)) {
      try{await this.vault.delete({actorId,objectId:storedReceipt.objectId});}catch{}
      throw new CoreError("RECEIPT_COMMIT_CONFLICT");
    }
    return { status:"COMPLETED",receiptId,providerReference };
  }
}
