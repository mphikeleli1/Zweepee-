import { CoreError } from "./index.js";
const encode = (value) => JSON.stringify(value ?? {});
const decode = (value) => value == null ? null : JSON.parse(value);

function checkDb(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new CoreError("CORE_DATABASE_UNAVAILABLE");
  }
}

export class D1TaskStore {
  constructor(db, { clock = () => Date.now(), id = () => crypto.randomUUID(), vault = null } = {}) {
    checkDb(db);
    this.db = db;
    this.clock = clock;
    this.id = id;
    this.vault = vault;
  }

  async ensureActor(actorId) {
    if (!actorId) throw new CoreError("ACTOR_REQUIRED");
    await this.db.prepare("INSERT OR IGNORE INTO mrai_actors(actor_id,created_at) VALUES(?,?)")
      .bind(actorId, this.clock()).run();
  }

  async create({ actorId, capability }) {
    if (!actorId || !capability) throw new CoreError("INVALID_TASK_INPUT");
    await this.ensureActor(actorId);
    const now = this.clock(), taskId = this.id();
    await this.db.prepare(`INSERT INTO mrai_tasks
      (task_id,actor_id,capability,status,state_version,created_at,updated_at)
      VALUES(?,?,?,'NEEDS_INPUT',1,?,?)`).bind(taskId,actorId,capability,now,now).run();
    return this.get(taskId,actorId);
  }

  async get(taskId, actorId) {
    const row = await this.db.prepare("SELECT * FROM mrai_tasks WHERE task_id=? AND actor_id=?")
      .bind(taskId,actorId).first();
    if (!row) return null;
    const storedInterpretation=decode(row.interpretation_json);
    let lastInterpretation=null;
    if(storedInterpretation) {
      if(!storedInterpretation.contextVaultObjectId)
        throw new CoreError("TASK_CONTEXT_UNENCRYPTED");
      if(!this.vault)throw new CoreError("TASK_CONTEXT_VAULT_UNAVAILABLE");
      let encrypted;
      try{encrypted=await this.vault.read({actorId,objectId:storedInterpretation.contextVaultObjectId});}
      catch{throw new CoreError("TASK_CONTEXT_VAULT_READ_FAILED");}
      try {
        const decryptedContext=JSON.parse(new TextDecoder().decode(encrypted.data));
        lastInterpretation={...decryptedContext,contextVaultObjectId:storedInterpretation.contextVaultObjectId};
      } catch {
        throw new CoreError("TASK_CONTEXT_VAULT_CONTENT_INVALID");
      }
      if(!lastInterpretation||typeof lastInterpretation!=="object"||
        !Array.isArray(lastInterpretation.missingInformation)||!lastInterpretation.entities||
        typeof lastInterpretation.entities!=="object")
        throw new CoreError("TASK_CONTEXT_VAULT_CONTENT_INVALID");
    }
    return {
      id: row.task_id, actorId: row.actor_id, capability: row.capability,
      status: row.status, stateVersion: row.state_version,
      pendingQuestion: lastInterpretation?.clarificationQuestion??null, lastInterpretation,
      createdAt: row.created_at, updatedAt: row.updated_at
    };
  }

  async claimInbound({ actorId, source, sourceEventId, taskId = null, leaseMs=60000 }) {
    if (![actorId,source,sourceEventId].every(Boolean)) throw new CoreError("INBOUND_IDENTITY_REQUIRED");
    await this.ensureActor(actorId);
    const now=this.clock(),leaseToken=this.id();
    const inserted=await this.db.prepare(`INSERT OR IGNORE INTO mrai_inbound_events
      (actor_id,source,source_event_id,received_at,task_id,outcome,attempt_count,lease_token,lease_expires_at)
      VALUES(?,?,?,?,?,'CLAIMED',1,?,?)`)
      .bind(actorId,source,sourceEventId,now,taskId,leaseToken,now+leaseMs).run();
    if(inserted.meta?.changes===1)return {claimed:true,leaseToken};
    const reclaimed=await this.db.prepare(`UPDATE mrai_inbound_events SET outcome='CLAIMED',
      lease_token=?,lease_expires_at=?,attempt_count=attempt_count+1,last_error_code=NULL
      WHERE actor_id=? AND source=? AND source_event_id=? AND
      (outcome='RETRYABLE' OR (outcome='CLAIMED' AND (lease_expires_at IS NULL OR lease_expires_at<=?)))`)
      .bind(leaseToken,now+leaseMs,actorId,source,sourceEventId,now).run();
    return {claimed:reclaimed.meta?.changes===1,leaseToken:reclaimed.meta?.changes===1?leaseToken:null};
  }

  async completeInbound({actorId,source,sourceEventId,leaseToken}) {
    const result=await this.db.prepare(`UPDATE mrai_inbound_events SET outcome='PROCESSED',
      processed_at=?,lease_token=NULL,lease_expires_at=NULL
      WHERE actor_id=? AND source=? AND source_event_id=? AND outcome='CLAIMED' AND lease_token=?`)
      .bind(this.clock(),actorId,source,sourceEventId,leaseToken).run();
    if(result.meta?.changes!==1)throw new CoreError("INBOUND_LEASE_LOST");
  }

