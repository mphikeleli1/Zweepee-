const TERMINAL = new Set(['COMPLETED','FAILED','CANCELLED']);
const ATTENTION = new Set(['WAITING_FOR_USER_INPUT','AWAITING_APPROVAL','UNCERTAIN','RECOVERY_REQUIRED']);

function cleanTask(task) {
  return {
    taskId: task.taskId,
    intent: task.intent,
    capabilityId: task.capabilityId,
    status: task.status,
    availability: task.availability || null,
    requiresApproval: task.requiresApproval === true,
    updatedAt: Number.isSafeInteger(task.updatedAt) ? task.updatedAt : null,
    failureCode: typeof task.failureCode === 'string' ? task.failureCode : null
  };
}

/**
 * One actor-scoped command view across every Core capability.
 * This is a projection of persisted state, not a claim that a provider action
 * succeeded or that an approval has been granted.
 */
export function buildAssistantOperatingDashboard({ tasks = [], journeys = [], now = Date.now() } = {}) {
  if (!Array.isArray(tasks) || !Array.isArray(journeys) || !Number.isSafeInteger(now) || now < 0) {
    return { ok:false,code:'ASSISTANT_DASHBOARD_INPUT_INVALID' };
  }
  const activeTasks = tasks.filter(task => task && typeof task.taskId === 'string' &&
    !TERMINAL.has(task.status)).slice(-100).map(cleanTask);
  const activeJourneys = journeys.filter(item => item && item.status === 'ACTIVE').slice(0,20).map(item => ({
    journeyId:item.journeyId,capability:item.capability,status:item.status,
    question:item.currentQuestion?.text || null,updatedAt:Number.isSafeInteger(item.updatedAt)?item.updatedAt:null
  }));
  const attention = activeTasks.filter(task => ATTENTION.has(task.status))
    .sort((a,b)=>(a.updatedAt||0)-(b.updatedAt||0)).slice(0,20);
  const counts = {};
  for (const task of activeTasks) counts[task.status]=(counts[task.status]||0)+1;
  const nextSteps = attention.map(task => ({
    taskId:task.taskId,
    status:task.status,
    nextStep:task.status==='WAITING_FOR_USER_INPUT'?'USER_INPUT_REQUIRED':
      task.status==='AWAITING_APPROVAL'?'EXPLICIT_APPROVAL_REQUIRED':
      task.status==='UNCERTAIN'||task.status==='RECOVERY_REQUIRED'?'RECONCILIATION_REQUIRED':
      'REVIEW_REQUIRED'
  }));
  return {
    ok:true,generatedAt:now,
    summary:{activeTaskCount:activeTasks.length,activeJourneyCount:activeJourneys.length,
      attentionCount:attention.length,counts},
    activeTasks,
    activeJourneys,
    nextSteps,
    guarantees:{actorScoped:true,derivedFromPersistedState:true,providerSuccessInferred:false,approvalInferred:false}
  };
}
