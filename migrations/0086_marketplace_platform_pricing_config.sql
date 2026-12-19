-- Central editable platform pricing and immutable change history.
CREATE TABLE IF NOT EXISTS pricing_config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pricing_config_audit (
  audit_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  changes_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO pricing_config (key,value,description,updated_at) VALUES
('STORE_GOODS_MARKUP_PERCENT','0','percent',0),
('STORE_TRANSPORT_MARGIN_LOW_PERCENT','10','percent',0),
('STORE_TRANSPORT_MARGIN_HIGH_PERCENT','20','percent',0),
('STORE_CART_THRESHOLD_CENTS','10000','cents',0),
('P2P_GOODS_COMMISSION_PERCENT','5','percent',0),
('P2P_TRANSPORT_MARGIN_PERCENT','20','percent',0),
('TRANSPORT_ONLY_MARGIN_PERCENT','20','percent',0),
('JOB_MATCHING_FLAT_FEE_CENTS','0','cents; employment remains free',0),
('SERVICE_REFERRAL_COMMISSION_PERCENT','5','percent',0),
('NON_AFFILIATE_SERVICE_FEE_CENTS','1000','cents',0),
('CONCIERGE_FLIGHT_FEE_CENTS','0','cents',0),
('PAYMENT_PROCESSING_FEE_CENTS','250','cents; provider pass-through must be separately disclosed',0),
('PAYFAST_ZERO_FEE_THRESHOLD_CENTS','300000','cents',0),
('MARKETPLACE_COMMISSION_BPS','200','basis_points; seller-funded sale price only',0),
('MARKETPLACE_LISTING_FEE_CENTS','0','cents; basic listings remain free',0),
('MARKETPLACE_SELLER_SUBSCRIPTION_CENTS','0','cents; disabled until offered',0),
('MARKETPLACE_BUSINESS_SUBSCRIPTION_CENTS','0','cents; disabled until offered',0),
('MARKETPLACE_COURIER_MARKUP_BPS','2000','basis_points; separate from seller commission and courier pass-through',0),
('PLATFORM_FIXED_SERVICE_FEE_CENTS','0','cents; disabled until deliberately enabled',0),
('PLATFORM_SERVICE_FEE_BPS','500','basis_points; initial 5 percent rate, adjustable by admin',0),
('MARKETPLACE_PROMOTION_BOOST_CENTS','0','cents; disabled until priced',0),
('MARKETPLACE_PROMOTION_FEATURED_CENTS','0','cents; disabled until priced',0),
('MARKETPLACE_PROMOTION_LOCAL_CENTS','0','cents; disabled until priced',0),
('MARKETPLACE_PROMOTION_CATEGORY_CENTS','0','cents; disabled until priced',0),
('MARKETPLACE_PROMOTION_BUSINESS_CENTS','0','cents; disabled until priced',0);
