-- Restaurant preparation SLA and durable escalation milestones.
-- Defaults are service targets, not a declaration that food is ready.
ALTER TABLE restaurant_menus ADD COLUMN prep_time_minutes INTEGER NOT NULL DEFAULT 30
  CHECK (prep_time_minutes BETWEEN 10 AND 180);

ALTER TABLE restaurant_orders ADD COLUMN restaurant_accepted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_target_minutes INTEGER NOT NULL DEFAULT 30
  CHECK (prep_target_minutes BETWEEN 10 AND 180);
ALTER TABLE restaurant_orders ADD COLUMN prep_started_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_deadline_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_start_owner_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_start_owner_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_start_owner_notice_error TEXT;
ALTER TABLE restaurant_orders ADD COLUMN prep_status TEXT NOT NULL DEFAULT 'NOT_STARTED'
  CHECK (prep_status IN ('NOT_STARTED','PREPARING','READY','DELAYED','OVERDUE','ESCALATED','UNRESOLVED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_revised_deadline_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_delay_customer_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_delay_customer_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_delay_customer_notice_error TEXT;
ALTER TABLE restaurant_orders ADD COLUMN prep_customer_20_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_customer_20_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_20_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_owner_20_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_customer_30_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_customer_30_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_30_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_owner_30_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_40_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_owner_40_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_customer_45_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_customer_45_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_45_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (prep_owner_45_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));

CREATE INDEX IF NOT EXISTS idx_restaurant_orders_prep_deadline
  ON restaurant_orders(prep_status, prep_deadline_at, status);
