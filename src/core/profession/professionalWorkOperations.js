import { buildProfessionalDailyBriefing, buildProfessionalOpportunitySignals } from './professionalGrowthIntelligence.js';
import { planProfessionalWorkReminders } from './professionalReminderPolicy.js';
/**
 * Shared operating layer for professional projects, practices and teams.
 * All entries are user-supplied records. This module never invents dates,
 * approvals, source validity, professional conclusions or external completion.
 */
const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const cleanText = (v, max = 2000) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const list = (v, max = 50) => Array.isArray(v) ? v.filter(isRecord).slice(-max) : [];
import { buildProfessionalResearchKnowledgeBrief } from './professionalResearchKnowledge.js';

export const PROFESSIONAL_OPERATING_REGISTERS = Object.freeze([
  'projects', 'plans', 'actions', 'financialEntries', 'procurementRecords', 'decisions', 'meetings', 'knowledge', 'lessons',
  'researchSources', 'resources', 'handovers', 'qualityReviews', 'practiceOperations',
  'changeRequests', 'clientRecords', 'professionalReviews', 'engagementRecords', 'serviceActivities', 'billingRecords', 'clientInteractions', 'clientDocuments', 'clientDecisionAcknowledgements', 'documentRecords', 'voiceNotes'
]);

export function buildProfessionalOperatingDashboard(record = {}) {
  if (!isRecord(record) || record.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD') {
    return { ok: false, code: 'PROFESSIONAL_WORK_RECORD_INVALID' };
  }
  const work = record.workSystem || {};
  const actions = list(record.actions);
  const projects = list(record.projects);
  const decisions = list(record.decisions);
  const products = list(record.workProducts);
  const sources = list(record.researchSources);
  const resources = list(record.resources);
  const financialEntries = list(record.financialEntries);
  const procurementRecords = list(record.procurementRecords);
  const engagementRecords = list(record.engagementRecords);
  const serviceActivities = list(record.serviceActivities);
  const billingRecords = list(record.billingRecords);
  const clientInteractions = list(record.clientInteractions);
  const clientDocuments = list(record.clientDocuments);
  const clientDecisionAcknowledgements = list(record.clientDecisionAcknowledgements);
  const documentRecords = list(record.documentRecords);
  const voiceNotes = list(record.voiceNotes);
  const interactionGroups = Object.values(clientInteractions.reduce((groups, item) => {
    const key = item.clientReference || 'CLIENT_UNSPECIFIED';
    groups[key] = groups[key] || { clientReference: item.clientReference || null,
      interactions: 0, inbound: 0, outbound: 0, followUpsDue: 0, channels: {} };
    const group = groups[key];
    group.interactions++;
    if (item.direction === 'INBOUND') group.inbound++;
    if (item.direction === 'OUTBOUND') group.outbound++;
    if (item.followUpDate) group.followUpsDue++;
    group.channels[item.channel] = (group.channels[item.channel] || 0) + 1;
    return groups;
  }, {}));
  const billingGroups = Object.values(billingRecords.reduce((groups, item) => {
    const key = [item.clientReference || 'CLIENT_UNSPECIFIED', item.currency || 'CURRENCY_UNSPECIFIED'].join('|');
    groups[key] = groups[key] || { groupId: key, clientReference: item.clientReference || null,
      currency: item.currency || null, invoiceDrafts: 0, expenses: 0,
      reportedPayments: 0, creditNoteDrafts: 0, statementNotes: 0,
      invoiceDraftAmount: 0, expenseAmount: 0, reportedPaymentAmount: 0 };
    const group = groups[key];
    if (item.billingType === 'INVOICE_DRAFT') { group.invoiceDrafts++; group.invoiceDraftAmount += item.amount; }
    if (item.billingType === 'EXPENSE_RECORD') { group.expenses++; group.expenseAmount += item.amount; }
    if (item.billingType === 'PAYMENT_RECEIPT') { group.reportedPayments++; group.reportedPaymentAmount += item.amount; }
    if (item.billingType === 'CREDIT_NOTE_DRAFT') group.creditNoteDrafts++;
    if (item.billingType === 'STATEMENT_NOTE') group.statementNotes++;
    return groups;
  }, {})).map((group) => ({
    ...group,
    invoiceDraftAmount: Number(group.invoiceDraftAmount.toFixed(2)),
    expenseAmount: Number(group.expenseAmount.toFixed(2)),
    reportedPaymentAmount: Number(group.reportedPaymentAmount.toFixed(2)),
    reconciliationStatus: 'NOT_RECONCILED',
    balanceStatus: 'NOT_CONFIRMED'
  }));
  const serviceGroups = Object.values(serviceActivities.reduce((groups, item) => {
    const key = [item.clientReference || 'CLIENT_UNSPECIFIED',
      item.engagementId || 'ENGAGEMENT_UNSPECIFIED',
      item.currency || 'CURRENCY_UNSPECIFIED'].join('|');
    groups[key] = groups[key] || { groupId: key, clientReference: item.clientReference || null,
      engagementId: item.engagementId || null, currency: item.currency || null,
      totalMinutes: 0, billableMinutes: 0, nonBillableMinutes: 0,
      unclassifiedMinutes: 0, timeEntries: 0, serviceNotes: 0, deliverableUpdates: 0 };
    const group = groups[key];
    if (item.activityType === 'TIME_ENTRY' && Number.isFinite(item.durationMinutes)) {
      group.totalMinutes += item.durationMinutes;
      group.timeEntries += 1;
      if (item.billingStatus === 'BILLABLE') group.billableMinutes += item.durationMinutes;
      else if (item.billingStatus === 'NON_BILLABLE') group.nonBillableMinutes += item.durationMinutes;
      else group.unclassifiedMinutes += item.durationMinutes;
    } else if (item.activityType === 'SERVICE_NOTE') group.serviceNotes += 1;
    else if (item.activityType === 'DELIVERABLE_PROGRESS') group.deliverableUpdates += 1;
    return groups;
  }, {})).map((group) => ({ ...group, hours: Number((group.totalMinutes / 60).toFixed(2)),
    billableHours: Number((group.billableMinutes / 60).toFixed(2)),
    nonBillableHours: Number((group.nonBillableMinutes / 60).toFixed(2)),
    unclassifiedHours: Number((group.unclassifiedMinutes / 60).toFixed(2)) }));
  const engagementGroups = Object.values(engagementRecords.reduce((groups, item) => {
    const key = item.engagementId || item.recordId;
    groups[key] = groups[key] || { engagementId: key, records: [], deliverables: 0,
      milestones: 0, obligations: 0, variations: 0, fees: [] };
    const group = groups[key];
    group.records.push(item);
    if (item.engagementType === 'DELIVERABLE') group.deliverables += 1;
    if (item.engagementType === 'MILESTONE') group.milestones += 1;
    if (item.engagementType === 'OBLIGATION') group.obligations += 1;
    if (item.engagementType === 'VARIATION') group.variations += 1;
    if (item.engagementType === 'FEE' && Number.isFinite(item.feeAmount) && item.currency) {
      group.fees.push({ amount: item.feeAmount, currency: item.currency });
    }
    return groups;
  }, {})).map((group) => ({
    engagementId: group.engagementId, deliverables: group.deliverables,
    milestones: group.milestones, obligations: group.obligations, variations: group.variations,
    fees: group.fees, records: group.records.map((item) => ({
      recordId: item.recordId, engagementType: item.engagementType, title: item.title,
      status: item.status, dueDate: item.dueDate || null,
      verificationStatus: item.verificationStatus,
      contractExecuted: item.contractExecuted, clientAccepted: item.clientAccepted,
      obligationDischarged: item.obligationDischarged, variationApplied: item.variationApplied,
      invoiceIssued: item.invoiceIssued, paymentReceived: item.paymentReceived
    }))
  }));
  const procurementGroups = Object.values(procurementRecords.reduce((groups, item) => {
    const key = item.procurementId || item.recordId;
    groups[key] = groups[key] || { procurementId: key, records: [], suppliers: [], quotationCount: 0,
      approvalRequests: 0, purchaseOrderDrafts: 0, deliveryRecords: 0, invoiceRecords: 0 };
    const group = groups[key];
    group.records.push(item);
    if (item.supplier && !group.suppliers.includes(item.supplier)) group.suppliers.push(item.supplier);
    if (item.procurementType === 'QUOTATION') group.quotationCount += 1;
    if (item.procurementType === 'APPROVAL_REQUEST') group.approvalRequests += 1;
    if (item.procurementType === 'PURCHASE_ORDER_DRAFT') group.purchaseOrderDrafts += 1;
    if (item.procurementType === 'DELIVERY_RECORD') group.deliveryRecords += 1;
    if (item.procurementType === 'INVOICE_RECORD') group.invoiceRecords += 1;
    return groups;
  }, {})).map((group) => {
    const quotes = group.records.filter((item) => item.procurementType === 'QUOTATION' &&
      Number.isFinite(item.amount) && item.currency);
    const sameScope = quotes.length > 1 && new Set(quotes.map((item) =>
      [item.currency, item.scopeReference || 'SCOPE_UNSPECIFIED', item.quantity ?? 'QTY_UNSPECIFIED', item.unit || 'UNIT_UNSPECIFIED'].join('|'))).size === 1;
    return {
      procurementId: group.procurementId, suppliers: group.suppliers,
      quotationCount: group.quotationCount, approvalRequests: group.approvalRequests,
      purchaseOrderDrafts: group.purchaseOrderDrafts, deliveryRecords: group.deliveryRecords,
      invoiceRecords: group.invoiceRecords,
      comparableQuotes: sameScope ? quotes.map((item) => ({ supplier: item.supplier,
        amount: item.amount, currency: item.currency, quantity: item.quantity, unit: item.unit })) : [],
      quoteComparisonStatus: sameScope ? 'SAME_SCOPE_QUOTES_AVAILABLE' :
        (quotes.length ? 'NOT_COMPARABLE_SCOPE_OR_CURRENCY_MISMATCH' : 'NO_PRICED_QUOTES')
    };
  });
  const financialGroups = Object.values(financialEntries.reduce((groups, entry) => {
    const key = [entry.currency, entry.period || 'PERIOD_UNSPECIFIED',
      entry.projectReference || 'PROJECT_UNSPECIFIED', entry.category || 'CATEGORY_UNSPECIFIED'].join('|');
    groups[key] = groups[key] || { currency: entry.currency, period: entry.period || null,
      projectReference: entry.projectReference || null, category: entry.category || null,
      budget: 0, actual: 0, commitments: 0, forecast: 0, counts: { budget: 0, actual: 0, commitments: 0, forecast: 0 } };
    const group = groups[key];
    if (entry.entryType === 'BUDGET') { group.budget += entry.amount; group.counts.budget += 1; }
    if (entry.entryType === 'ACTUAL') { group.actual += entry.amount; group.counts.actual += 1; }
    if (entry.entryType === 'COMMITMENT') { group.commitments += entry.amount; group.counts.commitments += 1; }
    if (entry.entryType === 'FORECAST') { group.forecast += entry.amount; group.counts.forecast += 1; }
    return groups;
  }, {})).map((group) => ({
    ...group,
    actualVariance: group.counts.budget ? group.budget - group.actual : null,
    committedBalance: group.counts.budget ? group.budget - group.actual - group.commitments : null,
    forecastVariance: group.counts.budget && group.counts.forecast ? group.budget - group.forecast : null,
    budgetStatus: !group.counts.budget ? 'NO_BUDGET_RECORDED' :
      (group.actual + group.commitments > group.budget ? 'BUDGET_EXCEEDED_BY_ACTUALS_AND_COMMITMENTS' : 'WITHIN_RECORDED_BUDGET')
  }));
  const resourceGroups = Object.values(resources.reduce((groups, item) => {
    const key = [item.name, item.period || 'PERIOD_UNSPECIFIED', item.unit || 'UNIT_UNSPECIFIED', item.currency || 'CURRENCY_UNSPECIFIED'].join('|');
    groups[key] = groups[key] || { name: item.name, period: item.period || null, unit: item.unit || null,
      capacity: null, allocated: 0, hasAllocation: false, cost: 0, hasCost: false, currency: null, entries: 0 };
    const group = groups[key];
    group.entries += 1;
    if (Number.isFinite(item.capacity)) group.capacity = item.capacity;
    if (Number.isFinite(item.allocated)) { group.allocated += item.allocated; group.hasAllocation = true; }
    if (Number.isFinite(item.cost)) { group.cost += item.cost; group.hasCost = true; }
    if (item.currency) group.currency = item.currency;
    return groups;
  }, {})).map((group) => ({
    ...group,
    allocated: group.hasAllocation ? group.allocated : null,
    cost: group.hasCost ? group.cost : null,
    status: group.capacity == null || !group.hasAllocation ? 'INSUFFICIENT_DATA' :
      (group.allocated > group.capacity ? 'OVER_ALLOCATED' : 'WITHIN_RECORDED_CAPACITY')
  }));
  const openActions = actions.filter((x) => !['DONE', 'CANCELLED'].includes(x.status));
  const overdue = openActions.filter((x) => Number.isFinite(x.dueAt) && x.dueAt < Date.now());
  const unresolvedDecisions = decisions.filter((x) => !['DECIDED', 'WITHDRAWN'].includes(x.status));
  const actionById = new Map(actions.map((item) => [item.actionId, item]));
  const scheduledActions = openActions.map((item) => {
    const dependencies = Array.isArray(item.dependencyIds) ? item.dependencyIds : [];
    const missingDependencies = dependencies.filter((id) => !actionById.has(id));
    const unfinishedDependencies = dependencies.filter((id) => {
      const dependency = actionById.get(id);
      return dependency && !['DONE', 'CANCELLED'].includes(dependency.status);
    });
    return {
      ...item, dependencyCount: dependencies.length,
      missingDependencies, unfinishedDependencies,
      dependencyBlocked: missingDependencies.length > 0 || unfinishedDependencies.length > 0
    };
  });
  const ownerWorkload = Object.values(scheduledActions.reduce((groups, item) => {
    const owner = cleanText(item.owner, 120) || 'UNASSIGNED';
    groups[owner] = groups[owner] || { owner, open: 0, overdue: 0, urgent: 0 };
    groups[owner].open += 1;
    if (Number.isFinite(item.dueAt) && item.dueAt < Date.now()) groups[owner].overdue += 1;
    if (['HIGH', 'URGENT'].includes(item.priority)) groups[owner].urgent += 1;
    return groups;
  }, {}));
  const latestReview = list(record.qualityReviews, 1)[0] || null;
  const latestMeeting = list(record.meetings, 1)[0] || null;
  return {
    ok: true,
    schemaVersion: 1,
    taskId: record.taskId,
    dailyBriefing: buildProfessionalDailyBriefing(record),
    growthOpportunities: buildProfessionalOpportunitySignals(record),
    reminders: planProfessionalWorkReminders(record, { actorId: record.actorId }),
    profession: work.profession || null,
    task: work.task?.summary || null,
    plans: list(record.plans, 30).map((plan) => ({
      planId: plan.planId, title: plan.title, objective: plan.objective,
      targetDate: plan.targetDate || null, estimatedEffort: plan.estimatedEffort || null,
      budget: plan.budget || null, peopleAndRoles: plan.peopleAndRoles || null,
      materialsAndTools: plan.materialsAndTools || null, dependencies: plan.dependencies || null,
      constraints: plan.constraints || null, risks: plan.risks || null,
      successCriteria: plan.successCriteria || null, status: plan.status,
      planningStatus: plan.planningStatus || 'ESTIMATES_AND_AVAILABILITY_NOT_VERIFIED',
      approvalStatus: plan.approvalStatus || 'NOT_APPROVED',
      externalResourcesReserved: plan.externalResourcesReserved === true
    })),
    clientRelationship: {
      interactions: clientInteractions.slice(-150).map((item) => ({
        interactionId: item.interactionId, interactionType: item.interactionType,
        channel: item.channel, direction: item.direction, clientReference: item.clientReference,
        engagementId: item.engagementId, interactionDate: item.interactionDate,
        summary: item.summary, requestedDate:item.requestedDate || null, requestedTime:item.requestedTime || null,
        availability:item.availability || null, outcome: item.outcome, nextFollowUp: item.nextFollowUp,
        followUpDate: item.followUpDate, consentStatus: item.consentStatus,
        verificationStatus: item.verificationStatus, messageSentBySystem: false,
        clientAgreementVerified: false
      })),
      summaries: interactionGroups.slice(-100),
      followUps: clientInteractions.filter((item) => item.followUpDate)
        .slice(-50).map((item) => ({ interactionId: item.interactionId,
          clientReference: item.clientReference, followUpDate: item.followUpDate,
          nextFollowUp: item.nextFollowUp, status: 'USER_RECORDED_NOT_SCHEDULED' })),
      controls: { records: clientInteractions.length, clientDocumentSubmissions: clientDocuments.length, messagesSentBySystem: 0,
        clientAgreementsVerifiedBySystem: 0, followUpsScheduledBySystem: 0 }
    },
    clientDecisionAcknowledgements: clientDecisionAcknowledgements.slice(-200).map((item)=>({
      acknowledgementId:item.acknowledgementId,clientReference:item.clientReference,
      engagementId:item.engagementId,shareId:item.shareId,decisionTitle:item.decisionTitle,
      decisionOutcome:item.decisionOutcome,status:item.status,verificationStatus:item.verificationStatus,
      recordedAt:item.recordedAt
    })),
    clientDocumentSubmissions: clientDocuments.slice(-200).map((item) => ({
      submissionId:item.submissionId,clientReference:item.clientReference,engagementId:item.engagementId,
      fileName:item.fileName,contentType:item.contentType,size:item.size,status:item.status,
      verificationStatus:item.verificationStatus,professionalReviewStatus:item.professionalReviewStatus,
      vaultItemId:item.vaultItemId,recordedAt:item.recordedAt
    })),
    documents: {
      records: documentRecords.slice(-200).map((item) => ({
        recordId: item.recordId, documentId: item.documentId, documentAction: item.documentAction,
        title: item.title, documentType: item.documentType, version: item.version,
        supersedesVersion: item.supersedesVersion, clientReference: item.clientReference,
        engagementId: item.engagementId, storageReference: item.storageReference,
        vaultItemId: item.vaultItemId || null,
        workProductId: item.workProductId, retentionPolicy: item.retentionPolicy,
        retentionUntil: item.retentionUntil, classification: item.classification,
        status: item.status, verificationStatus: item.verificationStatus, recordedAt: item.recordedAt
      })),
      controls: {
        records: documentRecords.length,
        encryptedVaultLinkedRecords: documentRecords.filter((item) => item.storageReference === 'MRAI_ENCRYPTED_VAULT' && item.vaultItemId).length,
        fileContentsStoredByRegister: 0, accessPoliciesEnforcedByRegister: 0, recordsDeletedByRegister: 0
      }
    },
    commercialHealth: {
      potentiallyUnbilledBillableTime: serviceActivities.filter((item) =>
        item.activityType === 'TIME_ENTRY' && item.billingStatus === 'BILLABLE' &&
        item.invoiceCreated !== true && !billingRecords.some((invoice) =>
          invoice.billingType === 'INVOICE_DRAFT' &&
          invoice.clientReference === item.clientReference &&
          invoice.engagementId === item.engagementId)).map((item) => ({
            activityId: item.activityId, clientReference: item.clientReference || null,
            engagementId: item.engagementId || null, title: item.title,
            durationMinutes: item.durationMinutes,
            estimatedValue: Number.isFinite(item.durationMinutes) &&
              Number.isFinite(item.hourlyRate) && item.currency
              ? Number((item.durationMinutes / 60 * item.hourlyRate).toFixed(2)) : null,
            currency: Number.isFinite(item.hourlyRate) ? item.currency || null : null,
            verificationStatus: 'USER_RECORDED_NOT_VERIFIED'
          })).slice(-100),
      invoiceDraftsAwaitingReview: billingRecords.filter((item) =>
        item.billingType === 'INVOICE_DRAFT' && item.status === 'DRAFT_NOT_ISSUED').length,
      reportedPaymentsAwaitingReconciliation: billingRecords.filter((item) =>
        item.billingType === 'PAYMENT_RECEIPT' && item.status === 'USER_REPORTED_NOT_RECONCILED').length,
      profitabilityStatus: 'NOT_ASSESSED_INCOMPLETE_VERIFIED_COST_AND_REVENUE_DATA',
      cashPositionStatus: 'NOT_CONFIRMED',
      noInvoiceIssuedByThisSummary: true,
      noPaymentReconciledByThisSummary: true
    },
    billing: {
      records: billingRecords.slice(-150).map((item) => ({
        recordId: item.recordId, billingType: item.billingType, title: item.title,
        clientReference: item.clientReference, engagementId: item.engagementId,
        invoiceReference: item.invoiceReference, amount: item.amount,
        taxAmount: item.taxAmount, currency: item.currency, dueDate: item.dueDate,
        paymentReference: item.paymentReference, status: item.status,
        verificationStatus: item.verificationStatus, invoiceIssued: item.invoiceIssued,
        expenseVerified: item.expenseVerified, paymentReconciled: item.paymentReconciled,
        balanceConfirmed: item.balanceConfirmed, taxFiled: item.taxFiled
      })),
      summaries: billingGroups.slice(-100),
      controls: { records: billingRecords.length, invoicesIssuedBySystem: 0,
        paymentsReconciledBySystem: 0, balancesConfirmedBySystem: 0,
        taxFiledBySystem: 0 }
    },
    serviceDelivery: {
      activities: serviceActivities.slice(-150).map((item) => ({
        activityId: item.activityId, activityType: item.activityType, title: item.title,
        clientReference: item.clientReference, engagementId: item.engagementId,
        workDate: item.workDate, durationMinutes: item.durationMinutes,
        billingStatus: item.billingStatus, hourlyRate: item.hourlyRate,
        currency: item.currency, deliverableReference: item.deliverableReference,
        progressStatus: item.progressStatus, status: item.status,
        verificationStatus: item.verificationStatus, invoiceCreated: item.invoiceCreated,
        clientApproved: item.clientApproved, paymentReceived: item.paymentReceived
      })),
      summaries: serviceGroups.slice(-100),
      controls: { activityRecords: serviceActivities.length,
        billableTimeIsUserClassified: true, invoicesCreatedBySystem: 0,
        clientApprovalsRecordedBySystem: 0, paymentsReceivedBySystem: 0 }
    },
    clientEngagements: {
      records: engagementRecords.slice(-100).map((item) => ({
        recordId: item.recordId, engagementId: item.engagementId,
        engagementType: item.engagementType, clientReference: item.clientReference,
        title: item.title, scope: item.scope, deliverable: item.deliverable,
        milestone: item.milestone, obligation: item.obligation,
        feeAmount: item.feeAmount, currency: item.currency, dueDate: item.dueDate,
        termsReference: item.termsReference, status: item.status,
        verificationStatus: item.verificationStatus, contractExecuted: item.contractExecuted,
        clientAccepted: item.clientAccepted, obligationDischarged: item.obligationDischarged,
        variationApplied: item.variationApplied, invoiceIssued: item.invoiceIssued,
        paymentReceived: item.paymentReceived
      })),
      workflows: engagementGroups.slice(-50),
      controls: { records: engagementRecords.length, contractsExecutedBySystem: 0,
        variationsAppliedBySystem: 0, invoicesIssuedBySystem: 0, paymentsReceivedBySystem: 0 }
    },
    procurement: {
      records: procurementRecords.slice(-100).map((item) => ({
        recordId: item.recordId, procurementId: item.procurementId,
        procurementType: item.procurementType, title: item.title, supplier: item.supplier,
        amount: item.amount, currency: item.currency, quantity: item.quantity, unit: item.unit,
        scopeReference: item.scopeReference, relatedReference: item.relatedReference,
        status: item.status, verificationStatus: item.verificationStatus,
        approvalGranted: item.approvalGranted, purchaseOrderIssued: item.purchaseOrderIssued,
        deliveryVerified: item.deliveryVerified, invoicePaid: item.invoicePaid
      })),
      workflows: procurementGroups.slice(-50),
      controls: {
        records: procurementRecords.length,
        approvalsGrantedBySystem: 0,
        purchaseOrdersIssuedBySystem: 0,
        paymentsMadeBySystem: 0
      }
    },
    financialControl: {
      entries: financialEntries.slice(-100).map((entry) => ({
        entryId: entry.entryId, entryType: entry.entryType, description: entry.description,
        amount: entry.amount, currency: entry.currency, category: entry.category,
        period: entry.period, projectReference: entry.projectReference,
        counterparty: entry.counterparty, reference: entry.reference,
        transactionStatus: entry.transactionStatus,
        verificationStatus: entry.verificationStatus, recordedAt: entry.recordedAt
      })),
      summaries: financialGroups.slice(0, 100),
      totals: {
        budgetEntries: financialEntries.filter((x) => x.entryType === 'BUDGET').length,
        actualEntries: financialEntries.filter((x) => x.entryType === 'ACTUAL').length,
        commitmentEntries: financialEntries.filter((x) => x.entryType === 'COMMITMENT').length,
        forecastEntries: financialEntries.filter((x) => x.entryType === 'FORECAST').length
      },
      verification: 'ALL_ENTRIES_USER_RECORDED_NOT_INDEPENDENTLY_VERIFIED',
      externalAccountingConnected: false
    },
    resources: {
      entries: resources.slice(-50).map((item) => ({
        resourceId: item.resourceId, name: item.name, resourceType: item.resourceType,
        capacity: item.capacity, allocated: item.allocated, unit: item.unit, period: item.period,
        cost: item.cost, currency: item.currency, projectReference: item.projectReference,
        capacityStatus: item.capacityStatus, verificationStatus: item.verificationStatus
      })),
      summaries: resourceGroups.slice(0, 50),
      overAllocated: resourceGroups.filter((item) => item.status === 'OVER_ALLOCATED').length,
      insufficientData: resourceGroups.filter((item) => item.status === 'INSUFFICIENT_DATA').length
    },
    portfolio: {
      activeProjects: projects.filter((x) => !['CLOSED', 'CANCELLED'].includes(x.status)).length,
      projects
    },
    workProducts: products.slice(-20).map((x) => {
      const latestReview = list(record.qualityReviews)
        .filter((review) => review.productId === x.productId && review.productVersion === x.version)
        .slice(-1)[0] || null;
      return {
        productId: x.productId, version: x.version, title: x.title, type: x.type,
        status: x.status, lifecycleStageId: x.lifecycleStageId,
        workPackageId: x.workPackageId || null,
        expectedDeliverable: x.expectedDeliverable || null,
        deliverableReference: x.deliverableReference || null,
        evidenceCount: Array.isArray(x.evidence) ? x.evidence.length : 0,
        qualityReviewStatus: latestReview?.status || 'NOT_REVIEWED',
        createdAt: x.createdAt
      };
    }),
    actions: { open: openActions.length, overdue: overdue.length, items: scheduledActions.slice(0, 30) },
    schedule: {
      dueNextSevenDays: scheduledActions.filter((item) =>
        Number.isFinite(item.dueAt) && item.dueAt >= Date.now() && item.dueAt <= Date.now() + 7 * 86400000).length,
      dependencyBlocked: scheduledActions.filter((item) => item.dependencyBlocked).length,
      missingDependencyReferences: scheduledActions.reduce((sum, item) => sum + item.missingDependencies.length, 0),
      ownerWorkload,
      capacityStatus: 'NOT_ASSESSED_NO_CONFIRMED_CAPACITY_DATA',
      items: scheduledActions.slice().sort((left, right) =>
        (left.dueAt || Number.MAX_SAFE_INTEGER) - (right.dueAt || Number.MAX_SAFE_INTEGER)).slice(0, 30)
    },
    decisions: { awaitingDecision: unresolvedDecisions.length, items: unresolvedDecisions.slice(0, 20) },
    research: {
      sourceCount: sources.length,
      sources: sources.slice(-20).map((source) => ({
        sourceId: source.sourceId, title: source.title, publisher: source.publisher || null,
        url: source.url || null, sourceType: source.sourceType || 'UNSPECIFIED',
        jurisdiction: source.jurisdiction || null, topic: source.topic || null,
        publishedAt: source.publishedAt ?? null, accessedAt: source.accessedAt ?? null,
        effectiveFrom: source.effectiveFrom || null, effectiveTo: source.effectiveTo || null,
        sourceStatus: source.sourceStatus || 'STATUS_UNKNOWN',
        verificationStatus: source.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'
      }))
    },
    meetings: latestMeeting,
    handovers: list(record.handovers, 10).map((item) => {
      const product = products.filter((candidate) =>
        candidate.productId === item.productId && candidate.version === item.productVersion).slice(-1)[0];
      const qualityReview = list(record.qualityReviews).filter((review) =>
        review.productId === item.productId && review.productVersion === item.productVersion).slice(-1)[0] || null;
      const professionalReview = list(record.professionalReviews).filter((review) =>
        review.productId === item.productId && review.productVersion === item.productVersion).slice(-1)[0] || null;
      return {
        handoverId: item.handoverId, recipient: item.recipient, productId: item.productId,
        productVersion: item.productVersion, productExists: Boolean(product),
        qualityReviewStatus: qualityReview?.status || 'NOT_REVIEWED',
        professionalReviewStatus: professionalReview?.status || 'NOT_REQUESTED',
        reviewerIdentityStatus: professionalReview?.reviewerIdentityStatus || 'NOT_VERIFIED',
        reviewerCompetenceStatus: professionalReview?.reviewerCompetenceStatus || 'NOT_VERIFIED',
        approvalStatus: 'NOT_APPROVED', deliveryStatus: 'NOT_DELIVERED',
        deliveryBlocked: true, status: item.status
      };
    }),
    professionalReviews: list(record.professionalReviews, 30),
    toolRuns: list(record.toolRuns, 30),
    knowledge: list(record.knowledge, 30),
    lessons: list(record.lessons, 50).map((item) => ({
      lessonId: item.lessonId, title: item.title, context: item.context,
      whatWorked: item.whatWorked || null, whatDidNotWork: item.whatDidNotWork || null,
      lesson: item.lesson, reuseWhen: item.reuseWhen || null, outcome: item.outcome,
      projectReference: item.projectReference || null, sourceReferences: item.sourceReferences || [],
      provenance: item.provenance || 'USER_RECORDED_EXPERIENCE',
      verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'
    })),
    researchKnowledge: buildProfessionalResearchKnowledgeBrief(record, '', { limit: 20 }),
    practiceOperations: list(record.practiceOperations, 30),
    voiceNotes: voiceNotes.slice(-20).map((item) => ({
      noteId: item.noteId, transcript: item.transcript,
      clientReference: item.clientReference || null,
      projectReference: item.projectReference || null,
      sourceModality: item.sourceModality,
      transcriptionStatus: item.transcriptionStatus,
      recordedAt: item.recordedAt
    })),
    latestQualityReview: latestReview,
    risks: list(work.riskRegister, 20),
    evidenceLibrary: list(record.evidenceLibrary, 100).map((item) => ({
      evidenceId: item.evidenceId,
      description: item.description,
      sourceTitle: item.sourceTitle || null,
      reference: item.reference || null,
      jurisdiction: item.jurisdiction || null,
      topic: item.topic || null,
      effectiveFrom: item.effectiveFrom || null,
      effectiveTo: item.effectiveTo || null,
      sourceStatus: item.sourceStatus || 'STATUS_UNKNOWN',
      provenance: item.provenance || 'UNSPECIFIED',
      verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED',
      recordedAt: item.recordedAt || null,
      links: {
        workPackageIds: Array.isArray(item.links?.workPackageIds) ? item.links.workPackageIds : [],
        productVersions: Array.isArray(item.links?.productVersions) ? item.links.productVersions : []
      }
    })),
    workPackageEvidence: list(record.workPackageEvidence, 100).map((item) => ({
      evidenceId: item.evidenceId, workPackageId: item.workPackageId,
      description: item.description, verificationStatus: item.verificationStatus
    })),
    blockers: (Array.isArray(work.workPackages) ? work.workPackages : [])
      .filter((x) => x.status === 'BLOCKED' || x.blocked === true)
      .map((x) => ({ workPackageId: x.id, issue: x.blocker || x.instruction })),
    counts: {
      products: products.length, sources: sources.length,
      evidenceItems: list(record.evidenceLibrary, 1000).length,
      evidenceLinkedToWorkPackages: list(record.workPackageEvidence, 1000).length,
      actions: actions.length, decisions: decisions.length, lessons: list(record.lessons, 1000).length, plans: list(record.plans, 1000).length, resources: resources.length, financialEntries: financialEntries.length, procurementRecords: procurementRecords.length, engagementRecords: engagementRecords.length, serviceActivities: serviceActivities.length, billingRecords: billingRecords.length, clientInteractions: clientInteractions.length, clientDocumentSubmissions:clientDocuments.length, clientDecisionAcknowledgements:clientDecisionAcknowledgements.length, documentRecords: documentRecords.length, voiceNotes: voiceNotes.length
    },
    dataLimitations: [
      'Deadlines and overdue labels use only explicitly recorded due dates.',
      'Dependency readiness is derived only from recorded action IDs and statuses.',
      'Owner workload is a count of assigned open actions, not a measure of available capacity.',
      'Resource capacity and costs are user-supplied estimates and are not independently verified.',
      'Financial actuals, budgets, commitments and forecasts are user-recorded inputs, not bank- or accounting-system verified transactions.',
      'Procurement records are user-supplied and unverified; quotations are compared only when scope, currency, quantity and unit match.',\n      'Client engagement records are user-supplied and unverified; mandates and variations remain drafts until separately authorised and executed.',\n      'Time and service activity are user-recorded; billable classification is not independently verified and recorded time is not an invoice.',\n      'Billing records are user-supplied and unverified; invoice and credit-note records remain drafts, and reported payments are not reconciled.',\n      'Client interaction history is user-recorded; it does not prove a message was sent, consent obtained, an agreement reached or a follow-up scheduled.',
      'Document register entries preserve metadata and version references only; they do not store files, enforce access permissions, prove authenticity or delete records.',
      'Retention dates and classifications are user-recorded metadata; no statutory retention period or deletion decision is inferred.',\n      'Billing summaries group by client and currency but do not establish tax treatment, issued invoices, receivables or confirmed balances.',\n      'Deliverable progress is a reported status, not proof of completion, client acceptance or payment.',\n      'Recorded deliverables, milestones and obligations do not prove acceptance, completion or discharge; fees are not invoices or payments.',
      'Approval requests, purchase-order drafts, delivery records and invoice records do not themselves grant approval, issue orders, verify receipt or pay invoices.',
      'Financial comparisons are grouped by currency, period, project and category; unlike currencies and periods are never combined.',
      'Capacity comparisons combine only matching resource names, periods and units; missing capacity is never treated as zero.',
      'A source is not verified merely because it is recorded.',
      'A draft is not approved, signed or delivered.',
      'A meeting note or handover does not create commitments for other people.',
      'This dashboard does not establish legal, regulatory or professional compliance.'
    ]
  };
}

