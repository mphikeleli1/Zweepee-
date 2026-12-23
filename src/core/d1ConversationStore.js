import { CoreError } from "./index.js";

export class D1ConversationStore {
  constructor(db,taskStore){if(!db?.prepare||!taskStore)throw new CoreError("CONVERSATION_STORE_DEPENDENCY_MISSING");this.db=db;this.tasks=taskStore;}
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
