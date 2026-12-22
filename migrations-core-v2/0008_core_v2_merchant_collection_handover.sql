-- Record customer-confirmed collection handover without treating it as merchant proof.
ALTER TABLE core_v2_merchant_orders ADD COLUMN collection_handover_status TEXT NOT NULL DEFAULT 'NOT_COLLECTED'
  CHECK (collection_handover_status IN ('NOT_COLLECTED','CUSTOMER_CONFIRMED'));
ALTER TABLE core_v2_merchant_orders ADD COLUMN collection_handover_at INTEGER;
ALTER TABLE core_v2_merchant_orders ADD COLUMN collection_handover_event_id TEXT;
CREATE UNIQUE INDEX idx_core_v2_merchant_collection_event
  ON core_v2_merchant_orders(collection_handover_event_id)
  WHERE collection_handover_event_id IS NOT NULL;