export function reviewProfessionalWorkProduct(product, requirements = {}) {
  if (!isRecord(product) || typeof product.content !== 'string') {
    return { ok: false, code: 'WORK_PRODUCT_INVALID' };
  }
  const content = product.content.trim();
  const findings = [];
  if (!cleanText(product.title, 180)) findings.push({ severity: 'BLOCKER', code: 'TITLE_MISSING', detail: 'Give this work product a clear title.' });
  if (content.length < 80) findings.push({ severity: 'WARNING', code: 'CONTENT_TOO_SHORT_TO_REVIEW', detail: 'The draft is very short; check whether it is complete.' });
  const criteria = Array.isArray(requirements.acceptanceCriteria) ? requirements.acceptanceCriteria : [];
  for (const criterion of criteria.slice(0, 40)) {
    if (typeof criterion !== 'string' || !criterion.trim()) continue;
    const terms = criterion.toLocaleLowerCase().split(/\s+/).filter((w) => w.length > 4).slice(0, 5);
    if (terms.length && !terms.some((term) => content.toLocaleLowerCase().includes(term))) {
      findings.push({ severity: 'REVIEW', code: 'ACCEPTANCE_CRITERION_NOT_OBVIOUS', detail: criterion });
    }
  }
  const evidence = Array.isArray(product.evidence) ? product.evidence : [];
  const evidenceRequirements = Array.isArray(requirements.evidenceRequirements)
    ? requirements.evidenceRequirements.filter((item) => typeof item === 'string' && item.trim()).slice(0, 40)
    : [];
  if (requirements.evidenceRequired === true && evidence.length === 0) {
    findings.push({ severity: 'BLOCKER', code: 'EVIDENCE_MISSING', detail: 'Required supporting evidence has not been attached.' });
  }
  const unverifiedEvidenceCount = evidence.filter((item) =>
    item?.verificationStatus !== 'VERIFIED').length;
  if (unverifiedEvidenceCount) {
    findings.push({
      severity: 'REVIEW',
      code: 'EVIDENCE_NOT_INDEPENDENTLY_VERIFIED',
      detail: unverifiedEvidenceCount + ' supplied evidence item(s) still need source and professional verification.'
    });
  }
  if (evidenceRequirements.length) {
    findings.push({
      severity: 'REVIEW',
      code: 'PROFESSIONAL_EVIDENCE_REQUIREMENTS_CONFIRMATION',
      detail: 'Confirm that each discipline-specific evidence requirement is satisfied; this automated check cannot establish evidence sufficiency.',
      requirements: evidenceRequirements
    });
  }
  const hasUncertaintyLanguage = /\b(assum|estimate|unknown|unverified|not confirmed|to be confirmed)\b/i.test(content);
  return {
    ok: true,
    status: findings.some((x) => x.severity === 'BLOCKER') ? 'REVIEW_BLOCKED'
      : findings.length ? 'REVIEW_REQUIRED' : 'NO_OBVIOUS_ISSUES_FOUND',
    findings,
    checks: {
      titlePresent: Boolean(cleanText(product.title, 180)),
      contentLength: content.length,
      evidenceCount: evidence.length,
      unverifiedEvidenceCount,
      evidenceRequirementsToConfirm: evidenceRequirements,
      expectedDeliverable: product.expectedDeliverable || null,
      uncertaintyExplicitlyMentioned: hasUncertaintyLanguage,
      acceptanceCriteriaChecked: criteria.length
    },
    limitations: [
      'This is a structural completeness check, not a fact check or professional certification.',
      'It does not verify calculations, source authenticity, current standards or legal compliance.',
      'A competent human reviewer must perform the required substantive review.'
    ]
  };
}

      submissionId:item.submissionId,clientReference:item.clientReference,engagementId:item.engagementId,
      fileName:item.fileName,contentType:item.contentType,size:item.size,status:item.status,
      verificationStatus:item.verificationStatus,professionalReviewStatus:item.professionalReviewStatus,
      vaultItemId:item.vaultItemId,recordedAt:item.recordedAt
    })),
    documents: {
      records: documentRecords.slice(-200).map((item) => ({
        recordId: item.recordId, documentId: item.documentId, documentAction: item.documentAction,
        title: item.title, documentType: item.documentType, version: item.version,
        supersedesVersion: item.supersedesVersion, clientReference: item.clientReference,
        engagementId: item.engagementId, storageReference: item.storageReference,
        vaultItemId: item.vaultItemId || null,
        workProductId: item.workProductId, retentionPolicy: item.retentionPolicy,
        retentionUntil: item.retentionUntil, classification: item.classification,
        status: item.status, verificationStatus: item.verificationStatus, recordedAt: item.recordedAt
      })),
      controls: {
        records: documentRecords.length,
        encryptedVaultLinkedRecords: documentRecords.filter((item) => item.storageReference === 'MRAI_ENCRYPTED_VAULT' && item.vaultItemId).length,
        fileContentsStoredByRegister: 0, accessPoliciesEnforcedByRegister: 0, recordsDeletedByRegister: 0
      }
    },
    commercialHealth: {
      potentiallyUnbilledBillableTime: serviceActivities.filter((item) =>
        item.activityType === 'TIME_ENTRY' && item.billingStatus === 'BILLABLE' &&
        item.invoiceCreated !== true && !billingRecords.some((invoice) =>
          invoice.billingType === 'INVOICE_DRAFT' &&
          invoice.clientReference === item.clientReference &&
          invoice.engagementId === item.engagementId)).map((item) => ({
            activityId: item.activityId, clientReference: item.clientReference || null,
            engagementId: item.engagementId || null, title: item.title,
            durationMinutes: item.durationMinutes,
            estimatedValue: Number.isFinite(item.durationMinutes) &&
              Number.isFinite(item.hourlyRate) && item.currency
              ? Number((item.durationMinutes / 60 * item.hourlyRate).toFixed(2)) : null,
            currency: Number.isFinite(item.hourlyRate) ? item.currency || null : null,
            verificationStatus: 'USER_RECORDED_NOT_VERIFIED'
          })).slice(-100),
      invoiceDraftsAwaitingReview: billingRecords.filter((item) =>
        item.billingType === 'INVOICE_DRAFT' && item.status === 'DRAFT_NOT_ISSUED').length,
      reportedPaymentsAwaitingReconciliation: billingRecords.filter((item) =>
        item.billingType === 'PAYMENT_RECEIPT' && item.status === 'USER_REPORTED_NOT_RECONCILED').length,
      profitabilityStatus: 'NOT_ASSESSED_INCOMPLETE_VERIFIED_COST_AND_REVENUE_DATA',
      cashPositionStatus: 'NOT_CONFIRMED',
      noInvoiceIssuedByThisSummary: true,
      noPaymentReconciledByThisSummary: true
    },
    billing: {
      records: billingRecords.slice(-150).map((item) => ({
        recordId: item.recordId, billingType: item.billingType, title: item.title,
        clientReference: item.clientReference, engagementId: item.engagementId,
        invoiceReference: item.invoiceReference, amount: item.amount,
        taxAmount: item.taxAmount, currency: item.currency, dueDate: item.dueDate,
        paymentReference: item.paymentReference, status: item.status,
        verificationStatus: item.verificationStatus, invoiceIssued: item.invoiceIssued,
        expenseVerified: item.expenseVerified, paymentReconciled: item.paymentReconciled,
        balanceConfirmed: item.balanceConfirmed, taxFiled: item.taxFiled
      })),
      summaries: billingGroups.slice(-100),
      controls: { records: billingRecords.length, invoicesIssuedBySystem: 0,
        paymentsReconciledBySystem: 0, balancesConfirmedBySystem: 0,
        taxFiledBySystem: 0 }
    },
    serviceDelivery: {
      activities: serviceActivities.slice(-150).map((item) => ({
        activityId: item.activityId, activityType: item.activityType, title: item.title,
        clientReference: item.clientReference, engagementId: item.engagementId,
        workDate: item.workDate, durationMinutes: item.durationMinutes,
        billingStatus: item.billingStatus, hourlyRate: item.hourlyRate,
        currency: item.currency, deliverableReference: item.deliverableReference,
        progressStatus: item.progressStatus, status: item.status,
        verificationStatus: item.verificationStatus, invoiceCreated: item.invoiceCreated,
        clientApproved: item.clientApproved, paymentReceived: item.paymentReceived
      })),
      summaries: serviceGroups.slice(-100),
      controls: { activityRecords: serviceActivities.length,
        billableTimeIsUserClassified: true, invoicesCreatedBySystem: 0,
        clientApprovalsRecordedBySystem: 0, paymentsReceivedBySystem: 0 }
    },
    clientEngagements: {
      records: engagementRecords.slice(-100).map((item) => ({
        recordId: item.recordId, engagementId: item.engagementId,
        engagementType: item.engagementType, clientReference: item.clientReference,
        title: item.title, scope: item.scope, deliverable: item.deliverable,
        milestone: item.milestone, obligation: item.obligation,
        feeAmount: item.feeAmount, currency: item.currency, dueDate: item.dueDate,
        termsReference: item.termsReference, status: item.status,
        verificationStatus: item.verificationStatus, contractExecuted: item.contractExecuted,
        clientAccepted: item.clientAccepted, obligationDischarged: item.obligationDischarged,
        variationApplied: item.variationApplied, invoiceIssued: item.invoiceIssued,
        paymentReceived: item.paymentReceived
      })),
      workflows: engagementGroups.slice(-50),
      controls: { records: engagementRecords.length, contractsExecutedBySystem: 0,
        variationsAppliedBySystem: 0, invoicesIssuedBySystem: 0, paymentsReceivedBySystem: 0 }
    },
    procurement: {
      records: procurementRecords.slice(-100).map((item) => ({
        recordId: item.recordId, procurementId: item.procurementId,
        procurementType: item.procurementType, title: item.title, supplier: item.supplier,
        amount: item.amount, currency: item.currency, quantity: item.quantity, unit: item.unit,
        scopeReference: item.scopeReference, relatedReference: item.relatedReference,
        status: item.status, verificationStatus: item.verificationStatus,
        approvalGranted: item.approvalGranted, purchaseOrderIssued: item.purchaseOrderIssued,
        deliveryVerified: item.deliveryVerified, invoicePaid: item.invoicePaid
      })),
      workflows: procurementGroups.slice(-50),
      controls: {
        records: procurementRecords.length,
        approvalsGrantedBySystem: 0,
        purchaseOrdersIssuedBySystem: 0,
        paymentsMadeBySystem: 0
      }
    },
    financialControl: {
      entries: financialEntries.slice(-100).map((entry) => ({
        entryId: entry.entryId, entryType: entry.entryType, description: entry.description,
        amount: entry.amount, currency: entry.currency, category: entry.category,
        period: entry.period, projectReference: entry.projectReference,
        counterparty: entry.counterparty, reference: entry.reference,
        transactionStatus: entry.transactionStatus,
        verificationStatus: entry.verificationStatus, recordedAt: entry.recordedAt
      })),
      summaries: financialGroups.slice(0, 100),
      totals: {
        budgetEntries: financialEntries.filter((x) => x.entryType === 'BUDGET').length,
        actualEntries: financialEntries.filter((x) => x.entryType === 'ACTUAL').length,
        commitmentEntries: financialEntries.filter((x) => x.entryType === 'COMMITMENT').length,
        forecastEntries: financialEntries.filter((x) => x.entryType === 'FORECAST').length
      },
      verification: 'ALL_ENTRIES_USER_RECORDED_NOT_INDEPENDENTLY_VERIFIED',
      externalAccountingConnected: false
    },
    resources: {
      entries: resources.slice(-50).map((item) => ({
        resourceId: item.resourceId, name: item.name, resourceType: item.resourceType,
        capacity: item.capacity, allocated: item.allocated, unit: item.unit, period: item.period,
        cost: item.cost, currency: item.currency, projectReference: item.projectReference,
        capacityStatus: item.capacityStatus, verificationStatus: item.verificationStatus
      })),
      summaries: resourceGroups.slice(0, 50),
      overAllocated: resourceGroups.filter((item) => item.status === 'OVER_ALLOCATED').length,
      insufficientData: resourceGroups.filter((item) => item.status === 'INSUFFICIENT_DATA').length
    },
    portfolio: {
      activeProjects: projects.filter((x) => !['CLOSED', 'CANCELLED'].includes(x.status)).length,
      projects
    },
    workProducts: products.slice(-20).map((x) => {
      const latestReview = list(record.qualityReviews)
        .filter((review) => review.productId === x.productId && review.productVersion === x.version)
        .slice(-1)[0] || null;
      return {
        productId: x.productId, version: x.version, title: x.title, type: x.type,
        status: x.status, lifecycleStageId: x.lifecycleStageId,
        workPackageId: x.workPackageId || null,
        expectedDeliverable: x.expectedDeliverable || null,
        deliverableReference: x.deliverableReference || null,
        evidenceCount: Array.isArray(x.evidence) ? x.evidence.length : 0,
        qualityReviewStatus: latestReview?.status || 'NOT_REVIEWED',
        createdAt: x.createdAt
      };
    }),
    actions: { open: openActions.length, overdue: overdue.length, items: scheduledActions.slice(0, 30) },
    schedule: {
      dueNextSevenDays: scheduledActions.filter((item) =>
        Number.isFinite(item.dueAt) && item.dueAt >= Date.now() && item.dueAt <= Date.now() + 7 * 86400000).length,
      dependencyBlocked: scheduledActions.filter((item) => item.dependencyBlocked).length,
      missingDependencyReferences: scheduledActions.reduce((sum, item) => sum + item.missingDependencies.length, 0),
      ownerWorkload,
      capacityStatus: 'NOT_ASSESSED_NO_CONFIRMED_CAPACITY_DATA',
      items: scheduledActions.slice().sort((left, right) =>
        (left.dueAt || Number.MAX_SAFE_INTEGER) - (right.dueAt || Number.MAX_SAFE_INTEGER)).slice(0, 30)
    },
    decisions: { awaitingDecision: unresolvedDecisions.length, items: unresolvedDecisions.slice(0, 20) },
    research: {
      sourceCount: sources.length,
      sources: sources.slice(-20).map((source) => ({
        sourceId: source.sourceId, title: source.title, publisher: source.publisher || null,
        url: source.url || null, sourceType: source.sourceType || 'UNSPECIFIED',
        jurisdiction: source.jurisdiction || null, topic: source.topic || null,
        publishedAt: source.publishedAt ?? null, accessedAt: source.accessedAt ?? null,
        effectiveFrom: source.effectiveFrom || null, effectiveTo: source.effectiveTo || null,
        sourceStatus: source.sourceStatus || 'STATUS_UNKNOWN',
        verificationStatus: source.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'
      }))
    },
    meetings: latestMeeting,
    handovers: list(record.handovers, 10).map((item) => {
      const product = products.filter((candidate) =>
        candidate.productId === item.productId && candidate.version === item.productVersion).slice(-1)[0];
      const qualityReview = list(record.qualityReviews).filter((review) =>
        review.productId === item.productId && review.productVersion === item.productVersion).slice(-1)[0] || null;
      const professionalReview = list(record.professionalReviews).filter((review) =>
        review.productId === item.productId && review.productVersion === item.productVersion).slice(-1)[0] || null;
      return {
        handoverId: item.handoverId, recipient: item.recipient, productId: item.productId,
        productVersion: item.productVersion, productExists: Boolean(product),
        qualityReviewStatus: qualityReview?.status || 'NOT_REVIEWED',
        professionalReviewStatus: professionalReview?.status || 'NOT_REQUESTED',
        reviewerIdentityStatus: professionalReview?.reviewerIdentityStatus || 'NOT_VERIFIED',
        reviewerCompetenceStatus: professionalReview?.reviewerCompetenceStatus || 'NOT_VERIFIED',
        approvalStatus: 'NOT_APPROVED', deliveryStatus: 'NOT_DELIVERED',
        deliveryBlocked: true, status: item.status
      };
    }),
    professionalReviews: list(record.professionalReviews, 30),
    toolRuns: list(record.toolRuns, 30),
    knowledge: list(record.knowledge, 30),
    lessons: list(record.lessons, 50).map((item) => ({
      lessonId: item.lessonId, title: item.title, context: item.context,
      whatWorked: item.whatWorked || null, whatDidNotWork: item.whatDidNotWork || null,
      lesson: item.lesson, reuseWhen: item.reuseWhen || null, outcome: item.outcome,
      projectReference: item.projectReference || null, sourceReferences: item.sourceReferences || [],
      provenance: item.provenance || 'USER_RECORDED_EXPERIENCE',
      verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED'
    })),
    researchKnowledge: buildProfessionalResearchKnowledgeBrief(record, '', { limit: 20 }),
    practiceOperations: list(record.practiceOperations, 30),
    voiceNotes: voiceNotes.slice(-20).map((item) => ({
      noteId: item.noteId, transcript: item.transcript,
      clientReference: item.clientReference || null,
      projectReference: item.projectReference || null,
      sourceModality: item.sourceModality,
      transcriptionStatus: item.transcriptionStatus,
      recordedAt: item.recordedAt
    })),
    latestQualityReview: latestReview,
    risks: list(work.riskRegister, 20),
    evidenceLibrary: list(record.evidenceLibrary, 100).map((item) => ({
      evidenceId: item.evidenceId,
      description: item.description,
      sourceTitle: item.sourceTitle || null,
      reference: item.reference || null,
      jurisdiction: item.jurisdiction || null,
      topic: item.topic || null,
      effectiveFrom: item.effectiveFrom || null,
      effectiveTo: item.effectiveTo || null,
      sourceStatus: item.sourceStatus || 'STATUS_UNKNOWN',
      provenance: item.provenance || 'UNSPECIFIED',
      verificationStatus: item.verificationStatus || 'NOT_INDEPENDENTLY_VERIFIED',
      recordedAt: item.recordedAt || null,
      links: {
        workPackageIds: Array.isArray(item.links?.workPackageIds) ? item.links.workPackageIds : [],
        productVersions: Array.isArray(item.links?.productVersions) ? item.links.productVersions : []
      }
    })),
    workPackageEvidence: list(record.workPackageEvidence, 100).map((item) => ({
      evidenceId: item.evidenceId, workPackageId: item.workPackageId,
      description: item.description, verificationStatus: item.verificationStatus
    })),
    blockers: (Array.isArray(work.workPackages) ? work.workPackages : [])
      .filter((x) => x.status === 'BLOCKED' || x.blocked === true)
      .map((x) => ({ workPackageId: x.id, issue: x.blocker || x.instruction })),
    counts: {
      products: products.length, sources: sources.length,
      evidenceItems: list(record.evidenceLibrary, 1000).length,
      evidenceLinkedToWorkPackages: list(record.workPackageEvidence, 1000).length,
      actions: actions.length, decisions: decisions.length, lessons: list(record.lessons, 1000).length, plans: list(record.plans, 1000).length, resources: resources.length, financialEntries: financialEntries.length, procurementRecords: procurementRecords.length, engagementRecords: engagementRecords.length, serviceActivities: serviceActivities.length, billingRecords: billingRecords.length, clientInteractions: clientInteractions.length, clientDocumentSubmissions:clientDocuments.length, documentRecords: documentRecords.length, voiceNotes: voiceNotes.length
    },
    dataLimitations: [
      'Deadlines and overdue labels use only explicitly recorded due dates.',
      'Dependency readiness is derived only from recorded action IDs and statuses.',
      'Owner workload is a count of assigned open actions, not a measure of available capacity.',
      'Resource capacity and costs are user-supplied estimates and are not independently verified.',
      'Financial actuals, budgets, commitments and forecasts are user-recorded inputs, not bank- or accounting-system verified transactions.',
      'Procurement records are user-supplied and unverified; quotations are compared only when scope, currency, quantity and unit match.',\n      'Client engagement records are user-supplied and unverified; mandates and variations remain drafts until separately authorised and executed.',\n      'Time and service activity are user-recorded; billable classification is not independently verified and recorded time is not an invoice.',\n      'Billing records are user-supplied and unverified; invoice and credit-note records remain drafts, and reported payments are not reconciled.',\n      'Client interaction history is user-recorded; it does not prove a message was sent, consent obtained, an agreement reached or a follow-up scheduled.',
      'Document register entries preserve metadata and version references only; they do not store files, enforce access permissions, prove authenticity or delete records.',
      'Retention dates and classifications are user-recorded metadata; no statutory retention period or deletion decision is inferred.',\n      'Billing summaries group by client and currency but do not establish tax treatment, issued invoices, receivables or confirmed balances.',\n      'Deliverable progress is a reported status, not proof of completion, client acceptance or payment.',\n      'Recorded deliverables, milestones and obligations do not prove acceptance, completion or discharge; fees are not invoices or payments.',
      'Approval requests, purchase-order drafts, delivery records and invoice records do not themselves grant approval, issue orders, verify receipt or pay invoices.',
      'Financial comparisons are grouped by currency, period, project and category; unlike currencies and periods are never combined.',
      'Capacity comparisons combine only matching resource names, periods and units; missing capacity is never treated as zero.',
      'A source is not verified merely because it is recorded.',
      'A draft is not approved, signed or delivered.',
      'A meeting note or handover does not create commitments for other people.',
      'This dashboard does not establish legal, regulatory or professional compliance.'
    ]
  };
}

