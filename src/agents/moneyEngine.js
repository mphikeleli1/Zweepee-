/**
 * YIELD_PERSONA_ENGINE & 200 Money-Making Flows
 *
 * Implements:
 * 1. The Millionaire Test: Filters yield based on user's Passport.
 *    - Student/Jobseeker: Threshold R20 (show everything)
 *    - Middle-Income: Threshold R500 (hide small wins)
 *    - Business/High-Net-Worth: Threshold R5,000 (only high-yield recoveries and tenders)
 * 2. 3-Tier Risk System:
 *    - Tier 1 (Auto): Silent scanning (tenders, unclaimed money)
 *    - Tier 2 (Batch): Small wins under R200 grouped into weekly Pulse ("I found R450 this week. Tap to claim all")
 *    - Tier 3 (Approve): Binding actions over R200 require a one-tap approval
 * 3. 200 Flows:
 *    - PERSONAL_MONEY_ENGINE (100 Flows across 7 categories)
 *    - BUSINESS_MONEY_ENGINE (100 Flows across 7 categories)
 */

export const PERSONAL_MONEY_FLOWS = Object.freeze([
  // Unclaimed & Govt (15)
  { id: 'pm_gov_01', name: "Guardian's Fund Unclaimed Inheritance", category: 'Unclaimed & Govt', randAmount: 18500, tier: 1 },
  { id: 'pm_gov_02', name: 'Unclaimed Retirement / Pension Benefits', category: 'Unclaimed & Govt', randAmount: 34200, tier: 1 },
  { id: 'pm_gov_03', name: 'SARS Income Tax Overpayment Refund', category: 'Unclaimed & Govt', randAmount: 4850, tier: 1 },
  { id: 'pm_gov_04', name: 'UIF Unemployment Back-Pay Claim', category: 'Unclaimed & Govt', randAmount: 7200, tier: 1 },
  { id: 'pm_gov_05', name: 'Unclaimed JSE Shareholder Dividends', category: 'Unclaimed & Govt', randAmount: 1250, tier: 1 },
  { id: 'pm_gov_06', name: 'Forgotten Life / Funeral Insurance Policy Pay', category: 'Unclaimed & Govt', randAmount: 15000, tier: 1 },
  { id: 'pm_gov_07', name: 'SASSA Retroactive Grant Back-Pay', category: 'Unclaimed & Govt', randAmount: 2100, tier: 1 },
  { id: 'pm_gov_08', name: 'Road Accident Fund (RAF) Direct Payout', category: 'Unclaimed & Govt', randAmount: 45000, tier: 3 },
  { id: 'pm_gov_09', name: 'Municipal Overcharged Rates & Taxes Refund', category: 'Unclaimed & Govt', randAmount: 3100, tier: 1 },
  { id: 'pm_gov_10', name: 'Municipal Valuation Roll Objection Savings', category: 'Unclaimed & Govt', randAmount: 1800, tier: 2 },
  { id: 'pm_gov_11', name: 'Section 6A/6B Medical Tax Credit Rebate', category: 'Unclaimed & Govt', randAmount: 2450, tier: 1 },
  { id: 'pm_gov_12', name: 'Post Office / Postbank Dormant Account Refund', category: 'Unclaimed & Govt', randAmount: 850, tier: 2 },
  { id: 'pm_gov_13', name: 'Eskom Electricity Deposit Refund on Relocation', category: 'Unclaimed & Govt', randAmount: 1200, tier: 2 },
  { id: 'pm_gov_14', name: 'Compensation Fund (COIDA) Unpaid Medical Reimbursement', category: 'Unclaimed & Govt', randAmount: 5600, tier: 1 },
  { id: 'pm_gov_15', name: 'National Housing Finance Indigent Subsidy Back-Pay', category: 'Unclaimed & Govt', randAmount: 9500, tier: 1 },

  // Gigs & Employment (15)
  { id: 'pm_gig_01', name: 'Weekend Event Staff / Ushering Shift', category: 'Gigs & Employment', randAmount: 650, tier: 3 },
  { id: 'pm_gig_02', name: 'Local Bakkie Loading / Moving Assistance Gig', category: 'Gigs & Employment', randAmount: 450, tier: 3 },
  { id: 'pm_gig_03', name: 'Remote Data Capture & Spreadsheet Cleansing', category: 'Gigs & Employment', randAmount: 350, tier: 3 },
  { id: 'pm_gig_04', name: 'On-Demand Local Courier Delivery Run', category: 'Gigs & Employment', randAmount: 280, tier: 3 },
  { id: 'pm_gig_05', name: 'High School Matric Maths / Science Tutoring Hour', category: 'Gigs & Employment', randAmount: 250, tier: 3 },
  { id: 'pm_gig_06', name: 'Freelance Article Writing & Proofreading Task', category: 'Gigs & Employment', randAmount: 400, tier: 3 },
  { id: 'pm_gig_07', name: 'Handyman Plumbing / Minor Repair Micro-Task', category: 'Gigs & Employment', randAmount: 500, tier: 3 },
  { id: 'pm_gig_08', name: 'Retail Mall Brand Ambassador Activation Day', category: 'Gigs & Employment', randAmount: 700, tier: 3 },
  { id: 'pm_gig_09', name: 'Weekend Home Caregiving & Companion Support Shift', category: 'Gigs & Employment', randAmount: 850, tier: 3 },
  { id: 'pm_gig_10', name: 'Event Photography & Photo Editing Gig', category: 'Gigs & Employment', randAmount: 1200, tier: 3 },
  { id: 'pm_gig_11', name: 'Local House & Pet Sitting Weekend Stay', category: 'Gigs & Employment', randAmount: 600, tier: 3 },
  { id: 'pm_gig_12', name: 'Garden Maintenance & Lawn Care Afternoon Job', category: 'Gigs & Employment', randAmount: 350, tier: 3 },
  { id: 'pm_gig_13', name: 'Transcription of Audio Interviews & Notes', category: 'Gigs & Employment', randAmount: 300, tier: 3 },
  { id: 'pm_gig_14', name: 'Catering Kitchen Prep & Serving Shift', category: 'Gigs & Employment', randAmount: 500, tier: 3 },
  { id: 'pm_gig_15', name: 'Digital Flyer & Social Media Poster Design Task', category: 'Gigs & Employment', randAmount: 250, tier: 3 },

  // Arbitrage & Flips (15)
  { id: 'pm_arb_01', name: 'Reselling Retail Clearance Inventory Online', category: 'Arbitrage & Flips', randAmount: 850, tier: 3 },
  { id: 'pm_arb_02', name: 'Selling Homemade Baked Goods & Meal Prep', category: 'Arbitrage & Flips', randAmount: 450, tier: 3 },
  { id: 'pm_arb_03', name: 'Bulk Wholesale Airtime Voucher Resale', category: 'Arbitrage & Flips', randAmount: 320, tier: 2 },
  { id: 'pm_arb_04', name: 'Print-on-Demand T-Shirt & Mug Dropshipping', category: 'Arbitrage & Flips', randAmount: 600, tier: 3 },
  { id: 'pm_arb_05', name: 'Pre-Owned Smartphone Refurbishment & Flip', category: 'Arbitrage & Flips', randAmount: 1400, tier: 3 },
  { id: 'pm_arb_06', name: 'TikTok Shop / Social Commerce Dropship Campaign', category: 'Arbitrage & Flips', randAmount: 950, tier: 3 },
  { id: 'pm_arb_07', name: 'Home-Based Hair Braiding & Nail Styling Studio', category: 'Arbitrage & Flips', randAmount: 550, tier: 3 },
  { id: 'pm_arb_08', name: 'Driveway Mobile Car Wash & Detailing Service', category: 'Arbitrage & Flips', randAmount: 350, tier: 3 },
  { id: 'pm_arb_09', name: 'Renting Out Unused Driveway / Secure Parking Spot', category: 'Arbitrage & Flips', randAmount: 750, tier: 3 },
  { id: 'pm_arb_10', name: 'Peer-to-Peer Daily Tool & Equipment Hire', category: 'Arbitrage & Flips', randAmount: 400, tier: 3 },
  { id: 'pm_arb_11', name: 'Flipping Thrifted Vintage Clothing & Sneakers', category: 'Arbitrage & Flips', randAmount: 650, tier: 3 },
  { id: 'pm_arb_12', name: 'Trailer / Bakkie Daily Rental to Neighbors', category: 'Arbitrage & Flips', randAmount: 800, tier: 3 },
  { id: 'pm_arb_13', name: 'Reselling Bulk Uncut Fresh Flowers & Plants', category: 'Arbitrage & Flips', randAmount: 500, tier: 3 },
  { id: 'pm_arb_14', name: 'Custom Beaded Craft & African Art Export Flip', category: 'Arbitrage & Flips', randAmount: 900, tier: 3 },
  { id: 'pm_arb_15', name: 'Pallet Furniture Upcycling & Local Sale', category: 'Arbitrage & Flips', randAmount: 1100, tier: 3 },

  // Hidden Savings (15)
  { id: 'pm_sav_01', name: 'Switch to Low-Fee Bank (Capitec/TymeBank)', category: 'Hidden Savings', randAmount: 180, tier: 2 },
  { id: 'pm_sav_02', name: 'Optimize Medical Aid Plan to Hospital Cover', category: 'Hidden Savings', randAmount: 1200, tier: 3 },
  { id: 'pm_sav_03', name: 'Cancel Unused Virgin Active / Planet Fitness Gym', category: 'Hidden Savings', randAmount: 450, tier: 3 },
  { id: 'pm_sav_04', name: 'Downgrade Fibre / LTE Home Internet Package', category: 'Hidden Savings', randAmount: 300, tier: 2 },
  { id: 'pm_sav_05', name: 'Switch Prescription Drugs to Generic Equivalents', category: 'Hidden Savings', randAmount: 280, tier: 2 },
  { id: 'pm_sav_06', name: 'Re-Quote & Refinance Vehicle Short-Term Insurance', category: 'Hidden Savings', randAmount: 650, tier: 3 },
  { id: 'pm_sav_07', name: 'Public School Annual Fee Exemption Application', category: 'Hidden Savings', randAmount: 3800, tier: 3 },
  { id: 'pm_sav_08', name: 'Switch Postpaid Electricity Meter to Prepaid', category: 'Hidden Savings', randAmount: 550, tier: 3 },
  { id: 'pm_sav_09', name: 'Join Wholesale Bulk Buying Grocery Pool', category: 'Hidden Savings', randAmount: 420, tier: 2 },
  { id: 'pm_sav_10', name: 'Cancel Duplicate Funeral Policy Overlap', category: 'Hidden Savings', randAmount: 220, tier: 2 },
  { id: 'pm_sav_11', name: 'Audit Life Insurance Premium Loading Removal', category: 'Hidden Savings', randAmount: 480, tier: 3 },
  { id: 'pm_sav_12', name: 'Audit Bank Debit Order Service Charges', category: 'Hidden Savings', randAmount: 140, tier: 2 },
  { id: 'pm_sav_13', name: 'Cancel Credit Card Credit-Life Protection Fee', category: 'Hidden Savings', randAmount: 190, tier: 2 },
  { id: 'pm_sav_14', name: 'Optimise Cellphone SIM-Only Data Contract', category: 'Hidden Savings', randAmount: 250, tier: 2 },
  { id: 'pm_sav_15', name: 'Home Geyser Blanket & Timer Electricity Reduction', category: 'Hidden Savings', randAmount: 350, tier: 2 },

  // Data & Surveys (15)
  { id: 'pm_dat_01', name: 'Nielsen South Africa Consumer Panel Participation', category: 'Data & Surveys', randAmount: 150, tier: 2 },
  { id: 'pm_dat_02', name: 'Mobile App Usability & Bug Testing Session', category: 'Data & Surveys', randAmount: 220, tier: 2 },
  { id: 'pm_dat_03', name: 'AI Language Model Voice Dataset Contribution', category: 'Data & Surveys', randAmount: 300, tier: 2 },
  { id: 'pm_dat_04', name: 'Anonymous Health & Medical Research Data Sharing', category: 'Data & Surveys', randAmount: 400, tier: 2 },
  { id: 'pm_dat_05', name: 'Local Traffic Mapping & Transit Route Telemetry', category: 'Data & Surveys', randAmount: 180, tier: 2 },
  { id: 'pm_dat_06', name: 'Retail Shopping Slip Receipt Scanning Reward', category: 'Data & Surveys', randAmount: 60, tier: 2 },
  { id: 'pm_dat_07', name: 'Consumer Packaged Goods Product Testing Panel', category: 'Data & Surveys', randAmount: 250, tier: 2 },
  { id: 'pm_dat_08', name: 'Verified Job Seeker Recruitment Referral Bonus', category: 'Data & Surveys', randAmount: 500, tier: 3 },
  { id: 'pm_dat_09', name: 'Banking Account Opening Referral Reward', category: 'Data & Surveys', randAmount: 150, tier: 2 },
  { id: 'pm_dat_10', name: 'Short-Term Insurance Verification Referral', category: 'Data & Surveys', randAmount: 250, tier: 2 },
  { id: 'pm_dat_11', name: 'Fibre Home Broadband Referral Payout', category: 'Data & Surveys', randAmount: 300, tier: 2 },
  { id: 'pm_dat_12', name: 'Retail Brand Feedback & Mystery Shopping Survey', category: 'Data & Surveys', randAmount: 200, tier: 2 },
  { id: 'pm_dat_13', name: 'Vehicle Telemetry Driving Habit Score Reward', category: 'Data & Surveys', randAmount: 280, tier: 2 },
  { id: 'pm_dat_14', name: 'Academic Dissertation Market Research Response', category: 'Data & Surveys', randAmount: 100, tier: 2 },
  { id: 'pm_dat_15', name: 'Local Township Brand Perception Survey Response', category: 'Data & Surveys', randAmount: 120, tier: 2 },

  // Spot the Rand (15)
  { id: 'pm_spt_01', name: 'Recover Forgotten Unredeemed Electricity Meter Tokens', category: 'Spot the Rand', randAmount: 250, tier: 2 },
  { id: 'pm_spt_02', name: 'Audit Expired & Dormant Retail Gift Card Balances', category: 'Spot the Rand', randAmount: 350, tier: 2 },
  { id: 'pm_spt_03', name: 'Cancel Auto-Renewing Free App Store Trials', category: 'Spot the Rand', randAmount: 120, tier: 2 },
  { id: 'pm_spt_04', name: 'Review Recurring Apple / Google Play Subscriptions', category: 'Spot the Rand', randAmount: 180, tier: 2 },
  { id: 'pm_spt_05', name: 'Close Dormant Bank Accounts & Transfer Balance', category: 'Spot the Rand', randAmount: 420, tier: 2 },
  { id: 'pm_spt_06', name: 'Reclaim Old Unrefunded Rental Deposit & Interest', category: 'Spot the Rand', randAmount: 4500, tier: 3 },
  { id: 'pm_spt_07', name: 'Claim Compensation for Cancelled / Delayed Flight', category: 'Spot the Rand', randAmount: 2200, tier: 3 },
  { id: 'pm_spt_08', name: 'Find Lost Rewards & Bank Loyalty Points (eBucks/Avios)', category: 'Spot the Rand', randAmount: 850, tier: 2 },
  { id: 'pm_spt_09', name: 'Reclaim Retail Loyalty Store Credit (Dis-Chem/Clicks)', category: 'Spot the Rand', randAmount: 210, tier: 2 },
  { id: 'pm_spt_10', name: 'Find Generic Aftermarket Auto Parts Alternative', category: 'Spot the Rand', randAmount: 950, tier: 3 },
  { id: 'pm_spt_11', name: 'Recover Medical Scheme Chronic Medicine Co-Payment Overcharge', category: 'Spot the Rand', randAmount: 780, tier: 2 },
  { id: 'pm_spt_12', name: 'Identify Overcharged Vehicle License Renewal Service Fees', category: 'Spot the Rand', randAmount: 150, tier: 2 },
  { id: 'pm_spt_13', name: 'Reclaim Telkom / Fibre Line Cancellation Pro-Rata Credit', category: 'Spot the Rand', randAmount: 320, tier: 2 },
  { id: 'pm_spt_14', name: 'Audit DSTV MultiChoice Excess Subscription Package', category: 'Spot the Rand', randAmount: 290, tier: 2 },
  { id: 'pm_spt_15', name: 'Audit SABC TV License Erroneous Penalty Assessment', category: 'Spot the Rand', randAmount: 265, tier: 2 },

  // Debt & Negotiation (10)
  { id: 'pm_dbt_01', name: 'Negotiate Credit Card & Personal Loan Interest Rates', category: 'Debt & Negotiation', randAmount: 650, tier: 3 },
  { id: 'pm_dbt_02', name: 'Dispute Inaccurate Credit Bureau Listing & Penalty', category: 'Debt & Negotiation', randAmount: 1500, tier: 3 },
  { id: 'pm_dbt_03', name: 'Debt Review Restructuring & Repayment Fee Reduction', category: 'Debt & Negotiation', randAmount: 2200, tier: 3 },
  { id: 'pm_dbt_04', name: 'Bank Overdraft & Account Maintenance Fee Negotiation', category: 'Debt & Negotiation', randAmount: 180, tier: 2 },
  { id: 'pm_dbt_05', name: 'Residential Lease Rent Escalation Negotiation', category: 'Debt & Negotiation', randAmount: 700, tier: 3 },
  { id: 'pm_dbt_06', name: 'Dispute Cellular Telecom Roaming Overcharges', category: 'Debt & Negotiation', randAmount: 850, tier: 3 },
  { id: 'pm_dbt_07', name: 'Short-Term Comprehensive Insurance Premium Audit', category: 'Debt & Negotiation', randAmount: 420, tier: 3 },
  { id: 'pm_dbt_08', name: 'Gym Contract Early Termination Penalty Dispute', category: 'Debt & Negotiation', randAmount: 900, tier: 3 },
  { id: 'pm_dbt_09', name: 'Store Credit Card Hidden Insurance Fee Waiver', category: 'Debt & Negotiation', randAmount: 160, tier: 2 },
  { id: 'pm_dbt_10', name: 'Municipal Reconnection Penalty Reversal Appeal', category: 'Debt & Negotiation', randAmount: 1100, tier: 3 }
]);

