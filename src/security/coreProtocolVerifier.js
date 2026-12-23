import { CoreError } from "../core/index.js";
export function createCoreProtocolVerifier({pinFlowHandler,otherVerifiedHandler=null}) {
  if(!pinFlowHandler)throw new CoreError("PIN_FLOW_HANDLER_REQUIRED");
  return async function verifyProtocolEvent(event) {
    if(event?.kind!=="PROTOCOL"||!event.actorId||!event.sourceEventId)
      throw new CoreError("PROTOCOL_EVENT_INVALID");
    const interaction=event.payload?.interaction;
    if(interaction?.type==="nfm_reply"&&interaction?.nfm_reply?.name==="flow")
      return pinFlowHandler(event);
    if(otherVerifiedHandler)return otherVerifiedHandler(event);
    throw new CoreError("PROTOCOL_EVENT_UNSUPPORTED");
  };
}
