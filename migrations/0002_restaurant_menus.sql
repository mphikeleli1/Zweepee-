CREATE TABLE IF NOT EXISTS restaurant_menus (
  restaurant_id TEXT PRIMARY KEY,
  owner_phone TEXT NOT NULL UNIQUE,
  restaurant_name TEXT NOT NULL,
  items_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT',
  confirmed_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_restaurant_menus_status ON restaurant_menus(status, updated_at);
