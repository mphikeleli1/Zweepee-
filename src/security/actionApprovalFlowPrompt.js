import { CoreError } from "../core/index.js";
export function createActionApprovalFlowPrompt({challengeStore,whatsapp,flowId}) {
  if(!challengeStore||!whatsapp?.sendActionApprovalFlow||!flowId)
    throw new CoreError("ACTION_APPROVAL_FLOW_PROMPT_CONFIGURATION_MISSING");
  return async function requestActionApproval({actorId,identityId,recipient,planId}) {
    if(!actorId||!identityId||!recipient||!planId)throw new CoreError("ACTION_APPROVAL_FLOW_INPUT_INVALID");
    const challenge=await challengeStore.issue({actorId,identityId,planId});
    await whatsapp.sendActionApprovalFlow({recipient,flowId,flowToken:challenge.token});
    return {sent:true,expiresAt:challenge.expiresAt};
  };
}
