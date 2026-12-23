CREATE TABLE IF NOT EXISTS mrai_channel_conversations (
 identity_id TEXT PRIMARY KEY REFERENCES mrai_channel_identities(identity_id),
 actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 active_task_id TEXT REFERENCES mrai_tasks(task_id), updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mrai_conversation_actor ON mrai_channel_conversations(actor_id,updated_at);
