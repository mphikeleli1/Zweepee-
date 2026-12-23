/**
 * Convert deterministic Core 2.0 outcomes into a WhatsApp-safe user reply.
 *
 * This module never executes capabilities or retries work. It only renders
 * already-recorded coordinator outcomes; provider delivery remains the
 * authenticated Worker's responsibility.
 */
const text = (value, max = 1800) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

const OUTCOME_MESSAGES = Object.freeze({
  NO_TASKS: "I couldn't confidently identify a request. Could you tell me what you'd like me to do?",
  CLARIFICATION_REQUIRED: "I may have misunderstood. Could you rephrase what you'd like me to do?",
  EXPLAIN_PENDING_QUESTION: "You're in the middle of a saved task. Here's the current question:",
  STALE_MESSAGE_CLARIFICATION_REQUIRED: "That message may relate to an earlier question. Please answer the current question:",
  ANSWER_ARRIVED_AFTER_QUESTION_CHANGED: "That task has moved on. Please answer the current question:",
  INBOUND_EVENT_TASK_QUEUED: "I've saved your new request. I'll continue it after the current task.",
  TASKS_CREATED: "I've received your request and saved it.",
  TASKS_CREATED_JOURNEY_PARKED: "I've saved your new request and safely paused the previous task.",
  TASKS_CREATED_JOURNEY_PARK_PENDING: "I've saved your request, but the previous task needs a state check before I continue. Nothing has been discarded.",
  INBOUND_EVENT_RECOVERED: "I've safely recovered your request and continued from its saved state.",
  PROFESSIONAL_WORK_DISCOVERY_REQUIRED: "Let's set up your professional work properly. ",
  PROFESSIONAL_WORK_PLAN_PREPARED: "I've opened your professional workstream. ",
  PROFESSIONAL_WORK_CLARIFICATION_REQUIRED: "",
  PROFESSIONAL_OPERATING_DASHBOARD_READY: "Here is your professional work overview.",
  PROFESSIONAL_WORK_LISTED: "Here are your active professional workstreams.",
  PROFESSIONAL_WORK_COMMAND_APPLIED: "I've updated the professional work record.",
  PROFESSIONAL_WORK_PRODUCT_DRAFT_SAVED: "I've saved the work product as a draft. It has not been approved or signed off."
});

const SAFE_FAILURE_MESSAGES = Object.freeze({
  CAPABILITY_ADAPTER_UNAVAILABLE: "I understand what you're asking, but that service is not connected to the new assistant yet. Your request has not been actioned.",
  CAPABILITY_INTENT_UNSUPPORTED: "I understand the request, but that operation is not enabled yet. Nothing has been actioned.",
  CORE_V2_DEPENDENCY_UNAVAILABLE: "The assistant is temporarily unable to access its task service. Nothing has been actioned; please try again shortly.",
  INTERPRETATION_FAILED_CLOSED: "I couldn't safely understand that request. Nothing has been actioned. Please rephrase it.",
  INBOUND_EVENT_RECOVERY_REQUIRED: "Your request is saved, but its outcome needs checking before it can safely continue. It will not be submitted twice.",
  SA_SERVICE_DESTINATION_NOT_RECOGNISED: "Which South African service do you need: Home Affairs, SASSA, NSFAS, SARS, CIPC, municipal services or CCMA?",
  SA_SERVICE_ANSWER_REJECTED: "I couldn't use that answer. Please reply to the current question with a short text answer.",
  SA_SERVICE_APPLICATION_SELECTION_REQUIRED: "Which numbered government application would you like to continue?",
  SA_SERVICE_APPLICATION_SELECTION_NOT_FOUND: "I couldn't match that selection to one of your saved government applications. Please ask me to list them again.",
  SA_SERVICE_APPLICATION_SELECTION_AMBIGUOUS: "You have more than one saved application for that service. Please ask me to list your applications and choose its number.",
  SA_SERVICE_APPLICATION_NOT_PAUSED_OR_NOT_RESUMABLE: "That saved application is not currently paused at a resumable step. I haven't changed it."
});