export const BUSINESS_MONEY_FLOWS = Object.freeze([
  // Tax & SARS (15)
  { id: 'bm_tax_01', name: 'Unclaimed Input VAT Reconciliation & Recovery', category: 'Tax & SARS', randAmount: 14500, tier: 1 },
  { id: 'bm_tax_02', name: 'Employment Tax Incentive (ETI) Youth Rebate Claim', category: 'Tax & SARS', randAmount: 24000, tier: 1 },
  { id: 'bm_tax_03', name: 'Section 12H Learnership Tax Allowance Claim', category: 'Tax & SARS', randAmount: 40000, tier: 1 },
  { id: 'bm_tax_04', name: 'Section 11D Research & Development Tax Deduction', category: 'Tax & SARS', randAmount: 85000, tier: 3 },
  { id: 'bm_tax_05', name: 'Overpaid Provisional Tax (IRP6) Refund Request', category: 'Tax & SARS', randAmount: 18500, tier: 1 },
  { id: 'bm_tax_06', name: 'CIPC Annual Return Erroneous Penalty Recovery', category: 'Tax & SARS', randAmount: 1200, tier: 2 },
  { id: 'bm_tax_07', name: 'SARS Tax Compliance Status (TCS) PIN Remediation', category: 'Tax & SARS', randAmount: 8000, tier: 3 },
  { id: 'bm_tax_08', name: 'Small Business Corporate Tax Rate Amnesty Filing', category: 'Tax & SARS', randAmount: 22000, tier: 3 },
  { id: 'bm_tax_09', name: 'Section 12BA Enhanced Renewable Energy Tax Incentive', category: 'Tax & SARS', randAmount: 120000, tier: 3 },
  { id: 'bm_tax_10', name: 'Diesel Fuel Tax Rebate for Commercial Fleets', category: 'Tax & SARS', randAmount: 16500, tier: 1 },
  { id: 'bm_tax_11', name: 'Section 13quat Urban Development Zone Tax Allowance', category: 'Tax & SARS', randAmount: 65000, tier: 3 },
  { id: 'bm_tax_12', name: 'SARS Customs Duty Drawback on Exported Components', category: 'Tax & SARS', randAmount: 28000, tier: 1 },
  { id: 'bm_tax_13', name: 'Audit Erroneous SARS Administrative Penalties Notice', category: 'Tax & SARS', randAmount: 7500, tier: 3 },
  { id: 'bm_tax_14', name: 'Unclaimed Withholding Tax on Foreign Interest', category: 'Tax & SARS', randAmount: 11000, tier: 1 },
  { id: 'bm_tax_15', name: 'Bad Debt Deduction Filing under Section 11(i)', category: 'Tax & SARS', randAmount: 32000, tier: 3 },

  // Tenders & Procurement (15)
  { id: 'bm_tnd_01', name: '1.5% Tender Sourcing Fee Split Placement', category: 'Tenders & Procurement', randAmount: 45000, tier: 3 },
  { id: 'bm_tnd_02', name: '30% Mandatory Subcontracting Joint Venture Match', category: 'Tenders & Procurement', randAmount: 150000, tier: 3 },
  { id: 'bm_tnd_03', name: 'Early Payment Discount Capture on Supplier Invoices', category: 'Tenders & Procurement', randAmount: 6500, tier: 2 },
  { id: 'bm_tnd_04', name: 'B2B Bulk Raw Material Group Procurement Pool', category: 'Tenders & Procurement', randAmount: 12000, tier: 3 },
  { id: 'bm_tnd_05', name: 'Corporate Enterprise & Supplier Development (ESD) Onboarding', category: 'Tenders & Procurement', randAmount: 35000, tier: 3 },
  { id: 'bm_tnd_06', name: 'Central Supplier Database (CSD) Validation & Compliance Fix', category: 'Tenders & Procurement', randAmount: 5000, tier: 2 },
  { id: 'bm_tnd_07', name: 'B-BBEE Qualifying Small Enterprise Affidavit Rectification', category: 'Tenders & Procurement', randAmount: 7500, tier: 2 },
  { id: 'bm_tnd_08', name: 'Municipal Infrastructure Subcontractor Bid Matching', category: 'Tenders & Procurement', randAmount: 95000, tier: 3 },
  { id: 'bm_tnd_09', name: 'State-Owned Enterprise PPE / Uniform Supply Tender Match', category: 'Tenders & Procurement', randAmount: 60000, tier: 3 },
  { id: 'bm_tnd_10', name: 'Transnet Logistics & Freight Subcontract Opportunity', category: 'Tenders & Procurement', randAmount: 180000, tier: 3 },
  { id: 'bm_tnd_11', name: 'Local Government School Feeding Scheme Supply Bid', category: 'Tenders & Procurement', randAmount: 40000, tier: 3 },
  { id: 'bm_tnd_12', name: 'Hospitality & Event Venue Corporate Tender RFQ', category: 'Tenders & Procurement', randAmount: 25000, tier: 3 },
  { id: 'bm_tnd_13', name: 'CIDB Contractor Grade Upgrade Matching for Bids', category: 'Tenders & Procurement', randAmount: 50000, tier: 3 },
  { id: 'bm_tnd_14', name: 'Mining Charter Preferential Procurement Supplier Link', category: 'Tenders & Procurement', randAmount: 220000, tier: 3 },
  { id: 'bm_tnd_15', name: 'Telecommunications Fibre Trenching Subcontract Match', category: 'Tenders & Procurement', randAmount: 85000, tier: 3 },

  // Billing & Audits (15)
  { id: 'bm_aud_01', name: 'Bank Card Merchant Acquiring Interchange Fee Audit', category: 'Billing & Audits', randAmount: 4200, tier: 2 },
  { id: 'bm_aud_02', name: 'Corporate VOIP & Fixed-Line Telecom Billing Audit', category: 'Billing & Audits', randAmount: 3800, tier: 2 },
  { id: 'bm_aud_03', name: 'Commercial Property Municipal Water Meter Audit', category: 'Billing & Audits', randAmount: 16500, tier: 3 },
  { id: 'bm_aud_04', name: 'Commercial Lease Market Rent Review Negotiation', category: 'Billing & Audits', randAmount: 8500, tier: 3 },
  { id: 'bm_aud_05', name: 'SaaS Software License & Seat Utilization Purge', category: 'Billing & Audits', randAmount: 2900, tier: 2 },
  { id: 'bm_aud_06', name: 'SASRIA Riot Insurance Premium Overcharge Rebate', category: 'Billing & Audits', randAmount: 1800, tier: 2 },
  { id: 'bm_aud_07', name: 'Employee Group Risk & Pension Fund Broker Fee Audit', category: 'Billing & Audits', randAmount: 9200, tier: 3 },
  { id: 'bm_aud_08', name: 'Fleet Fuel Card Fraud & Surcharge Detection Audit', category: 'Billing & Audits', randAmount: 5600, tier: 2 },
  { id: 'bm_aud_09', name: 'Commercial Electricity Maximum Demand Tariff Audit', category: 'Billing & Audits', randAmount: 24000, tier: 3 },
  { id: 'bm_aud_10', name: 'Courier Logistics Rate Card Reconciliation Audit', category: 'Billing & Audits', randAmount: 4800, tier: 2 },
  { id: 'bm_aud_11', name: 'Trade Credit Insurance Premium Review & Rebate', category: 'Billing & Audits', randAmount: 6200, tier: 2 },
  { id: 'bm_aud_12', name: 'Commercial Waste Collection Municipal Surcharge Audit', category: 'Billing & Audits', randAmount: 3100, tier: 2 },
  { id: 'bm_aud_13', name: 'Audit Cloud Hosting Infrastructure Over-Provisioning', category: 'Billing & Audits', randAmount: 5400, tier: 2 },
  { id: 'bm_aud_14', name: 'Audit Printer / Photocopier Lease Excess Copy Rates', category: 'Billing & Audits', randAmount: 2700, tier: 2 },
  { id: 'bm_aud_15', name: 'Security Guarding Contract Over-Billing Reconciliation', category: 'Billing & Audits', randAmount: 7100, tier: 3 },

  // Asset Utilization (15)
  { id: 'bm_ast_01', name: 'Commercial Bakkie / Fleet Idle Weekend Hire', category: 'Asset Utilization', randAmount: 6500, tier: 3 },
  { id: 'bm_ast_02', name: 'Industrial Tool & Specialized Machinery Rental', category: 'Asset Utilization', randAmount: 4500, tier: 3 },
  { id: 'bm_ast_03', name: 'Empty Warehouse / Storeroom Subletting', category: 'Asset Utilization', randAmount: 12000, tier: 3 },
  { id: 'bm_ast_04', name: 'Specialist Staff Secondment During Off-Peak Period', category: 'Asset Utilization', randAmount: 18000, tier: 3 },
  { id: 'bm_ast_05', name: 'Factory Scrap Metal & Off-Cut Bulk Sale', category: 'Asset Utilization', randAmount: 8500, tier: 3 },
  { id: 'bm_ast_06', name: 'Obsolete Commercial E-Waste Recycling Pickup', category: 'Asset Utilization', randAmount: 3200, tier: 2 },
  { id: 'bm_ast_07', name: 'Commercial Used Cooking Oil Biofuel Collection', category: 'Asset Utilization', randAmount: 2800, tier: 2 },
  { id: 'bm_ast_08', name: 'Wooden Pallet & Shipping Crate Buyback Resale', category: 'Asset Utilization', randAmount: 1900, tier: 2 },
  { id: 'bm_ast_09', name: 'Commercial Kitchen Night-Shift Cloud Bakery Sublet', category: 'Asset Utilization', randAmount: 9500, tier: 3 },
  { id: 'bm_ast_10', name: 'Rooftop Solar Energy Surplus Feeding Municipal Grid', category: 'Asset Utilization', randAmount: 5800, tier: 2 },
  { id: 'bm_ast_11', name: 'Boardroom & Event Space Hourly Peer Rental', category: 'Asset Utilization', randAmount: 3500, tier: 2 },
  { id: 'bm_ast_12', name: 'Cold Storage Room Excess Capacity Sharing', category: 'Asset Utilization', randAmount: 14000, tier: 3 },
  { id: 'bm_ast_13', name: 'Heavy Machinery Earthmoving Idle Day Leasing', category: 'Asset Utilization', randAmount: 25000, tier: 3 },
  { id: 'bm_ast_14', name: 'Commercial Billboard / Wall Exterior Advertising Rental', category: 'Asset Utilization', randAmount: 7500, tier: 3 },
  { id: 'bm_ast_15', name: 'Bulk Cardboard Packaging Waste Recycling Collection', category: 'Asset Utilization', randAmount: 1600, tier: 2 },

  // Sales & Growth (15)
  { id: 'bm_gro_01', name: 'Slow-Moving & Dead Inventory Clearance Flash Sale', category: 'Sales & Growth', randAmount: 18000, tier: 3 },
  { id: 'bm_gro_02', name: 'Dormant Customer Database WhatsApp Reactivation', category: 'Sales & Growth', randAmount: 22000, tier: 3 },
  { id: 'bm_gro_03', name: 'WhatsApp Business Commerce Catalogue Deployment', category: 'Sales & Growth', randAmount: 15000, tier: 3 },
  { id: 'bm_gro_04', name: 'Corporate Approved Vendor List Direct Applications', category: 'Sales & Growth', randAmount: 35000, tier: 3 },
  { id: 'bm_gro_05', name: 'Retail Competitor Price Monitoring Arbitrage', category: 'Sales & Growth', randAmount: 8500, tier: 2 },
  { id: 'bm_gro_06', name: 'High-Margin Dynamic Packaging & Add-On Bundles', category: 'Sales & Growth', randAmount: 12500, tier: 3 },
  { id: 'bm_gro_07', name: 'Automated Lost Cart & Customer Win-Back Sequences', category: 'Sales & Growth', randAmount: 9500, tier: 2 },
  { id: 'bm_gro_08', name: 'Google Business Profile Local Search Optimization', category: 'Sales & Growth', randAmount: 6500, tier: 2 },
  { id: 'bm_gro_09', name: 'Corporate Staff Gift & Hampers B2B Campaign', category: 'Sales & Growth', randAmount: 28000, tier: 3 },
  { id: 'bm_gro_10', name: 'Recurring Retainer & Subscription Contract Conversion', category: 'Sales & Growth', randAmount: 45000, tier: 3 },
  { id: 'bm_gro_11', name: 'Export Promotion Council Grant Matching Scheme', category: 'Sales & Growth', randAmount: 75000, tier: 3 },
  { id: 'bm_gro_12', name: 'Loyalty Punch Card Program Customer Retention Lift', category: 'Sales & Growth', randAmount: 11000, tier: 2 },
  { id: 'bm_gro_13', name: 'B2B Trade Credit Verification & Account Limits Lift', category: 'Sales & Growth', randAmount: 50000, tier: 3 },
  { id: 'bm_gro_14', name: 'Digital Service Agency Upselling Productization', category: 'Sales & Growth', randAmount: 30000, tier: 3 },
  { id: 'bm_gro_15', name: 'Targeted SMS / WhatsApp Local Geo-Fenced Promotion', category: 'Sales & Growth', randAmount: 8000, tier: 2 },

  // Business Arbitrage (15)
  { id: 'bm_bar_01', name: 'Direct Factory Sourcing Wholesale Substitution', category: 'Business Arbitrage', randAmount: 22000, tier: 3 },
  { id: 'bm_bar_02', name: 'White-Label Drop-Shipping Component Assembly', category: 'Business Arbitrage', randAmount: 16000, tier: 3 },
  { id: 'bm_bar_03', name: 'Importing Key Sub-Components under SADC Exemption', category: 'Business Arbitrage', randAmount: 38000, tier: 3 },
  { id: 'bm_bar_04', name: 'Local Manufacturing Import Substitution Contract', category: 'Business Arbitrage', randAmount: 55000, tier: 3 },
  { id: 'bm_bar_05', name: 'Industrial Equipment Lease-to-Rent Arbitrage', category: 'Business Arbitrage', randAmount: 19000, tier: 3 },
  { id: 'bm_bar_06', name: 'Subletting Excess Retail Frontage to Coffee Pop-up', category: 'Business Arbitrage', randAmount: 8000, tier: 3 },
  { id: 'bm_bar_07', name: 'Bulk Wholesale Pallet Purchasing & Breaking Bulk', category: 'Business Arbitrage', randAmount: 14000, tier: 3 },
  { id: 'bm_bar_08', name: 'Anonymized Sector Market Intelligence to Data Moat', category: 'Business Arbitrage', randAmount: 6000, tier: 2 },
  { id: 'bm_bar_09', name: 'Overstocked Raw Material Peer Resale to Industry', category: 'Business Arbitrage', randAmount: 26000, tier: 3 },
  { id: 'bm_bar_10', name: 'Reconditioned Industrial Drum & Container Re-Sale', category: 'Business Arbitrage', randAmount: 4500, tier: 2 },
  { id: 'bm_bar_11', name: 'Secondary Packaging Corrugated Box Bulk Sourcing', category: 'Business Arbitrage', randAmount: 7200, tier: 2 },
  { id: 'bm_bar_12', name: 'Shared Logistics Backhaul Truck Capacity Utilization', category: 'Business Arbitrage', randAmount: 15000, tier: 3 },
  { id: 'bm_bar_13', name: 'Trade Finance Early Settlement Margin Capture', category: 'Business Arbitrage', randAmount: 11500, tier: 2 },
  { id: 'bm_bar_14', name: 'Generator Diesel Bulk Cooperative Buying Pool', category: 'Business Arbitrage', randAmount: 9000, tier: 2 },
  { id: 'bm_bar_15', name: 'Pre-Packaged Retail Display Stand Consignment Deal', category: 'Business Arbitrage', randAmount: 13000, tier: 3 },

  // Compliance & Hidden (10)
  { id: 'bm_cmp_01', name: 'UIF Assessment Overpayment Reconciliation Refund', category: 'Compliance & Hidden', randAmount: 8500, tier: 1 },
  { id: 'bm_cmp_02', name: 'COIDA Annual Return Assessment Rate Dispute', category: 'Compliance & Hidden', randAmount: 14000, tier: 3 },
  { id: 'bm_cmp_03', name: 'Skills Development Levy (SDL) Mandatory Grant Refund', category: 'Compliance & Hidden', randAmount: 18000, tier: 1 },
  { id: 'bm_cmp_04', name: 'B-BBEE Level Upgrade Procurement Premium Capture', category: 'Compliance & Hidden', randAmount: 75000, tier: 3 },
  { id: 'bm_cmp_05', name: 'Municipal Rates Clearance Certificate Validity Fix', category: 'Compliance & Hidden', randAmount: 6000, tier: 2 },
  { id: 'bm_cmp_06', name: 'Formal Appeal of Disqualified Public Tender Bid', category: 'Compliance & Hidden', randAmount: 120000, tier: 3 },
  { id: 'bm_cmp_07', name: 'Environmental Waste Compliance Permit Audit Savings', category: 'Compliance & Hidden', randAmount: 9500, tier: 3 },
  { id: 'bm_cmp_08', name: 'Fire Department & OHS Certificate Audit Rectification', category: 'Compliance & Hidden', randAmount: 4500, tier: 2 },
  { id: 'bm_cmp_09', name: 'National Bargaining Council Dispute Penalty Waiver', category: 'Compliance & Hidden', randAmount: 16000, tier: 3 },
  { id: 'bm_cmp_10', name: 'Liquor / Operating License Late Renewal Fee Appeal', category: 'Compliance & Hidden', randAmount: 5500, tier: 2 }
]);

