import { CoreError } from "../core/index.js";
export function createPinFlowPrompt({challengeStore,pinStore,whatsapp,flowId}) {
  if(!challengeStore||!pinStore||!whatsapp?.sendPinFlow||!flowId)
    throw new CoreError("PIN_FLOW_PROMPT_DEPENDENCY_MISSING");
  return async function requestPinFlow({actorId,identityId,recipient}) {
    if(!actorId||!identityId||!recipient)throw new CoreError("PIN_FLOW_RECIPIENT_REQUIRED");
    const mode=await pinStore.hasPin(actorId)?"VERIFY":"ENROLL";
    const challenge=await challengeStore.issue({actorId,identityId,mode});
    await whatsapp.sendPinFlow({recipient,flowId,flowToken:challenge.token,mode});
    return {sent:true,mode};
  };
}
