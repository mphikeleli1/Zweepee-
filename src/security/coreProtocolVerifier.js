import { CoreError } from "../core/index.js";
export function createCoreProtocolVerifier({pinFlowHandler,actionApprovalHandler=null,documentConsentHandler=null,profileReviewHandler=null,otherVerifiedHandler=null}) {
  if(!pinFlowHandler)throw new CoreError("PIN_FLOW_HANDLER_REQUIRED");
  return async function verifyProtocolEvent(event) {
    if(event?.kind!=="PROTOCOL"||!event.actorId||!event.sourceEventId)
      throw new CoreError("PROTOCOL_EVENT_INVALID");
    const interaction=event.payload?.interaction;
    if(interaction?.type==="nfm_reply"&&interaction?.nfm_reply?.name==="flow") {
      let response;
      try{response=JSON.parse(interaction.nfm_reply.response_json??"{}");}
      catch{throw new CoreError("PROTOCOL_FLOW_RESPONSE_INVALID");}
      if(typeof response.flow_token==="string"&&response.flow_token.startsWith("doc_")) {
        if(!documentConsentHandler)throw new CoreError("DOCUMENT_CONSENT_HANDLER_UNAVAILABLE");
        return documentConsentHandler(event);
      }
      if(typeof response.flow_token==="string"&&response.flow_token.startsWith("prf_")) {
        if(!profileReviewHandler)throw new CoreError("APPLICANT_PROFILE_REVIEW_HANDLER_UNAVAILABLE");
        return profileReviewHandler(event);
      }
      if(typeof response.flow_token==="string"&&response.flow_token.startsWith("act_")) {
        if(!actionApprovalHandler)throw new CoreError("ACTION_APPROVAL_HANDLER_UNAVAILABLE");
        return actionApprovalHandler(event);
      }
      return pinFlowHandler(event);
    }
    if(otherVerifiedHandler)return otherVerifiedHandler(event);
    throw new CoreError("PROTOCOL_EVENT_UNSUPPORTED");
  };
}