export function reviewProfessionalWorkProduct(product, requirements = {}) {
  if (!isRecord(product) || typeof product.content !== 'string') {
    return { ok: false, code: 'WORK_PRODUCT_INVALID' };
  }
  const content = product.content.trim();
  const findings = [];
  if (!cleanText(product.title, 180)) findings.push({ severity: 'BLOCKER', code: 'TITLE_MISSING', detail: 'Give this work product a clear title.' });
  if (content.length < 80) findings.push({ severity: 'WARNING', code: 'CONTENT_TOO_SHORT_TO_REVIEW', detail: 'The draft is very short; check whether it is complete.' });
  const criteria = Array.isArray(requirements.acceptanceCriteria) ? requirements.acceptanceCriteria : [];
  for (const criterion of criteria.slice(0, 40)) {
    if (typeof criterion !== 'string' || !criterion.trim()) continue;
    const terms = criterion.toLocaleLowerCase().split(/\s+/).filter((w) => w.length > 4).slice(0, 5);
    if (terms.length && !terms.some((term) => content.toLocaleLowerCase().includes(term))) {
      findings.push({ severity: 'REVIEW', code: 'ACCEPTANCE_CRITERION_NOT_OBVIOUS', detail: criterion });
    }
  }
  const evidence = Array.isArray(product.evidence) ? product.evidence : [];
  const evidenceRequirements = Array.isArray(requirements.evidenceRequirements)
    ? requirements.evidenceRequirements.filter((item) => typeof item === 'string' && item.trim()).slice(0, 40)
    : [];
  if (requirements.evidenceRequired === true && evidence.length === 0) {
    findings.push({ severity: 'BLOCKER', code: 'EVIDENCE_MISSING', detail: 'Required supporting evidence has not been attached.' });
  }
  const unverifiedEvidenceCount = evidence.filter((item) =>
    item?.verificationStatus !== 'VERIFIED').length;
  if (unverifiedEvidenceCount) {
    findings.push({
      severity: 'REVIEW',
      code: 'EVIDENCE_NOT_INDEPENDENTLY_VERIFIED',
      detail: unverifiedEvidenceCount + ' supplied evidence item(s) still need source and professional verification.'
    });
  }
  if (evidenceRequirements.length) {
    findings.push({
      severity: 'REVIEW',
      code: 'PROFESSIONAL_EVIDENCE_REQUIREMENTS_CONFIRMATION',
      detail: 'Confirm that each discipline-specific evidence requirement is satisfied; this automated check cannot establish evidence sufficiency.',
      requirements: evidenceRequirements
    });
  }
  const hasUncertaintyLanguage = /\b(assum|estimate|unknown|unverified|not confirmed|to be confirmed)\b/i.test(content);
  return {
    ok: true,
    status: findings.some((x) => x.severity === 'BLOCKER') ? 'REVIEW_BLOCKED'
      : findings.length ? 'REVIEW_REQUIRED' : 'NO_OBVIOUS_ISSUES_FOUND',
    findings,
    checks: {
      titlePresent: Boolean(cleanText(product.title, 180)),
      contentLength: content.length,
      evidenceCount: evidence.length,
      unverifiedEvidenceCount,
      evidenceRequirementsToConfirm: evidenceRequirements,
      expectedDeliverable: product.expectedDeliverable || null,
      uncertaintyExplicitlyMentioned: hasUncertaintyLanguage,
      acceptanceCriteriaChecked: criteria.length
    },
    limitations: [
      'This is a structural completeness check, not a fact check or professional certification.',
      'It does not verify calculations, source authenticity, current standards or legal compliance.',
      'A competent human reviewer must perform the required substantive review.'
    ]
  };
}
