import { CoreError } from "../core/index.js";

export function createDocumentConsentFlow({tasks,whatsapp,pepper,flowId,sendReply,onConsent=null}) {
  if(!tasks||!whatsapp?.sendDocumentConsentFlow||!pepper||!flowId)
    throw new CoreError("DOCUMENT_CONSENT_FLOW_CONFIGURATION_MISSING");
  return {
    async request({actorId,identityId,recipient,taskId}) {
      const issued=await tasks.issueDocumentConsentChallenge({actorId,identityId,taskId,pepper});
      await whatsapp.sendDocumentConsentFlow({recipient,flowId,flowToken:issued.token});
      return {sent:true,task:issued.task};
    },
    async handle(event) {
      const interaction=event?.payload?.interaction;
      let response;
      try{response=JSON.parse(interaction?.nfm_reply?.response_json??"{}");}
      catch{throw new CoreError("DOCUMENT_CONSENT_RESPONSE_INVALID");}
      const decision=response.consent;
      if(!["CONSENT","DECLINE"].includes(decision))
        throw new CoreError("DOCUMENT_CONSENT_DECISION_INVALID");
      const result=await tasks.consumeDocumentConsentChallenge({token:response.flow_token,
        actorId:event.actorId,identityId:event.identityId,pepper,decision});
      let followup=null;
      if(decision==="CONSENT"&&onConsent)followup=await onConsent({event,task:result.task});
      if(sendReply&&!followup?.messageAlreadySent)await sendReply({recipient:event.payload?.from,text:followup?.text??result.task.pendingQuestion});
      return {status:decision==="CONSENT"?"DOCUMENT_EXTRACTION_CONSENT_GRANTED":"DOCUMENT_EXTRACTION_CONSENT_DECLINED",
        task:result.task};
    }
  };
}
