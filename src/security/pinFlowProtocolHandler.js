import { CoreError } from "../core/index.js";
export function createPinFlowProtocolHandler({challengeStore,pinStore,identityStore,sendReply,requestPinFlow}) {
  if(!challengeStore||!pinStore||!identityStore)throw new CoreError("PIN_FLOW_HANDLER_DEPENDENCY_MISSING");
  return async function handlePinProtocol(event) {
    if(event?.kind!=="PROTOCOL"||!event.actorId||!event.identityId)throw new CoreError("PIN_FLOW_PROTOCOL_INVALID");
    const interaction=event.payload?.interaction;
    if(interaction?.type!=="nfm_reply"||interaction?.nfm_reply?.name!=="flow")return {handled:false};
    let response;
    try{response=JSON.parse(interaction.nfm_reply.response_json??"{}");}
    catch{throw new CoreError("PIN_FLOW_RESPONSE_INVALID");}
    const challenge=await challengeStore.consume({token:response.flow_token,actorId:event.actorId,identityId:event.identityId});
    try {
      if(challenge.mode==="ENROLL") {
        if(response.pin!==response.confirm_pin)throw new CoreError("PIN_CONFIRMATION_MISMATCH");
        await pinStore.enroll({actorId:event.actorId,pin:response.pin,authorization:{assert:async({actorId,action})=>{
          if(actorId!==event.actorId||action!=="PIN_ENROLL")throw new CoreError("PIN_ENROLLMENT_NOT_AUTHORIZED");
        }}});
      } else if(challenge.mode==="VERIFY") {
        await pinStore.verify({actorId:event.actorId,pin:response.pin,identityId:event.identityId,identityStore});
      } else throw new CoreError("PIN_FLOW_MODE_INVALID");
    } catch(error) {
      if(["PIN_INVALID","PIN_CONFIRMATION_MISMATCH","PIN_FORMAT_INVALID"].includes(error?.code)) {
        if(sendReply)await sendReply({actorId:event.actorId,identityId:event.identityId,recipient:event.payload?.from,
          text:"That PIN was not accepted. Please try again in the secure form."});
        if(requestPinFlow)await requestPinFlow({actorId:event.actorId,identityId:event.identityId,recipient:event.payload?.from});
        return {handled:true,authenticated:false};
      }
      if(error?.code==="PIN_TEMPORARILY_LOCKED") {
        if(sendReply)await sendReply({actorId:event.actorId,identityId:event.identityId,recipient:event.payload?.from,
          text:"PIN access is temporarily locked after repeated attempts. Please try again later."});
        return {handled:true,authenticated:false};
      }
      throw error;
    }
    if(sendReply)await sendReply({actorId:event.actorId,identityId:event.identityId,recipient:event.payload?.from,
      text:"Your mrAI session is now unlocked."});
    return {handled:true,authenticated:true};
  };
}
