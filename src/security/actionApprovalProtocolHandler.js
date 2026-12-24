import { CoreError } from "../core/index.js";
import { executeApprovedAction } from "../core/execution.js";
import { assertProviderAdapter } from "../core/providerContracts.js";
export function createActionApprovalProtocolHandler({challengeStore,executionStore,adapters,sendReply}) {
  if(!challengeStore||!executionStore||!adapters)throw new CoreError("ACTION_APPROVAL_HANDLER_DEPENDENCY_MISSING");
  return async function handleActionApproval(event) {
    if(event?.kind!=="PROTOCOL"||!event.actorId||!event.identityId)throw new CoreError("ACTION_APPROVAL_PROTOCOL_INVALID");
    const interaction=event.payload?.interaction;
    if(interaction?.type!=="nfm_reply"||interaction?.nfm_reply?.name!=="flow")
      throw new CoreError("ACTION_APPROVAL_FLOW_RESPONSE_REQUIRED");
    let response;
    try{response=JSON.parse(interaction.nfm_reply.response_json??"{}");}
    catch{throw new CoreError("ACTION_APPROVAL_FLOW_RESPONSE_INVALID");}
    if(typeof response.flow_token!=="string"||!response.flow_token.startsWith("act_"))
      throw new CoreError("ACTION_APPROVAL_FLOW_TOKEN_INVALID");
    if(!["APPROVE","DECLINE"].includes(response.decision))throw new CoreError("ACTION_APPROVAL_DECISION_INVALID");
    if(response.decision==="APPROVE") {
      const preview=await challengeStore.inspect({token:response.flow_token,actorId:event.actorId,identityId:event.identityId});
      if(!preview.replayed) {
        const planPreview=await executionStore.getPlan(preview.planId,event.actorId);
        if(!planPreview||!adapters[planPreview.providerKey])throw new CoreError("APPROVED_PROVIDER_ADAPTER_UNAVAILABLE");
        assertProviderAdapter(adapters[planPreview.providerKey],{providerKey:planPreview.providerKey,capability:planPreview.capability,action:planPreview.action});
      }
    }
    const result=await challengeStore.consume({token:response.flow_token,actorId:event.actorId,
      identityId:event.identityId,decision:response.decision});
    if(result.replayed&&result.status==="APPROVED") {
      const prior=await executionStore.getApprovalState({approvalId:result.approvalId,actorId:event.actorId});
      if(!prior||prior.status!=="PENDING") {
        if(sendReply)await sendReply({recipient:event.payload?.from,
          text:"This approval was already processed. I will not submit it again; the existing execution record remains authoritative."});
        return {status:"APPROVAL_ALREADY_RECEIVED",planId:result.planId,
          attemptStatus:prior?.attemptStatus??null};
      }
    } else if(result.replayed) {
      if(sendReply)await sendReply({recipient:event.payload?.from,
        text:"This approval response was already received. I will not submit the action a second time."});
      return {status:"APPROVAL_ALREADY_RECEIVED",planId:result.planId};
    }
    if(result.status==="DECLINED") {
      if(sendReply)await sendReply({recipient:event.payload?.from,text:"Request declined. Nothing was submitted."});
      return result;
    }
    const plan=await executionStore.getPlan(result.planId,event.actorId);
    if(!plan)throw new CoreError("APPROVED_ACTION_PLAN_NOT_FOUND");
    const adapter=adapters[plan.providerKey];
    if(!adapter)throw new CoreError("APPROVED_PROVIDER_ADAPTER_UNAVAILABLE");
    assertProviderAdapter(adapter,{providerKey:plan.providerKey,capability:plan.capability,action:plan.action});
    const outcome=await executeApprovedAction({store:executionStore,plan,approvalId:result.approvalId,
      idempotencyKey:crypto.randomUUID(),adapter});
    const message=outcome.status==="COMPLETED"?"The provider confirmed completion. Your verified receipt has been recorded.":
      outcome.status==="RECONCILING"?"The provider's response is being verified. I will not mark this complete until confirmation is received.":
      "The provider could not complete the request. No success has been recorded.";
    if(sendReply)await sendReply({recipient:event.payload?.from,text:message});
    return outcome;
  };
}
