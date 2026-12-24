import { CoreError } from "./index.js";

export class D1ConversationStore {
  constructor(db,taskStore){if(!db?.prepare||!taskStore)throw new CoreError("CONVERSATION_STORE_DEPENDENCY_MISSING");this.db=db;this.tasks=taskStore;}
  async startNewTask({actorId,identityId,expectedTaskId,capability="PERSONAL_ASSISTANCE"}) {
    if(!actorId||!identityId||!expectedTaskId||!capability)
      throw new CoreError("CONVERSATION_TASK_SWITCH_INPUT_INVALID");
    const previous=await this.tasks.get(expectedTaskId,actorId);
    if(!previous)throw new CoreError("CONVERSATION_PREVIOUS_TASK_NOT_FOUND");
    if(previous.status!=="NEEDS_INPUT")throw new CoreError("CONVERSATION_TASK_NOT_PARKABLE");
    const created=await this.tasks.create({actorId,capability});
    const now=Date.now(),eventId=crypto.randomUUID();
    const update=this.db.prepare(`UPDATE mrai_channel_conversations SET active_task_id=?,updated_at=?
      WHERE identity_id=? AND actor_id=? AND active_task_id=?
      AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status='NEEDS_INPUT' AND state_version=?)`)
      .bind(created.id,now,identityId,actorId,expectedTaskId,expectedTaskId,actorId,previous.stateVersion);
    const audit=this.db.prepare(`INSERT INTO mrai_audit_events
      (event_id,actor_id,task_id,event_type,from_version,to_version,evidence_json,created_at)
      SELECT ?,?,?, 'TASK_SWITCHED',?,?,?,?
      WHERE EXISTS(SELECT 1 FROM mrai_channel_conversations
        WHERE identity_id=? AND actor_id=? AND active_task_id=?)`)
      .bind(eventId,actorId,expectedTaskId,previous.stateVersion,previous.stateVersion,
        JSON.stringify({toTaskId:created.id,capability}),now,identityId,actorId,created.id);
    const results=await this.db.batch([update,audit]);
    if(results.some(result=>result?.meta?.changes!==1)) {
      await this.db.prepare(`DELETE FROM mrai_tasks WHERE task_id=? AND actor_id=?
        AND status='NEEDS_INPUT' AND state_version=1`).bind(created.id,actorId).run();
      throw new CoreError("CONVERSATION_ACTIVE_TASK_CONFLICT");
    }
    return created;
  }
  async rollbackNewTaskSwitch({actorId,identityId,previousTaskId,newTaskId,previousVersion}) {
    if(!actorId||!identityId||!previousTaskId||!newTaskId||!Number.isInteger(previousVersion))
      throw new CoreError("CONVERSATION_ROLLBACK_INPUT_INVALID");
    const rollback=await this.db.prepare(`UPDATE mrai_channel_conversations SET active_task_id=?,updated_at=?
      WHERE identity_id=? AND actor_id=? AND active_task_id=?
      AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status='NEEDS_INPUT' AND state_version=?)
      AND EXISTS(SELECT 1 FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status='NEEDS_INPUT'
        AND state_version=1 AND interpretation_json IS NULL)`)
      .bind(previousTaskId,Date.now(),identityId,actorId,newTaskId,previousTaskId,actorId,previousVersion,newTaskId,actorId).run();
    if(rollback.meta?.changes!==1)return false;
    await this.db.prepare(`DELETE FROM mrai_tasks WHERE task_id=? AND actor_id=? AND status='NEEDS_INPUT'
      AND state_version=1 AND interpretation_json IS NULL
      AND EXISTS(SELECT 1 FROM mrai_channel_conversations WHERE identity_id=? AND actor_id=? AND active_task_id=?)`)
      .bind(newTaskId,actorId,identityId,actorId,previousTaskId).run();
    return true;
  }
  async getActiveTask({actorId,identityId}) {
    if(!actorId||!identityId)throw new CoreError("CONVERSATION_IDENTITY_REQUIRED");
    const row=await this.db.prepare("SELECT active_task_id FROM mrai_channel_conversations WHERE identity_id=? AND actor_id=?")
      .bind(identityId,actorId).first();
    if(row?.active_task_id) {
      const task=await this.tasks.get(row.active_task_id,actorId);
      if(task&&!["COMPLETED","CANCELLED","FAILED"].includes(task.status))return task;
    }
    const created=await this.tasks.create({actorId,capability:"PERSONAL_ASSISTANCE"});
    const result=await this.db.prepare(`INSERT INTO mrai_channel_conversations(identity_id,actor_id,active_task_id,updated_at)
      VALUES(?,?,?,?) ON CONFLICT(identity_id) DO UPDATE SET active_task_id=excluded.active_task_id,
      updated_at=excluded.updated_at WHERE mrai_channel_conversations.actor_id=excluded.actor_id
      AND (mrai_channel_conversations.active_task_id IS NULL OR mrai_channel_conversations.active_task_id=?)`)
      .bind(identityId,actorId,created.id,Date.now(),row?.active_task_id??null).run();
    if(result.meta?.changes===1)return created;
    const current=await this.db.prepare("SELECT active_task_id FROM mrai_channel_conversations WHERE identity_id=? AND actor_id=?")
      .bind(identityId,actorId).first();
    const active=current?.active_task_id?await this.tasks.get(current.active_task_id,actorId):null;
    if(!active)throw new CoreError("CONVERSATION_ACTIVE_TASK_CONFLICT");
    return active;
  }
}
