import { CoreError } from "../core/index.js";
export class WhatsAppCloudApi {
  constructor({accessToken,phoneNumberId,graphVersion,fetchImpl=fetch}) {
    if(!accessToken||!phoneNumberId||!graphVersion)throw new CoreError("WHATSAPP_API_CONFIGURATION_MISSING");
    this.accessToken=accessToken;this.phoneNumberId=phoneNumberId;this.graphVersion=graphVersion;this.fetchImpl=fetchImpl;
  }
  async sendPinFlow({recipient,flowId,flowToken,mode}) {
    const body=mode==="ENROLL"?"Set a private PIN to protect your mrAI account.":"Enter your PIN to continue securely.";
    const payload={messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"interactive",
      interactive:{type:"flow",body:{text:body},action:{name:"flow",parameters:{
        flow_message_version:"3",flow_id:flowId,flow_cta:mode==="ENROLL"?"Set PIN":"Verify PIN",
        flow_token:flowToken,flow_action:"navigate"
      }}}};
    const response=await this.fetchImpl(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/messages`,{
      method:"POST",headers:{authorization:`Bearer ${this.accessToken}`,"content-type":"application/json"},
      body:JSON.stringify(payload)
    });
    if(!response.ok)throw new CoreError("WHATSAPP_FLOW_DELIVERY_FAILED");
    const result=await response.json();
    if(!result?.messages?.[0]?.id)throw new CoreError("WHATSAPP_FLOW_RECEIPT_MISSING");
    return {messageId:result.messages[0].id};
  }
  async sendActionApprovalFlow({recipient,flowId,flowToken}) {
    const payload={messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"interactive",
      interactive:{type:"flow",body:{text:"Review the request summary above, then choose approve or decline."},
        action:{name:"flow",parameters:{flow_message_version:"3",flow_id:flowId,
          flow_cta:"Review request",flow_token:flowToken,flow_action:"navigate"}}}};
    const response=await this.fetchImpl(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/messages`,{
      method:"POST",headers:{authorization:`Bearer ${this.accessToken}`,"content-type":"application/json"},
      body:JSON.stringify(payload)
    });
    if(!response.ok)throw new CoreError("WHATSAPP_APPROVAL_FLOW_DELIVERY_FAILED");
    const result=await response.json();
    if(!result?.messages?.[0]?.id)throw new CoreError("WHATSAPP_APPROVAL_FLOW_RECEIPT_MISSING");
    return {messageId:result.messages[0].id};
  }
  async sendText({recipient,text}) {
    const response=await this.fetchImpl(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/messages`,{
      method:"POST",headers:{authorization:`Bearer ${this.accessToken}`,"content-type":"application/json"},
      body:JSON.stringify({messaging_product:"whatsapp",to:recipient,type:"text",text:{body:text}})
    });
    if(!response.ok)throw new CoreError("WHATSAPP_MESSAGE_DELIVERY_FAILED");
    const result=await response.json();
    if(!result?.messages?.[0]?.id)throw new CoreError("WHATSAPP_MESSAGE_RECEIPT_MISSING");
    return {messageId:result.messages[0].id};
  }
}
