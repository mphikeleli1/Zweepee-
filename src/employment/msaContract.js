/**
 * Legacy recruitment contract records.
 *
 * mrAI does not draft, certify, accept, or determine the legal effect of contracts.
 * This module is retained only to retrieve metadata for existing legacy records.
 * Any legal terms, enforceability, statutory compliance, or admissibility require
 * assessment by a qualified legal practitioner.
 */
export class RecruitmentContractEngine {
  constructor(db, kv) {
    this.db = db;
    this.kv = kv;
    this.acceptedContracts = new Map();
  }

  getContractText() {
    return 'mrAI does not draft or certify legal contracts. Contract terms must be prepared or reviewed by a qualified legal practitioner. No contract has been created by this request.';
  }

  async _generateContractHash(payload) {
    const encoder = new TextEncoder();
    const data = encoder.encode(JSON.stringify(payload));
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async acceptContract() {
    return {
      success: false,
      code: 'LEGAL_REVIEW_REQUIRED',
      message: 'mrAI does not draft, certify, or accept legal contracts. A qualified legal practitioner must prepare or review the terms. No contract was created, signed, or stored.'
    };
  }

  _publicRecord(record) {
    return {
      contractId: record.contractId,
      employerId: record.employerId,
      companyName: record.companyName,
      candidateId: record.candidateId,
      acceptedAt: record.acceptedAt,
      isoDate: record.isoDate,
      status: 'LEGACY_RECORD_REQUIRES_LEGAL_REVIEW',
      legacyRecord: true,
      sha256DigitalSignature: record.sha256DigitalSignature || null
    };
  }

  async getEmployerContracts(employerId) {
    const owner = String(employerId || '').trim();
    if (!owner) return [];
    const contracts = [];
    for (const record of this.acceptedContracts.values()) {
      if (String(record.employerId || '') === owner) contracts.push(this._publicRecord(record));
    }

    if (contracts.length === 0 && this.kv) {
      try {
        const list = await this.kv.list({ prefix: `employer_contracts:${owner}:` });
        for (const key of list.keys) {
          const data = await this.kv.get(key.name);
          if (data) {
            const record = JSON.parse(data);
            if (String(record.employerId || '') === owner) contracts.push(this._publicRecord(record));
          }
        }
      } catch (err) {
        console.error('Error fetching legacy contract metadata from KV:', err.message);
      }
    }
    return contracts;
  }

  async getContractEvidenceBundle(contractId, employerId) {
    const owner = String(employerId || '').trim();
    if (!owner) return { success: false, error: 'Contract record not found' };
    let record = this.acceptedContracts.get(contractId);
    if (!record && this.kv) {
      try {
        const data = await this.kv.get(`contract:${contractId}`);
        if (data) record = JSON.parse(data);
      } catch (err) {
        console.error('Error reading legacy contract metadata from KV:', err.message);
      }
    }
    if (!record || String(record.employerId || '') !== owner) return { success: false, error: 'Contract record not found' };

    const publicRecord = this._publicRecord(record);
    const fingerprint = publicRecord.sha256DigitalSignature ? '\n`' + publicRecord.sha256DigitalSignature + '`' : 'not available';
    const evidenceText =
      `*Stored Contract Record — Metadata Only*\n` +
      `───────────────────────────────\n` +
      `• Contract ID: *${publicRecord.contractId}*\n` +
      `• Employer: *${publicRecord.companyName}*\n` +
      `• Stored status: *${publicRecord.status}*\n` +
      `• Recorded date: *${publicRecord.isoDate || 'not available'}*\n` +
      `• SHA-256 fingerprint: ${fingerprint}\n\n` +
      `This is a metadata record only. A hash and timestamp do not establish legal validity, enforceability, statutory compliance, or court admissibility. mrAI does not assess those matters. Please refer the document and its terms to a qualified legal practitioner. The legacy contract text is not reproduced here.`;

    return { success: true, contractId, record: publicRecord, evidenceText };
  }
}