function merchantOrderSummary(result) {
  const prepared = result?.outcome === 'UNIVERSAL_MERCHANT_ORDER_PREPARED' ? result : null;
  if (!prepared) return null;
  const order = prepared.order;
  if (!order || typeof order !== 'object') return null;
  const basket = Array.isArray(order.basket) ? order.basket :
    (() => { try { const parsed = JSON.parse(order.basket_json || '[]'); return Array.isArray(parsed) ? parsed : []; } catch { return []; } })();
  const money = (cents) => Number.isSafeInteger(cents) && cents >= 0
    ? 'R' + (cents / 100).toFixed(2) : null;
  const goods = money(order.goods_subtotal_cents);
  const courier = money(order.courier_amount_cents ?? 0);
  const total = money(order.customer_total_cents);
  if (!goods || !courier || !total || !basket.length ||
      order.currency !== 'ZAR' || !Number.isSafeInteger(order.customer_total_cents) ||
      order.customer_total_cents !== order.goods_subtotal_cents + (order.courier_amount_cents || 0) + (order.platform_margin_cents || 0)) {
    return null;
  }
  const lines = basket.slice(0, 20).map((item) => {
    const name = text(item?.name, 100);
    const quantity = Number.isSafeInteger(item?.quantity) && item.quantity > 0 ? item.quantity : null;
    const line = money(item?.lineTotalCents);
    return name && quantity && line ? quantity + ' x ' + name + ' — ' + line : null;
  });
  if (lines.some((line) => !line)) return null;
  const collection = order.fulfilment_method === 'CLICK_AND_COLLECT';
  if (!collection && order.fulfilment_method !== 'DELIVERY') return null;
  const place = collection
    ? 'Collection: ' + text(order.branch_name || order.collection_address, 180)
    : 'Delivery to: ' + text(order.delivery_address, 220);
  if (place.endsWith(': ')) return null;
  const feeLine = collection ? 'Collection fee: R0.00' : 'Delivery fee: ' + courier;
  const approvalReady = prepared.approvalRequired === true &&
    typeof prepared.buttonId === 'string' && prepared.buttonId.startsWith('core:v1:merchant-approve:');
  return {
    text: 'Order summary — ' + text(order.merchant_name, 120) + '\n' +
      (text(order.branch_name, 120) ? 'Branch: ' + text(order.branch_name, 120) + '\n' : '') +
      place + '\n\n' + lines.join('\n') + '\n\n' +
      'Items subtotal: ' + goods + '\n' + feeLine + '\n' +
      (order.platform_margin_cents ? 'Service fee: ' + (money(order.platform_margin_cents) || 'unavailable') + '\n' : '') +
      'Total: ' + total + '\n\n' +
      (approvalReady
        ? 'This order is prepared and requires your explicit approval. No payment has been taken and nothing has been submitted to the merchant.'
        : 'This order is prepared but the approval action is not ready. No payment has been taken and nothing has been submitted to the merchant.'),
    approvalButtonId: approvalReady ? prepared.buttonId : null,
    approvalExpiresAt: approvalReady ? prepared.approvalExpiresAt : null
  };
}

function questionText(result) {
  // Prefer the authoritative saved journey question over wrapper/status messages.
  // Core outcomes can be nested by the task coordinator before reaching transport.
  return text(result?.currentQuestion?.text) ||
    text(result?.question?.text) ||
    text(result?.journey?.currentQuestion?.text) ||
    text(result?.startedTask?.journey?.currentQuestion?.text) ||
    text(result?.startedTask?.result?.journey?.currentQuestion?.text) ||
    text(result?.startedTask?.result?.currentQuestion?.text) ||
    text(result?.result?.journey?.currentQuestion?.text) ||
    text(result?.result?.currentQuestion?.text) ||
    text(result?.message) ||
    text(result?.startedTask?.result?.message) ||
    text(result?.result?.message);
}

