-- Persist the complete food basket rather than only its first line item.
ALTER TABLE restaurant_orders ADD COLUMN items_json TEXT NOT NULL DEFAULT '[]';
UPDATE restaurant_orders
SET items_json = json_array(json_object(
  'id', 'legacy-single-item',
  'name', item_name,
  'priceCents', item_price_cents,
  'quantity', 1
))
WHERE items_json='[]' AND item_name IS NOT NULL AND item_price_cents > 0;