export class YieldPersonaEngine {
  /**
   * The Millionaire Test:
   * Resolves the user's yield filtering threshold based on Passport attributes.
   * - Student/Jobseeker: Threshold R20 (show everything)
   * - Middle-Income: Threshold R500 (hide small wins)
   * - Business/High-Net-Worth: Threshold R5,000 (only high-yield recoveries & tenders)
   */
  static resolveUserThreshold(passport = {}) {
    const persona = (passport.persona || passport.intent || '').toLowerCase();
    const isBusiness = Boolean(passport.isBusiness || persona.includes('business') || persona.includes('director') || persona.includes('employer'));
    const isHighNetWorth = Boolean(passport.isHighNetWorth || (passport.salaryMonthlyCents && passport.salaryMonthlyCents > 5000000));

    if (isBusiness || isHighNetWorth) {
      return {
        tierName: 'BUSINESS_HNW',
        thresholdRands: 5000,
        description: 'Business & High-Net-Worth Persona: Threshold R5,000 (High-yield tenders, corporate tax & recoveries)'
      };
    }

    const isStudentOrJobseeker = Boolean(
      persona.includes('student') ||
      persona.includes('job') ||
      persona.includes('unemployed') ||
      persona.includes('sassa') ||
      (passport.salaryMonthlyCents !== undefined && passport.salaryMonthlyCents < 800000)
    );

    if (isStudentOrJobseeker) {
      return {
        tierName: 'STUDENT_JOBSEEKER',
        thresholdRands: 20,
        description: 'Student & Jobseeker Persona: Threshold R20 (Show all immediate wins, micro-tasks & claims)'
      };
    }

    return {
      tierName: 'MIDDLE_INCOME',
      thresholdRands: 500,
      description: 'Middle-Income Persona: Threshold R500 (Filter out micro-tasks; surface meaningful savings & claims)'
    };
  }