function dashboardText(result) {
  const candidates = [
    result?.startedTask?.result?.dashboard,
    result?.startedTask?.result?.result?.dashboard,
    result?.dashboard,
    result?.result?.dashboard
  ];
  const dashboards = candidates.find((value) => value && typeof value === 'object') || null;
  if (!dashboards) return '';
  const workstreams = Array.isArray(dashboards.workstreams) ? dashboards.workstreams : [dashboards];
  const lines = [];
  for (const item of workstreams.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const title = text(item.task, 120) || text(item.profession, 120) || 'Professional workstream';
    const actions = item.actions || {};
    const decisions = item.decisions || {};
    const counts = item.counts || {};
    lines.push(title);
    lines.push('Open actions: ' + (Number.isFinite(actions.open) ? actions.open : 0) +
      ' · overdue: ' + (Number.isFinite(actions.overdue) ? actions.overdue : 0));
    lines.push('Decisions awaiting: ' + (Number.isFinite(decisions.awaitingDecision) ? decisions.awaitingDecision : 0) +
      ' · drafts: ' + (Number.isFinite(counts.products) ? counts.products : 0));
    if (Array.isArray(item.blockers) && item.blockers.length) {
      lines.push('Blocker: ' + text(item.blockers[0].issue, 180));
    }
  }
  return lines.join('\n').slice(0, 1400);
}


function governmentApplicationsListText(result) {
  const applications = result?.startedTask?.applications || result?.startedTask?.result?.applications || result?.applications;
  if (!Array.isArray(applications)) return '';
  if (!applications.length) return "You don't have any saved government applications in progress yet.";
  return "Your saved government applications:\n" + applications.slice(0, 10).map((item) => {
    const destination = text(item?.destination, 100) || 'Government service';
    const status = item?.status === 'PAUSED' ? 'Paused' :
      item?.status === 'IN_PROGRESS' ? 'In progress' : 'Prepared';
    return item.number + '. ' + destination + ' — ' + status;
  }).join('\n') + "\n\nTo continue one, tell me which service it is. I will verify the saved record before resuming it.";
}

function professionalWorkListText(result) {
  const tasks = result?.startedTask?.result?.tasks || result?.tasks;
  if (!Array.isArray(tasks)) return '';
  if (!tasks.length) return 'You do not have any open professional workstreams yet.';
  return tasks.slice(0, 8).map((item, index) => {
    const record = item?.preparedActionRef || {};
    const work = record.workSystem || {};
    const label = text(work.task?.summary, 120) || text(work.profession, 120) || 'Professional workstream';
    return (index + 1) + '. ' + label + ' — ' + text(record.state, 40);
  }).join('\n').slice(0, 1200);
}

/**
 * @returns {{text:string, handled:boolean, outcome:string|null, retrySafe:boolean}}
 */
