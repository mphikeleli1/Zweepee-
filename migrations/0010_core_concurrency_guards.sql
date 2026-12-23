ALTER TABLE mrai_tasks ADD COLUMN active_plan_id TEXT REFERENCES mrai_action_plans(plan_id);
ALTER TABLE mrai_tasks ADD COLUMN last_event_id TEXT;
CREATE INDEX IF NOT EXISTS mrai_task_active_plan ON mrai_tasks(active_plan_id,status);
