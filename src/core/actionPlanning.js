import { CoreError } from "./index.js";
import { prepareProviderAction } from "./d1CapabilityRegistry.js";
import { hashActionPayload } from "./canonicalHash.js";

export async function prepareInterpretedAction({proposal,previousTask,readyTask,identityId,registry,adapters,executionStore}) {
  if(!proposal||!previousTask||!readyTask||!identityId||!registry||!executionStore)
    throw new CoreError("ACTION_PLANNING_DEPENDENCY_MISSING");
  if(proposal.taskId!==previousTask.id||proposal.stateVersion!==previousTask.stateVersion||
    readyTask.id!==previousTask.id||readyTask.actorId!==previousTask.actorId||
    readyTask.stateVersion!==previousTask.stateVersion+1||readyTask.status!=="READY_FOR_VALIDATION")
    throw new CoreError("ACTION_PROPOSAL_TASK_BINDING_INVALID");
  if(proposal.missingInformation?.length)return {status:"NEEDS_INPUT"};
  if(!proposal.requestedCapability||!proposal.requestedAction)return {status:"NO_ACTION_REQUESTED"};
  const prepared=await prepareProviderAction({registry,adapters,capability:proposal.requestedCapability,
    action:proposal.requestedAction,request:{actorId:readyTask.actorId,taskId:readyTask.id,
      stateVersion:readyTask.stateVersion,entities:proposal.entities,intent:proposal.intent}});
  if(prepared.status==="READ_ONLY_RESULT")return {status:prepared.status,capability:proposal.requestedCapability,
    action:proposal.requestedAction,summary:prepared.summary,results:prepared.results,sourceEvidence:prepared.sourceEvidence};
  if(prepared.status!=="PREPARED")return {status:prepared.status,capability:proposal.requestedCapability,
    action:proposal.requestedAction};
  const payloadHash=await hashActionPayload(prepared.payload);
  const plan=await executionStore.savePlan({actorId:readyTask.actorId,identityId,taskId:readyTask.id,
    action:proposal.requestedAction,target:prepared.target,payload:prepared.payload,payloadHash,
    stateVersion:readyTask.stateVersion,providerKey:prepared.providerKey});
  return {status:"REVIEW_REQUIRED",plan:{...plan,payload:undefined},summary:prepared.summary,sourceEvidence:prepared.sourceEvidence};
}