export function renderWhatsAppCoreOutcome(result) {
  const outcome = text(result?.outcome, 100) || null;
  if (!result || typeof result !== 'object') {
    return {
      text: "I couldn't confirm the status of that request. Please try again shortly.",
      handled: true, outcome: null, retrySafe: true
    };
  }

  const detail = questionText(result);
  const dashboard = dashboardText(result);
  const workList = professionalWorkListText(result);
  const governmentList = governmentApplicationsListText(result);
  if (result.ok === true) {
    if (outcome === 'SA_GOVERNMENT_APPLICATIONS_LISTED') {
      return { text: governmentList, handled: true, outcome, retrySafe: false };
    }
    const merchantSummary = merchantOrderSummary(result);
    if (merchantSummary) {
      return { ...merchantSummary, handled: true, outcome, retrySafe: false };
    }
    if (result.command === 'RUN_PROFESSIONAL_TOOL' && result.result?.toolResult) {
      const tool = result.result.toolResult;
      const number = (value) => Number.isFinite(value) ? String(Number(value.toPrecision(10))) : 'unavailable';
      let summary;
      if (tool.toolId === 'professional.knowledge_synthesis') {
        const product = (result.workProducts || result.result?.workProducts || []).slice(-1)[0] || null;
        summary = 'Professional knowledge atlas draft saved: ' + text(tool.title, 160) +
          '. ' + tool.knowledgeCount + ' knowledge entries, ' + tool.sourceCount +
          ' research sources and ' + tool.evidenceCount + ' evidence items included; ' +
          tool.sharedTagCount + ' repeated recorded tags and ' + tool.gapCount + ' structural gaps.' +
          (product ? ' Version ' + product.version + ' is in your professional work record.' : ' It is saved in your professional work record.') +
          ' Original content and source status are preserved; nothing has been independently validated or approved.';
      } else if (tool.toolId === 'professional.research_compare') {
        const product = (result.workProducts || result.result?.workProducts || []).slice(-1)[0] || null;
        summary = 'Research comparison draft saved: ' + text(tool.title, 160) +
          '. ' + tool.sourceCount + ' saved sources compared; ' + tool.gapCount +
          ' metadata or verification gaps; ' + tool.duplicateUrlCount + ' duplicate source URLs.' +
          (product ? ' Version ' + product.version + ' is in your professional work record.' : ' It is saved in your professional work record.') +
          ' This compares recorded metadata and notes only; it does not verify source authority, accuracy or currentness.';
      } else if (tool.toolId === 'professional.document_assemble' || tool.toolId === 'professional.evidence_report') {
        const product = (result.workProducts || result.result?.workProducts || []).slice(-1)[0] || null;
        summary = (tool.toolId === 'professional.evidence_report' ? 'Evidence report draft saved: ' : 'Document draft saved: ') +
          text(tool.title, 160) + ', ' + tool.sectionCount + ' sections and ' + tool.characterCount + ' characters.' +
          (product ? ' Version ' + product.version + ' is in your professional work record.' : ' It is saved in your professional work record.');
        if (tool.toolId === 'professional.evidence_report') {
          summary += ' ' + tool.evidenceCount + ' evidence items recorded; ' + tool.gapCount +
            ' evidence gaps or limitations identified.';
          if (tool.unresolvedEvidenceReferences?.length) {
            summary += ' Unmatched references: ' + tool.unresolvedEvidenceReferences.slice(0, 10).join(', ') + '.';
          }
          if (tool.unreferencedEvidenceIds?.length) {
            summary += ' Evidence not linked to a section: ' + tool.unreferencedEvidenceIds.slice(0, 10).join(', ') + '.';
          }
          summary += ' Sources remain unverified and the report is not approved or signed.';
        }
      } else if (tool.toolId === 'professional.dataset_profile') {
        const columns = Array.isArray(tool.columns) ? tool.columns : [];
        summary = 'Dataset profile: ' + tool.rowCount + ' rows, ' + tool.columnCount +
          ' columns and ' + tool.duplicateRowCount + ' duplicate rows. ' +
          columns.map((column) => text(column.column, 80) + ': ' + column.missingCount +
            ' missing, ' + column.distinctCount + ' distinct' +
            (column.numericSummary ? ', numeric mean ' + number(column.numericSummary.mean) : '')).join('; ') + '.';
      } else if (tool.toolId === 'professional.statistics') {
        summary = 'Statistics for ' + tool.count + ' values: mean ' + number(tool.mean) +
          ', median ' + number(tool.median) + ', minimum ' + number(tool.minimum) +
          ', maximum ' + number(tool.maximum) + ', range ' + number(tool.range) + '.';
      } else if (tool.toolId === 'professional.percentage') {
        summary = 'Percentage result: ' + number(tool.result) + ' (' + number(tool.rate) +
          '% ' + text(tool.operation, 20) + ' ' + number(tool.value) + ').';
      } else if (tool.dimension) {
        summary = 'Converted ' + tool.inputValue + ' ' + text(tool.fromUnit, 30) +
          ' to ' + number(tool.result) + ' ' + text(tool.toUnit, 30) + '.';
      } else {
        summary = 'Calculation: ' + text(tool.expression, 160) + ' = ' + number(tool.result) + '.';
      }
      return {
        text: summary + ' The result is saved in your professional work record. This is a descriptive or mathematical result, not a professional conclusion; check inputs and context before relying on it.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'SAVE_WORK_PRODUCT' || outcome === 'PROFESSIONAL_WORK_PRODUCT_DRAFT_SAVED') {
      const products = result.result?.workProducts || result.workProducts || [];
      const product = products.slice(-1)[0] || null;
      if (product) {
        const linked = product.expectedDeliverable
          ? ' Linked deliverable: ' + text(product.expectedDeliverable, 180) + '.'
          : '';
        return {
          text: 'Saved "' + text(product.title, 140) + '" as draft version ' + product.version + '.' +
            linked + ' Supporting evidence still needs to be attached and checked where required. It has not been approved, signed or delivered.',
          handled: true, outcome, retrySafe: false
        };
      }
    }
    if ((result.command === 'CREATE_HANDOVER' || outcome === 'PROFESSIONAL_WORK_PRODUCT_DRAFT_SAVED') && result.result?.task) {
      const products = result.result.workProducts || result.result.task.preparedActionRef?.workProducts || [];
      const product = products.slice(-1)[0];
      if (product) return {
        text: 'Handover draft "' + text(product.title, 140) + '" saved as version ' + product.version +
          '. It is linked to its handover record but is not approved, signed or delivered.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'ATTACH_WORK_EVIDENCE' && result.result?.evidence) {
      const product = result.result.product;
      return {
        text: 'Supporting material recorded as unverified evidence.' +
          (product ? ' A new draft version (' + product.version + ') now includes it.' : ' It is linked to the selected work package.') +
          ' It still needs source and professional verification.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (['ENABLE_REMINDERS', 'DISABLE_REMINDERS', 'SHOW_REMINDER_PLAN'].includes(result.command)) {
      const details = result.result || {};
      const plans = Array.isArray(details.reminderPlan?.plans) ? details.reminderPlan.plans : [];
      const preference = details.preference || details.reminderPreference || null;
      let message;
      if (result.command === 'ENABLE_REMINDERS') {
        message = 'WhatsApp reminder preference is saved for this workstream. I can identify ' +
          plans.length + ' reminder candidate(s) from recorded actions and dated milestones. ' +
          'Automatic WhatsApp delivery is not connected yet, so no messages are scheduled or sent.';
      } else if (result.command === 'DISABLE_REMINDERS') {
        message = 'WhatsApp reminders are switched off for this workstream. No future reminder candidates will be planned. ' +
          'Previously queued delivery cannot be confirmed or cancelled until the delivery scheduler is connected.';
      } else {
        message = preference?.enabled
          ? 'Your WhatsApp reminder preference is enabled. There are ' + plans.length +
            ' upcoming reminder candidate(s). Automatic delivery is not connected, so none are scheduled or sent.'
          : 'WhatsApp reminders are not enabled for this workstream.';
      }
      if (plans.length) {
        message += '\n' + plans.slice(0, 5).map((item) =>
          text(item.title, 120) + ' — ' + new Date(item.scheduledAt).toISOString()
        ).join('\n');
      }
      return { text: message, handled: true, outcome, retrySafe: false };
    }
    if (result.command === 'LIST_VAULT_DOCUMENTS' && result.result?.ok === true) {
      const items = Array.isArray(result.result.items) ? result.result.items : [];
      return {
        text: items.length
          ? 'Your private Vault contains ' + items.length + ' document(s):\n' +
            items.map((item, index) => (index + 1) + '. ' + text(item.fileName, 160) +
              ' — ' + text(item.category, 40) + ' — reference ' + text(item.itemId, 100)).join('\n') +
            '\n\nThese files remain private. Ask me to link a document to a professional work record by its reference.'
          : 'Your private Vault is empty. Send me a PDF, DOC or DOCX document to store it securely.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'EXPORT_WORK_PRODUCT_TO_VAULT' &&
        result.result?.outcome === 'PROFESSIONAL_WORK_PRODUCT_EXPORTED_TO_VAULT') {
      const item = result.result.item || {};
      return {
        text: 'Your work-product draft has been exported to your encrypted private Vault. File reference: ' +
          text(item.itemId, 120) + '. The saved file remains a draft; it has not been approved, signed or issued.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'LINK_VAULT_DOCUMENT' && result.result?.task) {
      const records = result.result.task.preparedActionRef?.documentRecords || [];
      const item = records.slice(-1)[0] || {};
      return {
        text: result.outcome === 'PROFESSIONAL_VAULT_DOCUMENT_ALREADY_LINKED'
          ? 'That encrypted Vault document is already linked to this professional work record.'
          : 'Your encrypted Vault document has been linked to this professional work record. The file remains in your private Vault; linking does not share, submit or approve it.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_DOCUMENT' && result.result?.task) {
      const records = result.result.task.preparedActionRef?.documentRecords || [];
      const item = records.slice(-1)[0] || {};
      return {
        text: 'Document record updated: ' + text(item.title, 160) +
          '. Action: ' + text(item.documentAction, 40).toLowerCase().replace(/_/g, ' ') +
          '. Document ID: ' + text(item.documentId, 100) +
          (item.version ? '. Version: ' + item.version : '') +
          '. Classification: ' + text(item.classification, 30).toLowerCase() +
          '. This register stores document metadata and references only; it does not store the file, enforce access permissions, verify authenticity or delete records.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'CAPTURE_VOICE_NOTE' && result.result?.task) {
      const notes = result.result.task.preparedActionRef?.voiceNotes || [];
      const note = notes.slice(-1)[0] || {};
      return {
        text: 'Voice note saved to your professional work record.' +
          (note.clientReference ? ' Client: ' + text(note.clientReference, 100) + '.' : '') +
          (note.projectReference ? ' Project: ' + text(note.projectReference, 100) + '.' : '') +
          ' Transcript: “' + text(note.transcript, 900) + '”' +
          ' This is a captured transcript, not a verified instruction or completed action.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'START_CLIENT_INTAKE' &&
        result.outcome === 'PROFESSIONAL_CLIENT_INTAKE_STARTED') {
      const client = result.result?.client || {};
      const engagement = result.result?.engagement || {};
      return {
        text: 'Client intake started for ' + text(client.displayLabel, 140) +
          '. Client reference: ' + text(client.clientRef, 100) +
          '. Draft mandate: ' + text(engagement.title, 160) +
          '. Consent status: ' + text(client.consentStatus || 'NOT_RECORDED', 40).toLowerCase().replace(/_/g, ' ') +
          '. Scope and terms remain draft; no contract has been executed and no client acceptance is recorded. Tell me the next intake details or documents you need to collect.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_CLIENT_INTERACTION' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const item = (record.clientInteractions || []).slice(-1)[0];
      return {
        text: 'Client interaction recorded: ' + text(item?.interactionType, 40).toLowerCase().replace(/_/g, ' ') +
          ' via ' + text(item?.channel, 30).toLowerCase() +
          (item?.clientReference ? ' for client ' + text(item.clientReference, 100) : '') +
          (item?.followUpDate ? '. Follow-up noted for ' + text(item.followUpDate, 20) : '') +
          '. This is a record only; no message was sent and no follow-up was scheduled.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_BILLING' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const item = (record.billingRecords || []).slice(-1)[0];
      return {
        text: 'Billing record saved: ' + text(item?.title, 160) +
          '. Type: ' + text(item?.billingType, 40).toLowerCase().replace(/_/g, ' ') +
          '. Amount: ' + item?.amount + ' ' + text(item?.currency, 3) +
          '. Status: ' + text(item?.status, 60) +
          '. This is an unverified record; no invoice has been issued, payment reconciled or balance confirmed.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_SERVICE_ACTIVITY' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const item = (record.serviceActivities || []).slice(-1)[0];
      return {
        text: 'Service activity recorded: ' + text(item?.title, 160) +
          '. Type: ' + text(item?.activityType, 40).toLowerCase().replace(/_/g, ' ') +
          (Number.isFinite(item?.durationMinutes) ? '. Time: ' + item.durationMinutes + ' minutes.' : '.') +
          ' Billing: ' + text(item?.billingStatus, 40).toLowerCase().replace(/_/g, ' ') +
          '. This is an unverified work record; no invoice, client acceptance or payment has occurred.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_ENGAGEMENT' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const item = (record.engagementRecords || []).slice(-1)[0];
      return {
        text: 'Client engagement ' + text(item?.engagementType, 40).toLowerCase().replace(/_/g, ' ') +
          ' recorded: ' + text(item?.title, 160) + '. Reference: ' + text(item?.engagementId, 100) +
          '. Status: ' + text(item?.status, 60) +
          '. This is an unverified record; no contract execution, client acceptance, variation, invoice or payment has occurred.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_PROCUREMENT' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const item = (record.procurementRecords || []).slice(-1)[0];
      return {
        text: 'Procurement ' + text(item?.procurementType, 40).toLowerCase().replace(/_/g, ' ') +
          ' recorded: ' + text(item?.title, 160) + '. Workflow reference: ' + text(item?.procurementId, 100) +
          '. Status: ' + text(item?.status, 60) +
          '. Reuse this reference for related quotations, approvals, orders, deliveries and invoices. This record is unverified. No approval, purchase order, delivery verification or payment has occurred.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_FINANCIAL_ENTRY' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const entry = (record.financialEntries || []).slice(-1)[0];
      return {
        text: 'Financial ' + text(entry?.entryType, 30).toLowerCase() + ' recorded: ' +
          text(entry?.description, 140) + ' — ' + text(entry?.currency, 3) + ' ' +
          Number(entry?.amount || 0).toLocaleString('en-ZA') +
          '. This is a user-recorded figure, not a verified transaction or accounting reconciliation.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_RESOURCE' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const resource = (record.resources || []).slice(-1)[0];
      return {
        text: 'Resource record saved: ' + text(resource?.name, 140) +
          '. Capacity: ' + (resource?.capacity == null ? 'not supplied' : resource.capacity + ' ' + text(resource.unit, 40)) +
          '; allocated: ' + (resource?.allocated == null ? 'not supplied' : resource.allocated + ' ' + text(resource.unit, 40)) +
          '. Status: ' + text(resource?.capacityStatus, 60).toLowerCase().replace(/_/g, ' ') +
          '. Figures are user-supplied and unverified; no resource or budget has been booked.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_WORK_PLAN' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const plan = (record.plans || []).slice(-1)[0];
      return {
        text: 'Work plan draft recorded: ' + text(plan?.title, 140) +
          '. ' + (plan?.targetDate ? 'Target date: ' + text(plan.targetDate, 20) + '. ' : '') +
          'Budget, effort, people, tools, dependencies and risks are recorded only where supplied. Estimates and availability have not been verified; no resources have been booked and the plan is not approved.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'RECORD_LESSON' && result.result?.task) {
      const record = result.result.task.preparedActionRef || {};
      const lesson = (record.lessons || []).slice(-1)[0];
      return {
        text: 'Lesson recorded: ' + text(lesson?.title, 140) +
          '. Outcome: ' + text(lesson?.outcome, 40).toLowerCase().replace(/_/g, ' ') +
          '. The experience is preserved in your professional work record for future reference. It remains a user-recorded account, not an independently verified finding or universal rule.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'SEARCH_RESEARCH' && result.result?.sources) {
      const sources = Array.isArray(result.result.sources) ? result.result.sources : [];
      const lines = ['Found and saved ' + sources.length + ' research source lead(s):'];
      for (const source of sources.slice(0, 5)) {
        lines.push('- ' + text(source.title, 180) +
          (source.publisher ? ' — ' + text(source.publisher, 100) : '') +
          (source.url ? ' (' + text(source.url, 240) + ')' : ''));
      }
      lines.push('These are unverified source leads. Check the original publications, authority, relevance and currentness before relying on them.');
      return { text: lines.join('\n').slice(0, 1400), handled: true, outcome, retrySafe: false };
    }
    if (result.command === 'REQUEST_PROFESSIONAL_REVIEW' && result.result?.reviewRequest) {
      const request = result.result.reviewRequest;
      return {
        text: 'Review request recorded in your work record for "' + text(request.reviewer, 140) +
          '" against draft version ' + request.productVersion +
          '. No message has been sent. The reviewer’s identity and competence are not verified, and this request is not an approval or sign-off.',
        handled: true, outcome, retrySafe: false
      };
    }
    if (result.command === 'QUALITY_REVIEW' && result.result?.review) {
      const review = result.result.review;
      const findings = Array.isArray(review.review?.findings) ? review.review.findings : [];
      const blockers = findings.filter((item) => item.severity === 'BLOCKER').slice(0, 3);
      const pending = findings.filter((item) => item.severity === 'REVIEW').slice(0, 3);
      const lines = ['Draft check: ' + text(review.status, 60).replace(/_/g, ' ').toLowerCase() + '.'];
      for (const item of [...blockers, ...pending]) {
        lines.push((item.severity === 'BLOCKER' ? 'Missing: ' : 'Check: ') + text(item.detail, 180));
      }
      lines.push('This is a structural check only, not professional certification or sign-off.');
      return { text: lines.join('\n').slice(0, 1200), handled: true, outcome, retrySafe: false };
    }
    if (result.command === 'RECORD_LIFECYCLE_STAGE' && result.result?.stage) {
      const stage = result.result.stage;
      const stageName = text(stage.name, 100) || 'Work stage';
      const status = text(stage.status, 40).toLowerCase().replace(/_/g, ' ');
      return { text: stageName + ' is now marked as ' + status + '. This records progress only; it does not grant approval or sign-off.', handled: true, outcome, retrySafe: false };
    }
    if (workList) {
      return { text: 'Your professional workstreams:\n' + workList, handled: true, outcome, retrySafe: false };
    }
    if (dashboard) {
      return { text: 'Your professional work overview:\n' + dashboard, handled: true, outcome, retrySafe: false };
    }
    if (outcome === 'SA_SERVICE_PREPARATION_RESUMED' && detail) {
      return { text: 'I have reopened your saved government application. Let’s continue:\n' + detail, handled: true, outcome, retrySafe: false };
    }
    if (outcome === 'EXPLAIN_PENDING_QUESTION' && detail) {
      return { text: OUTCOME_MESSAGES[outcome] + "\n" + detail, handled: true, outcome, retrySafe: false };
    }
    if (detail && [
      'EMPLOYMENT_ONBOARDING_STARTED', 'EMPLOYMENT_ONBOARDING_ALREADY_ACTIVE',
      'PUBLIC_CLICK_COLLECT_JOURNEY_STARTED', 'PUBLIC_CLICK_COLLECT_JOURNEY_ADVANCED',
      'ANSWER_ARRIVED_AFTER_QUESTION_CHANGED', 'STALE_MESSAGE_CLARIFICATION_REQUIRED',
      'PROFESSIONAL_WORK_DISCOVERY_REQUIRED', 'PROFESSIONAL_WORK_PLAN_PREPARED',
      'PROFESSIONAL_WORK_CLARIFICATION_REQUIRED', 'SA_SERVICE_INFORMATION_REQUIRED',
      'SA_SERVICE_PREPARATION_RESUMED'
    ].includes(outcome)) {
      return { text: detail, handled: true, outcome, retrySafe: false };
    }
    const message = OUTCOME_MESSAGES[outcome] || detail;
    return {
      text: message || "I've received your request, but I need one more detail before I can continue.",
      handled: true, outcome, retrySafe: false
    };
  }

  const code = text(result.code, 120);
  const safeMessage = SAFE_FAILURE_MESSAGES[code] ||
    (result.retrySafe === true
      ? "Your request is safely held while I check its status. I won't repeat an action that may already have happened."
      : "I couldn't complete that request safely. Nothing has been reported as completed.");
  return {
    text: safeMessage,
    handled: true,
    outcome: code || outcome,
    retrySafe: result.retrySafe === true
  };
}
