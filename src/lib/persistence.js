/**
 * CompilerPersistence: D1 Persistence Layer for mrAI Platform Compiler Tables
 *
 * Persists compiler cards, audit ledger hashes, user consent records, pulse lines,
 * declared gaps, evidence chains, and life-stage handoffs across Cloudflare D1.
 */

export class CompilerPersistence {
  constructor(db) {
    this.db = db;
  }

  async recordAuditEntry({ action, parentHash = null, childHash }) {
    if (!this.db) return null;
    const id = `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO audit_ledger (id, action, parent_hash, child_hash, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(id, action, parentHash, childHash, now).run();
      return { id, action, childHash, createdAt: now };
    } catch (err) {
      console.warn('Audit record warning:', err.message);
      return null;
    }
  }

  async logConsent({ userId, purpose, granted = 1 }) {
    if (!this.db) return null;
    const id = `cns_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO consent (id, user_id, purpose, granted, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(id, userId, purpose, granted ? 1 : 0, now).run();
      return { id, userId, purpose, granted: !!granted };
    } catch (err) {
      console.warn('Consent record warning:', err.message);
      return null;
    }
  }

  async saveCompilerCard({ complaint, triggerType, cardJson }) {
    if (!this.db) return null;
    const id = `card_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    const jsonStr = typeof cardJson === 'string' ? cardJson : JSON.stringify(cardJson);
    try {
      await this.db.prepare(`
        INSERT INTO compiler_cards (id, complaint, trigger_type, card_json, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(id, complaint, triggerType, jsonStr, now).run();
      return { id, complaint, triggerType, createdAt: now };
    } catch (err) {
      console.warn('Compiler card record warning:', err.message);
      return null;
    }
  }

  async recordPulseLine({ userId, lineText, status = 'ACTIVE' }) {
    if (!this.db) return null;
    const id = `pulse_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO pulse_lines (id, user_id, line_text, status, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(id, userId, lineText, status, now).run();
      return { id, userId, lineText, status, createdAt: now };
    } catch (err) {
      console.warn('Pulse line record warning:', err.message);
      return null;
    }
  }

  async recordGap({ requestText, status = 'DECLARED_GAP' }) {
    if (!this.db) return null;
    const id = `gap_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO gaps (id, request_text, status, created_at)
        VALUES (?, ?, ?, ?)
      `).bind(id, requestText, status, now).run();
      return { id, requestText, status, createdAt: now };
    } catch (err) {
      console.warn('Gap record warning:', err.message);
      return null;
    }
  }

  async recordEvidenceChain({ transactionId, evidenceHash }) {
    if (!this.db) return null;
    const id = `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO evidence_chains (id, transaction_id, evidence_hash, created_at)
        VALUES (?, ?, ?, ?)
      `).bind(id, transactionId, evidenceHash, now).run();
      return { id, transactionId, evidenceHash, createdAt: now };
    } catch (err) {
      console.warn('Evidence chain record warning:', err.message);
      return null;
    }
  }

  async saveLifeStageHandoff({ userId, stageFrom, stageTo }) {
    if (!this.db) return null;
    const id = `handoff_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO life_stage_handoffs (id, user_id, stage_from, stage_to, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(id, userId, stageFrom, stageTo, now).run();
      return { id, userId, stageFrom, stageTo, createdAt: now };
    } catch (err) {
      console.warn('Life stage handoff record warning:', err.message);
      return null;
    }
  }

  async recordHumanHandoff({ userId, reason, target }) {
    if (!this.db) return null;
    const id = `human_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO human_handoff_events (id, user_id, reason, target, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).bind(id, userId, reason, target, now).run();
      return { id, userId, reason, target, createdAt: now };
    } catch (err) {
      console.warn('Human handoff record warning:', err.message);
      return null;
    }
  }

  async recordPassportIndex({ userId, passportDoId }) {
    if (!this.db) return null;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT OR REPLACE INTO passport_index (user_id, passport_do_id, created_at)
        VALUES (?, ?, ?)
      `).bind(userId, passportDoId, now).run();
      return { userId, passportDoId, createdAt: now };
    } catch (err) {
      console.warn('Passport index record warning:', err.message);
      return null;
    }
  }

  async recordVaultIndex({ userId, r2Key }) {
    if (!this.db) return null;
    const id = `vlt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO vault_index (id, user_id, r2_key, created_at)
        VALUES (?, ?, ?, ?)
      `).bind(id, userId, r2Key, now).run();
      return { id, userId, r2Key, createdAt: now };
    } catch (err) {
      console.warn('Vault index record warning:', err.message);
      return null;
    }
  }

  async recordTrailIndex({ userId, r2Key }) {
    if (!this.db) return null;
    const id = `trl_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();
    try {
      await this.db.prepare(`
        INSERT INTO trail_index (id, user_id, r2_key, created_at)
        VALUES (?, ?, ?, ?)
      `).bind(id, userId, r2Key, now).run();
      return { id, userId, r2Key, createdAt: now };
    } catch (err) {
      console.warn('Trail index record warning:', err.message);
      return null;
    }
  }

  async triggerDuePulseLines() {
    if (!this.db) return { triggeredCount: 0 };
    try {
      const { results } = await this.db.prepare(`
        SELECT id, user_id, line_text FROM pulse_lines WHERE status = 'ACTIVE' LIMIT 50
      `).all();
      return { triggeredCount: results ? results.length : 0, items: results || [] };
    } catch (err) {
      return { triggeredCount: 0, items: [] };
    }
  }
}