  /**
   * 3-Tier Risk System Categorization:
   * - Tier 1 (Auto): Silent scanning (unclaimed funds, tax rebates, refunds)
   * - Tier 2 (Batch): Small wins under R200 grouped into weekly Pulse ("I found R450 this week. Tap to claim all")
   * - Tier 3 (Approve): Binding actions over R200 requiring explicit 1-tap approval
   */
  static categorizeRiskTier(flow) {
    if (flow.tier === 1) {
      return { tier: 1, label: 'TIER_1_AUTO', requiresApproval: false, mode: 'SILENT_SCAN' };
    }
    if (flow.randAmount < 200 || flow.tier === 2) {
      return { tier: 2, label: 'TIER_2_BATCH_PULSE', requiresApproval: false, mode: 'WEEKLY_PULSE_GROUPING' };
    }
    return { tier: 3, label: 'TIER_3_APPROVE', requiresApproval: true, mode: 'ONE_TAP_APPROVAL' };
  }

  /**
   * Filters and returns a curated flood of 3 to 5 personalized, tap-able actions with exact Rand amounts.
   */
  static getCuratedActions(passport = {}, options = {}) {
    const { thresholdRands } = this.resolveUserThreshold(passport);
    const persona = (passport.persona || passport.intent || '').toLowerCase();
    const isBusiness = Boolean(passport.isBusiness || persona.includes('business') || persona.includes('director') || persona.includes('employer'));

    const sourceFlows = isBusiness ? BUSINESS_MONEY_FLOWS : PERSONAL_MONEY_FLOWS;
    const eligibleFlows = sourceFlows.filter(flow => flow.randAmount >= thresholdRands);

    // Pick top 3 to 5 curated flows
    const count = options.limit || Math.min(5, Math.max(3, eligibleFlows.length));
    const selected = eligibleFlows.slice(0, count);

    return selected.map(flow => {
      const risk = this.categorizeRiskTier(flow);
      return {
        id: flow.id,
        title: flow.name,
        category: flow.category,
        exactRandAmount: flow.randAmount,
        formattedRand: `R${flow.randAmount.toLocaleString()}`,
        riskTier: risk.tier,
        riskLabel: risk.label,
        requiresApproval: risk.requiresApproval,
        tapActionId: `act_claim_${flow.id}`,
        tapButtonText: `Claim R${flow.randAmount.toLocaleString()}`
      };
    });
  }
}