  async failInbound({actorId,source,sourceEventId,leaseToken,errorCode="INBOUND_PROCESSING_FAILED"}) {
    const result=await this.db.prepare(`UPDATE mrai_inbound_events SET outcome='RETRYABLE',
      last_error_code=?,lease_token=NULL,lease_expires_at=NULL
      WHERE actor_id=? AND source=? AND source_event_id=? AND outcome='CLAIMED' AND lease_token=?`)
      .bind(errorCode,actorId,source,sourceEventId,leaseToken).run();
    if(result.meta?.changes!==1)throw new CoreError("INBOUND_LEASE_LOST");
  }

  async applyInterpretation({ taskId, actorId, expectedVersion, proposal }) {
    if (!taskId || !actorId || !Number.isInteger(expectedVersion) || !proposal?.intent) {
      throw new CoreError("INVALID_INTERPRETATION_INPUT");
    }
    const current = await this.get(taskId,actorId);
    if (!current) throw new CoreError("TASK_NOT_FOUND");
    if (current.stateVersion !== expectedVersion) throw new CoreError("STALE_TASK_VERSION");
    if (["COMPLETED","CANCELLED","FAILED"].includes(current.status)) throw new CoreError("TASK_TERMINAL");
    if (!["NEEDS_INPUT","READY_FOR_VALIDATION"].includes(current.status)) throw new CoreError("TASK_BUSY");

    const missing = Array.isArray(proposal.missingInformation) ? proposal.missingInformation : [];
    const status = missing.length ? "NEEDS_INPUT" : "READY_FOR_VALIDATION";
    if(!this.vault)throw new CoreError("TASK_CONTEXT_VAULT_UNAVAILABLE");
    const interpretation = {
      ...(current.lastInterpretation?.searchResults?{
        searchResults:current.lastInterpretation.searchResults,
        searchSourceEvidence:current.lastInterpretation.searchSourceEvidence??null
      }:{}),
      ...(current.lastInterpretation?.applicationDraft?{
        applicationDraft:current.lastInterpretation.applicationDraft
      }:{}),
      ...(current.lastInterpretation?.applicantProfile?{
        applicantProfile:current.lastInterpretation.applicantProfile
      }:{}),
      intent:proposal.intent,taskDisposition:proposal.taskDisposition,
      requestedCapability:proposal.requestedCapability??null,requestedAction:proposal.requestedAction??null,
      entities:proposal.entities??{},missingInformation:missing,
      clarificationQuestion:missing.length?(proposal.clarificationQuestion??"What information is missing so I can continue?"):null
    };
    let contextVaultObjectId;
    try {
      const stored=await this.vault.store({actorId,taskId,contentType:"application/json",
        filename:"task-context.json",data:new TextEncoder().encode(JSON.stringify(interpretation)),
        metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
      if(typeof stored?.objectId!=="string"||!stored.objectId)
        throw new CoreError("TASK_CONTEXT_VAULT_WRITE_INVALID");
      contextVaultObjectId=stored.objectId;
    } catch(error) {
      if(error?.code==="TASK_CONTEXT_VAULT_WRITE_INVALID")throw error;
      throw new CoreError("TASK_CONTEXT_VAULT_WRITE_FAILED");
    }
    const storedReference={contextVaultObjectId};
    const now = this.clock(), eventId = this.id();
    const update = this.db.prepare(`UPDATE mrai_tasks SET capability=COALESCE(?,capability),status=?,state_version=state_version+1,
      pending_question=NULL,interpretation_json=?,updated_at=?,last_event_id=?
      WHERE task_id=? AND actor_id=? AND state_version=?
      AND status IN ('NEEDS_INPUT','READY_FOR_VALIDATION')`)
      .bind(proposal.requestedCapability ?? null,status,
        encode(storedReference),now,eventId,taskId,actorId,expectedVersion);
    const audit = this.db.prepare(`INSERT INTO mrai_audit_events
      (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
      SELECT ?,?,?, 'INTERPRETATION_APPLIED',?,?,?,?
      WHERE EXISTS (SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)
        AND NOT EXISTS (SELECT 1 FROM mrai_audit_events WHERE event_id=?)`)
      .bind(eventId,actorId,taskId,expectedVersion,expectedVersion+1,
        encode({taskDisposition:proposal.taskDisposition,requestedCapability:proposal.requestedCapability??null,
          requestedAction:proposal.requestedAction??null,contextEncrypted:!!contextVaultObjectId}),now,
        taskId,actorId,expectedVersion+1,eventId,eventId);
    let results;
    try { results=await this.db.batch([update,audit]); }
    catch(error) {
      if(contextVaultObjectId)try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
      throw error;
    }
    if (results[0]?.meta?.changes !== 1 || results[1]?.meta?.changes !== 1) {
      if(contextVaultObjectId)try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
      throw new CoreError("TASK_STATE_CONFLICT");
    }
    const previousVaultObjectId=current.lastInterpretation?.contextVaultObjectId??null;
    if(previousVaultObjectId&&previousVaultObjectId!==contextVaultObjectId)
      try{await this.vault.delete({actorId,objectId:previousVaultObjectId});}catch{}
    return this.get(taskId,actorId);
  }

  async requestInput({taskId,actorId,expectedVersion,field,question,contextPatch={}}) {
    if(!taskId||!actorId||!Number.isInteger(expectedVersion)||!field||!question)
      throw new CoreError("TASK_INPUT_REQUEST_INVALID");
    const current=await this.get(taskId,actorId);
    if(!current)throw new CoreError("TASK_NOT_FOUND");
    if(current.stateVersion!==expectedVersion)throw new CoreError("STALE_TASK_VERSION");
    if(current.status!=="READY_FOR_VALIDATION"||!current.lastInterpretation)
      throw new CoreError("TASK_NOT_READY_FOR_CLARIFICATION");
    if(!this.vault)throw new CoreError("TASK_CONTEXT_VAULT_UNAVAILABLE");
    const missing=[...new Set([...(current.lastInterpretation.missingInformation??[]),field])];
    const {contextVaultObjectId:previousContextReference,...previousContext}=current.lastInterpretation;
    const context={...previousContext,...contextPatch,missingInformation:missing,clarificationQuestion:question};
    let contextVaultObjectId;
    try {
      const stored=await this.vault.store({actorId,taskId,contentType:"application/json",
        filename:"task-context.json",data:new TextEncoder().encode(JSON.stringify(context)),
        metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
      if(typeof stored?.objectId!=="string"||!stored.objectId)
        throw new CoreError("TASK_CONTEXT_VAULT_WRITE_INVALID");
      contextVaultObjectId=stored.objectId;
    } catch(error) {
      if(error?.code==="TASK_CONTEXT_VAULT_WRITE_INVALID")throw error;
      throw new CoreError("TASK_CONTEXT_VAULT_WRITE_FAILED");
    }
    const eventId=this.id(),now=this.clock();
    const auditEvidence={missingField:field,contextEncrypted:true};
    if(Array.isArray(contextPatch.searchResults))auditEvidence.resultCount=contextPatch.searchResults.length;
    if(contextPatch.searchSourceEvidence)auditEvidence.readOnlySearch=contextPatch.searchSourceEvidence;
    const update=this.db.prepare(`UPDATE mrai_tasks SET status='NEEDS_INPUT',state_version=state_version+1,
      pending_question=NULL,interpretation_json=?,updated_at=?,last_event_id=?
      WHERE task_id=? AND actor_id=? AND state_version=? AND status='READY_FOR_VALIDATION'`)
      .bind(encode({contextVaultObjectId}),now,eventId,taskId,actorId,expectedVersion);
    const audit=this.db.prepare(`INSERT INTO mrai_audit_events
      (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
      SELECT ?,?,?, 'INPUT_REQUIRED',?,?,?,?
      WHERE EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)
      AND NOT EXISTS(SELECT 1 FROM mrai_audit_events WHERE event_id=?)`)
      .bind(eventId,actorId,taskId,expectedVersion,expectedVersion+1,
        encode(auditEvidence),now,taskId,actorId,expectedVersion+1,eventId,eventId);
    let results;
    try{results=await this.db.batch([update,audit]);}
    catch(error){try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}throw error;}
    if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1) {
      try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
      throw new CoreError("TASK_STATE_CONFLICT");
    }
    const previousVaultObjectId=current.lastInterpretation.contextVaultObjectId;
    if(previousVaultObjectId)try{await this.vault.delete({actorId,objectId:previousVaultObjectId});}catch{}
    return this.get(taskId,actorId);
  }

  async attachApplicationDocument({taskId,actorId,expectedVersion,bytes,mimeType}) {
    if(!taskId||!actorId||!Number.isInteger(expectedVersion)||!(bytes instanceof Uint8Array)||
      !bytes.byteLength||bytes.byteLength>10*1024*1024||typeof mimeType!=="string"||!mimeType)
      throw new CoreError("APPLICATION_DOCUMENT_INPUT_INVALID");
    const current=await this.get(taskId,actorId);
    if(!current)throw new CoreError("TASK_NOT_FOUND");
    if(current.stateVersion!==expectedVersion)throw new CoreError("STALE_TASK_VERSION");
    if(current.status!=="NEEDS_INPUT"||!current.lastInterpretation?.applicationDraft||
      current.lastInterpretation.applicationDraft.status!=="PREPARATION_ONLY")
      throw new CoreError("APPLICATION_DOCUMENT_NOT_EXPECTED");
    if(!this.vault)throw new CoreError("TASK_CONTEXT_VAULT_UNAVAILABLE");
    const normalizedMime=mimeType.toLowerCase().split(";")[0].trim();
    const allowed=new Set(["application/pdf","application/vnd.openxmlformats-officedocument.wordprocessingml.document"]);
    if(!allowed.has(normalizedMime))throw new CoreError("APPLICATION_DOCUMENT_TYPE_UNSUPPORTED");
    const pdfSignature=bytes.length>=5&&new TextDecoder().decode(bytes.slice(0,5))==="%PDF-";
    const zipSignature=bytes.length>=4&&bytes[0]===0x50&&bytes[1]===0x4b&&
      ((bytes[2]===0x03&&bytes[3]===0x04)||(bytes[2]===0x05&&bytes[3]===0x06)||(bytes[2]===0x07&&bytes[3]===0x08));
    if((normalizedMime==="application/pdf"&&!pdfSignature)||
      (normalizedMime==="application/vnd.openxmlformats-officedocument.wordprocessingml.document"&&!zipSignature))
      throw new CoreError("APPLICATION_DOCUMENT_SIGNATURE_INVALID");
    if(!(current.lastInterpretation.missingInformation??[]).includes("applicationDocuments"))
      throw new CoreError("APPLICATION_DOCUMENT_NOT_REQUESTED");
    const digest=await crypto.subtle.digest("SHA-256",bytes);
    const contentHash=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
    let documentObjectId=null,contextObjectId=null,committed=false;
    try {
      const document=await this.vault.store({actorId,taskId,contentType:mimeType,
        filename:"applicant-document",data:bytes,metadata:{purpose:"application-document",schemaVersion:1,contentHash}});
      documentObjectId=document?.objectId;
      if(typeof documentObjectId!=="string"||!documentObjectId)
        throw new CoreError("APPLICATION_DOCUMENT_VAULT_WRITE_INVALID");
      const {contextVaultObjectId,...prior}=current.lastInterpretation;
      const applicationDraft={...prior.applicationDraft,
        applicantDocuments:[...(prior.applicationDraft.applicantDocuments??[]),{
          vaultObjectId:documentObjectId,contentType:mimeType,byteLength:bytes.byteLength,
          uploadedAt:new Date(this.clock()).toISOString()
        }]};
      const context={...prior,applicationDraft,missingInformation:["documentReviewConsent"],
        clarificationQuestion:"Your CV is securely attached to this application task. May I extract its relevant details to prepare your application? Nothing will be submitted."};
      const stored=await this.vault.store({actorId,taskId,contentType:"application/json",
        filename:"task-context.json",data:new TextEncoder().encode(JSON.stringify(context)),
        metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
      contextObjectId=stored?.objectId;
      if(typeof contextObjectId!=="string"||!contextObjectId)throw new CoreError("TASK_CONTEXT_VAULT_WRITE_INVALID");
      const eventId=this.id(),now=this.clock();
      const update=this.db.prepare(`UPDATE mrai_tasks SET state_version=state_version+1,
        interpretation_json=?,updated_at=?,last_event_id=?
        WHERE task_id=? AND actor_id=? AND state_version=? AND status='NEEDS_INPUT'`)
        .bind(encode({contextVaultObjectId:contextObjectId}),now,eventId,taskId,actorId,expectedVersion);
      const audit=this.db.prepare(`INSERT INTO mrai_audit_events
        (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
        SELECT ?,?,?, 'APPLICATION_DOCUMENT_ATTACHED',?,?,?,?
        WHERE EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)
        AND NOT EXISTS(SELECT 1 FROM mrai_audit_events WHERE event_id=?)`)
        .bind(eventId,actorId,taskId,expectedVersion,expectedVersion+1,
          encode({contentType:mimeType,byteLength:bytes.byteLength,encrypted:true}),now,
          taskId,actorId,expectedVersion+1,eventId,eventId);
      const results=await this.db.batch([update,audit]);
      if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)throw new CoreError("TASK_STATE_CONFLICT");
      committed=true;
    } catch(error) {
      if(!committed&&contextObjectId)try{await this.vault.delete({actorId,objectId:contextObjectId});}catch{}
      if(!committed&&documentObjectId)try{await this.vault.delete({actorId,objectId:documentObjectId});}catch{}
      throw error;
    }
    if(current.lastInterpretation.contextVaultObjectId)
      try{await this.vault.delete({actorId,objectId:current.lastInterpretation.contextVaultObjectId});}catch{}
    return this.get(taskId,actorId);
  }

  async issueDocumentConsentChallenge({taskId,actorId,identityId,pepper,ttlMs=300000}) {
    if(!taskId||!actorId||!identityId||!pepper)throw new CoreError("DOCUMENT_CONSENT_INPUT_INVALID");
    const current=await this.get(taskId,actorId);
    if(!current||current.status!=="NEEDS_INPUT"||
      current.lastInterpretation?.applicationDraft?.status!=="PREPARATION_ONLY"||
      !(current.lastInterpretation.missingInformation??[]).includes("documentReviewConsent")||
      !current.lastInterpretation.applicationDraft.applicantDocuments?.length)
      throw new CoreError("DOCUMENT_CONSENT_NOT_EXPECTED");
    const token="doc_"+crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(pepper),
      {name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const hash=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(token))))
      .map(value=>value.toString(16).padStart(2,"0")).join("");
    const {contextVaultObjectId,...prior}=current.lastInterpretation;
    const now=this.clock();
    const context={...prior,documentConsentChallenge:{tokenHash:hash,identityId,
      expiresAt:now+ttlMs,issuedAtVersion:current.stateVersion+1},
      clarificationQuestion:"Please use the secure form to allow or decline extraction of your CV details. Nothing will be submitted."};
    const stored=await this.vault.store({actorId,taskId,contentType:"application/json",filename:"task-context.json",
      data:new TextEncoder().encode(JSON.stringify(context)),metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
    if(!stored?.objectId)throw new CoreError("TASK_CONTEXT_VAULT_WRITE_INVALID");
    const eventId=this.id();
    const update=this.db.prepare(`UPDATE mrai_tasks SET state_version=state_version+1,interpretation_json=?,
      updated_at=?,last_event_id=? WHERE task_id=? AND actor_id=? AND state_version=? AND status='NEEDS_INPUT'`)
      .bind(encode({contextVaultObjectId:stored.objectId}),now,eventId,taskId,actorId,current.stateVersion);
    const audit=this.db.prepare(`INSERT INTO mrai_audit_events
      (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
      SELECT ?,?,?, 'DOCUMENT_CONSENT_REQUESTED',?,?,?,? WHERE EXISTS
      (SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)`)
      .bind(eventId,actorId,taskId,current.stateVersion,current.stateVersion+1,
        encode({scope:"EXTRACT_CV_DETAILS_FOR_APPLICATION_PREPARATION",identityId,expiresAt:now+ttlMs}),now,
        taskId,actorId,current.stateVersion+1,eventId);
    try {
      const results=await this.db.batch([update,audit]);
      if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)throw new CoreError("TASK_STATE_CONFLICT");
    } catch(error) {
      try{await this.vault.delete({actorId,objectId:stored.objectId});}catch{}
      throw error;
    }
    if(contextVaultObjectId)try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
    return {token,task:await this.get(taskId,actorId)};
  }

  async consumeDocumentConsentChallenge({token,actorId,identityId,pepper,decision}) {
    if(!token||!actorId||!identityId||!pepper||!["CONSENT","DECLINE"].includes(decision))
      throw new CoreError("DOCUMENT_CONSENT_RESPONSE_INVALID");
    const prefix="doc_";
    if(!token.startsWith(prefix))throw new CoreError("DOCUMENT_CONSENT_TOKEN_INVALID");
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(pepper),
      {name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const hash=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(token))))
      .map(value=>value.toString(16).padStart(2,"0")).join("");
    const row=await this.db.prepare("SELECT task_id FROM mrai_tasks WHERE actor_id=? AND status='NEEDS_INPUT'")
      .bind(actorId).all();
    for(const item of row.results??[]) {
      const current=await this.get(item.task_id,actorId);
      const challenge=current?.lastInterpretation?.documentConsentChallenge;
      if(!challenge||challenge.identityId!==identityId||challenge.tokenHash!==hash||
        challenge.expiresAt<=this.clock()||challenge.issuedAtVersion!==current.stateVersion)continue;
      const {contextVaultObjectId,...prior}=current.lastInterpretation;
      const context={...prior,documentConsentChallenge:null,documentReviewConsent:decision,
        missingInformation:(prior.missingInformation??[]).filter(field=>field!=="documentReviewConsent"),
        clarificationQuestion:decision==="CONSENT"
          ?"Consent recorded. Your CV details may now be extracted for review. Nothing will be submitted."
          :"You declined CV extraction. Your document remains securely stored and no details have been extracted."};
      const stored=await this.vault.store({actorId,taskId:current.id,contentType:"application/json",
        filename:"task-context.json",data:new TextEncoder().encode(JSON.stringify(context)),
        metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
      if(!stored?.objectId)throw new CoreError("TASK_CONTEXT_VAULT_WRITE_INVALID");
      const now=this.clock(),eventId=this.id();
      const update=this.db.prepare(`UPDATE mrai_tasks SET state_version=state_version+1,interpretation_json=?,
        updated_at=?,last_event_id=? WHERE task_id=? AND actor_id=? AND state_version=? AND status='NEEDS_INPUT'`)
        .bind(encode({contextVaultObjectId:stored.objectId}),now,eventId,current.id,actorId,current.stateVersion);
      const audit=this.db.prepare(`INSERT INTO mrai_audit_events
        (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
        SELECT ?,?,?, ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mrai_tasks
          WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)`)
        .bind(eventId,actorId,current.id,decision==="CONSENT"?"DOCUMENT_EXTRACTION_CONSENT_GRANTED":"DOCUMENT_EXTRACTION_CONSENT_DECLINED",
          current.stateVersion,current.stateVersion+1,encode({scope:"EXTRACT_CV_DETAILS_FOR_APPLICATION_PREPARATION",
            confirmationSource:"WHATSAPP_DOCUMENT_CONSENT_FLOW"}),now,current.id,actorId,current.stateVersion+1,eventId);
      try {
        const results=await this.db.batch([update,audit]);
        if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)throw new CoreError("DOCUMENT_CONSENT_REPLAYED_OR_STALE");
      } catch(error) {
        try{await this.vault.delete({actorId,objectId:stored.objectId});}catch{}
        throw error;
      }
      if(contextVaultObjectId)try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
      return {decision,task:await this.get(current.id,actorId)};
    }
    throw new CoreError("DOCUMENT_CONSENT_CHALLENGE_INVALID_EXPIRED_OR_USED");
  }

  async readConsentedApplicationDocuments({taskId,actorId}) {
    const task=await this.get(taskId,actorId);
    if(!task||task.status!=="NEEDS_INPUT"||
      task.lastInterpretation?.documentReviewConsent!=="CONSENT"||
      task.lastInterpretation?.applicationDraft?.status!=="PREPARATION_ONLY")
      throw new CoreError("DOCUMENT_EXTRACTION_NOT_CONSENTED");
    const refs=task.lastInterpretation.applicationDraft.applicantDocuments??[];
    if(!refs.length)throw new CoreError("APPLICATION_DOCUMENT_NOT_FOUND");
    if(refs.length>3)throw new CoreError("APPLICATION_DOCUMENT_COUNT_EXCEEDED");
    const documents=[];
    for(const ref of refs) {
      if(typeof ref?.vaultObjectId!=="string")throw new CoreError("APPLICATION_DOCUMENT_REFERENCE_INVALID");
      const stored=await this.vault.read({actorId,objectId:ref.vaultObjectId});
      documents.push({bytes:stored.data,mimeType:ref.contentType});
    }
    return {task,documents};
  }

  async saveApplicantProfileProposal({taskId,actorId,expectedVersion,profile}) {
    if(!taskId||!actorId||!Number.isInteger(expectedVersion)||!profile||typeof profile!=="object")
      throw new CoreError("APPLICANT_PROFILE_INPUT_INVALID");
    const current=await this.get(taskId,actorId);
    if(!current||current.status!=="NEEDS_INPUT"||current.stateVersion!==expectedVersion||
      current.lastInterpretation?.documentReviewConsent!=="CONSENT"||
      current.lastInterpretation?.applicationDraft?.status!=="PREPARATION_ONLY")
      throw new CoreError("APPLICANT_PROFILE_TASK_STALE_OR_UNAUTHORISED");
    if(!this.vault)throw new CoreError("TASK_CONTEXT_VAULT_UNAVAILABLE");
    const allowed=["fullName","email","phone","location","professionalSummary","workExperience","qualifications","skills"];
    if(Object.keys(profile).some(key=>!allowed.includes(key)))throw new CoreError("APPLICANT_PROFILE_FIELDS_INVALID");
    const clean={};
    for(const key of allowed) {
      const value=profile[key];
      if(key==="workExperience"||key==="qualifications"||key==="skills") {
        if(!Array.isArray(value)||value.length>30||value.some(item=>typeof item!=="string"||item.length>1000))
          throw new CoreError("APPLICANT_PROFILE_LIST_INVALID");
        clean[key]=value.map(item=>item.trim()).filter(Boolean);
      } else {
        if(value!==null&&value!==undefined&&(typeof value!=="string"||value.length>2000))
          throw new CoreError("APPLICANT_PROFILE_VALUE_INVALID");
        clean[key]=typeof value==="string"?value.trim():null;
      }
    }
    const {contextVaultObjectId,...prior}=current.lastInterpretation;
    const context={...prior,applicantProfile:clean,missingInformation:["applicantProfileReview"],
      clarificationQuestion:"Please review the extracted applicant profile. Confirm it if accurate or decline it if it is not. Nothing has been submitted."};
    const stored=await this.vault.store({actorId,taskId,contentType:"application/json",filename:"task-context.json",
      data:new TextEncoder().encode(JSON.stringify(context)),
      metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
    if(!stored?.objectId)throw new CoreError("TASK_CONTEXT_VAULT_WRITE_INVALID");
    const eventId=this.id(),now=this.clock();
    const update=this.db.prepare(`UPDATE mrai_tasks SET state_version=state_version+1,interpretation_json=?,
      updated_at=?,last_event_id=? WHERE task_id=? AND actor_id=? AND state_version=? AND status='NEEDS_INPUT'`)
      .bind(encode({contextVaultObjectId:stored.objectId}),now,eventId,taskId,actorId,expectedVersion);
    const audit=this.db.prepare(`INSERT INTO mrai_audit_events
      (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
      SELECT ?,?,?, 'APPLICANT_PROFILE_PROPOSED',?,?,?,? WHERE EXISTS
      (SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)`)
      .bind(eventId,actorId,taskId,expectedVersion,expectedVersion+1,
        encode({profileEncrypted:true,source:"CONSENTED_DOCUMENT_EXTRACTION"}),now,
        taskId,actorId,expectedVersion+1,eventId);
    try {
      const results=await this.db.batch([update,audit]);
      if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)
        throw new CoreError("APPLICANT_PROFILE_STATE_CONFLICT");
    } catch(error) {
      try{await this.vault.delete({actorId,objectId:stored.objectId});}catch{}
      throw error;
    }
    if(contextVaultObjectId)try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
    return this.get(taskId,actorId);
  }

  async issueApplicantProfileReview({taskId,actorId,identityId,pepper,ttlMs=300000}) {
    if(!taskId||!actorId||!identityId||!pepper||!Number.isInteger(ttlMs)||ttlMs<1000||ttlMs>900000)throw new CoreError("APPLICANT_PROFILE_REVIEW_INPUT_INVALID");
    const current=await this.get(taskId,actorId);
    const profile=current?.lastInterpretation?.applicantProfile;
    if(!current||current.status!=="NEEDS_INPUT"||!profile||
      current.lastInterpretation.documentReviewConsent!=="CONSENT"||
      !current.lastInterpretation.missingInformation?.includes("applicantProfileReview")||
      profile.reviewStatus==="CONFIRMED")throw new CoreError("APPLICANT_PROFILE_REVIEW_NOT_EXPECTED");
    const profileHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
      new TextEncoder().encode(JSON.stringify(profile))))).map(v=>v.toString(16).padStart(2,"0")).join("");
    const token="prf_"+crypto.randomUUID().replaceAll("-","")+crypto.randomUUID().replaceAll("-","");
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(pepper),
      {name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const tokenHash=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(token))))
      .map(v=>v.toString(16).padStart(2,"0")).join("");
    const {contextVaultObjectId,...prior}=current.lastInterpretation;
    const context={...prior,applicantProfileReviewChallenge:{tokenHash,identityId,profileHash,
      expiresAt:this.clock()+ttlMs,issuedAtVersion:current.stateVersion+1}};
    const stored=await this.vault.store({actorId,taskId,contentType:"application/json",filename:"task-context.json",
      data:new TextEncoder().encode(JSON.stringify(context)),metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
    if(typeof stored?.objectId!=="string"||!stored.objectId)throw new CoreError("TASK_CONTEXT_VAULT_WRITE_INVALID");
    const eventId=this.id(),now=this.clock();
    const update=this.db.prepare(`UPDATE mrai_tasks SET state_version=state_version+1,interpretation_json=?,
      updated_at=?,last_event_id=? WHERE task_id=? AND actor_id=? AND state_version=? AND status='NEEDS_INPUT'`)
      .bind(encode({contextVaultObjectId:stored.objectId}),now,eventId,taskId,actorId,current.stateVersion);
    const audit=this.db.prepare(`INSERT INTO mrai_audit_events
      (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
      SELECT ?,?,?, 'APPLICANT_PROFILE_REVIEW_REQUESTED',?,?,?,? WHERE EXISTS
      (SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)`)
      .bind(eventId,actorId,taskId,current.stateVersion,current.stateVersion+1,
        encode({profileHash,identityId,expiresAt:now+ttlMs}),now,taskId,actorId,current.stateVersion+1,eventId);
    try {
      const results=await this.db.batch([update,audit]);
      if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)throw new CoreError("APPLICANT_PROFILE_REVIEW_STATE_CONFLICT");
    } catch(error) {
      try{await this.vault.delete({actorId,objectId:stored.objectId});}catch{}
      throw error;
    }
    if(contextVaultObjectId)try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
    return {token,task:await this.get(taskId,actorId)};
  }

  async consumeApplicantProfileReview({token,actorId,identityId,pepper,decision}) {
    if(!token||!actorId||!identityId||!pepper||!["CONFIRM","DECLINE"].includes(decision))
      throw new CoreError("APPLICANT_PROFILE_REVIEW_RESPONSE_INVALID");
    const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(pepper),
      {name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const tokenHash=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(token))))
      .map(v=>v.toString(16).padStart(2,"0")).join("");
    const rows=await this.db.prepare("SELECT task_id FROM mrai_tasks WHERE actor_id=? AND status='NEEDS_INPUT'").bind(actorId).all();
    for(const row of rows.results??[]) {
      const current=await this.get(row.task_id,actorId);
      const challenge=current?.lastInterpretation?.applicantProfileReviewChallenge;
      if(!challenge||challenge.tokenHash!==tokenHash||challenge.identityId!==identityId||
        challenge.expiresAt<=this.clock()||challenge.issuedAtVersion!==current.stateVersion)continue;
      const profile=current.lastInterpretation.applicantProfile;
      const profileHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
        new TextEncoder().encode(JSON.stringify(profile))))).map(v=>v.toString(16).padStart(2,"0")).join("");
      if(profileHash!==challenge.profileHash)throw new CoreError("APPLICANT_PROFILE_CHANGED_SINCE_REVIEW");
      const vacancy=current.lastInterpretation.applicationDraft?.vacancy;
      if(!vacancy?.id||typeof vacancy.id!=="string")
        throw new CoreError("APPLICANT_PROFILE_VACANCY_BINDING_MISSING");
      const {contextVaultObjectId,...prior}=current.lastInterpretation;
      const profileHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",
        new TextEncoder().encode(JSON.stringify(profile))))).map(v=>v.toString(16).padStart(2,"0")).join("");
      const updatedProfile={...profile,reviewStatus:decision==="CONFIRM"?"CONFIRMED":"DECLINED",
        confirmedForVacancyId:decision==="CONFIRM"?vacancy.id:null,
        confirmedProfileHash:decision==="CONFIRM"?profileHash:null};
      const context={...prior,applicantProfile:updatedProfile,applicantProfileReviewChallenge:null,
        missingInformation:[],
        clarificationQuestion:decision==="CONFIRM"
          ?"Your applicant profile is confirmed for this selected vacancy. It is still not an application approval or submission."
          :"You declined this extracted profile. It will not be used for an application."};
      const stored=await this.vault.store({actorId,taskId:current.id,contentType:"application/json",filename:"task-context.json",
        data:new TextEncoder().encode(JSON.stringify(context)),metadata:{purpose:"complete-task-interpretation",schemaVersion:1}});
      const eventId=this.id(),now=this.clock();
      const update=this.db.prepare(`UPDATE mrai_tasks SET state_version=state_version+1,interpretation_json=?,
        updated_at=?,last_event_id=? WHERE task_id=? AND actor_id=? AND state_version=? AND status='NEEDS_INPUT'`)
        .bind(encode({contextVaultObjectId:stored.objectId}),now,eventId,current.id,actorId,current.stateVersion);
      const audit=this.db.prepare(`INSERT INTO mrai_audit_events
        (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
        SELECT ?,?,?, ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM mrai_tasks
          WHERE task_id=? AND actor_id=? AND state_version=? AND last_event_id=?)`)
        .bind(eventId,actorId,current.id,"APPLICANT_PROFILE_"+decision,current.stateVersion,current.stateVersion+1,
          encode({profileHash,identityId,source:"WHATSAPP_PROFILE_REVIEW_FLOW"}),now,
          current.id,actorId,current.stateVersion+1,eventId);
      try {
        const results=await this.db.batch([update,audit]);
        if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)throw new CoreError("APPLICANT_PROFILE_REVIEW_REPLAYED_OR_STALE");
      } catch(error) {
        try{await this.vault.delete({actorId,objectId:stored.objectId});}catch{}
        throw error;
      }
      if(contextVaultObjectId)try{await this.vault.delete({actorId,objectId:contextVaultObjectId});}catch{}
      return {decision,task:await this.get(current.id,actorId)};
    }
    throw new CoreError("APPLICANT_PROFILE_REVIEW_CHALLENGE_INVALID_EXPIRED_OR_USED");
  }

  async recordConsent({ actorId,taskId,action,target,payloadHash,purpose,confirmationSource,ttlMs=900000 }) {
    if (![actorId,taskId,action,target,payloadHash,purpose,confirmationSource].every(Boolean)) {
      throw new CoreError("CONSENT_EVIDENCE_INCOMPLETE");
    }
    if (!(await this.get(taskId,actorId))) throw new CoreError("TASK_NOT_FOUND");
    const now=this.clock(), consentId=this.id();
    await this.db.prepare(`INSERT INTO mrai_consent_evidence
      (consent_id,actor_id,task_id,action,target,payload_hash,purpose,confirmation_source,granted_at,expires_at)
      VALUES(?,?,?,?,?,?,?,?,?,?)`).bind(consentId,actorId,taskId,action,target,payloadHash,purpose,
        confirmationSource,now,now+ttlMs).run();
    return { consentId, expiresAt: now+ttlMs };
  }

  async createApproval({ actorId,taskId,action,target,payloadHash,stateVersion,ttlMs=300000 }) {
    if (![actorId,taskId,action,target,payloadHash].every(Boolean) || !Number.isInteger(stateVersion)) {
      throw new CoreError("APPROVAL_EVIDENCE_INCOMPLETE");
    }
    const task=await this.get(taskId,actorId);
    if (!task || task.stateVersion!==stateVersion) throw new CoreError("APPROVAL_TASK_VERSION_MISMATCH");
    const now=this.clock(), approvalId=this.id();
    await this.db.prepare(`INSERT INTO mrai_action_approvals
      (approval_id,actor_id,task_id,action,target,payload_hash,state_version,expires_at,status,created_at)
      VALUES(?,?,?,?,?,?,?,?, 'PENDING',?)`).bind(approvalId,actorId,taskId,action,target,payloadHash,
        stateVersion,now+ttlMs,now).run();
    return { approvalId,expiresAt:now+ttlMs,stateVersion };
  }

  async consumeApproval({ approvalId,actorId,taskId,action,target,payloadHash,stateVersion }) {
    if (![approvalId,actorId,taskId,action,target,payloadHash].every(Boolean) || !Number.isInteger(stateVersion)) {
      throw new CoreError("APPROVAL_EVIDENCE_INCOMPLETE");
    }
    const now=this.clock();
    const result=await this.db.prepare(`UPDATE mrai_action_approvals SET status='CONSUMED',consumed_at=?
      WHERE approval_id=? AND actor_id=? AND task_id=? AND action=? AND target=? AND payload_hash=?
      AND state_version=? AND status='PENDING' AND expires_at>?
      AND EXISTS(SELECT 1 FROM mrai_tasks t WHERE t.task_id=? AND t.actor_id=? AND t.state_version=?)`)
      .bind(now,approvalId,actorId,taskId,action,target,payloadHash,stateVersion,now,taskId,actorId,stateVersion).run();
    if (result.meta?.changes!==1) throw new CoreError("APPROVAL_INVALID_STALE_OR_ALREADY_USED");
    return { consumed:true,approvalId,consumedAt:now };
  }
}
