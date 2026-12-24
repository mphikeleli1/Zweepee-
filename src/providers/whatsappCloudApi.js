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
  async downloadMedia(mediaId,{maxBytes=16*1024*1024,allowedMimeTypes=["audio/ogg","audio/mpeg","audio/mp4","audio/aac","audio/amr","audio/3gpp","audio/webm"]}={}) {
    if(typeof mediaId!=="string"||!mediaId.trim())throw new CoreError("WHATSAPP_MEDIA_ID_REQUIRED");
    const metadataResponse=await this.fetchImpl(`https://graph.facebook.com/${this.graphVersion}/${encodeURIComponent(mediaId)}?phone_number_id=${encodeURIComponent(this.phoneNumberId)}`,{
      headers:{authorization:`Bearer ${this.accessToken}`}
    });
    if(!metadataResponse.ok)throw new CoreError("WHATSAPP_MEDIA_METADATA_FAILED");
    const metadata=await metadataResponse.json();
    if(metadata.id!==mediaId||!metadata.url||!Number.isSafeInteger(metadata.file_size)||
      metadata.file_size<1||metadata.file_size>maxBytes)throw new CoreError("WHATSAPP_MEDIA_METADATA_INVALID");
    const mimeType=String(metadata.mime_type||"").toLowerCase().split(";")[0].trim();
    if(!Array.isArray(allowedMimeTypes)||!allowedMimeTypes.includes(mimeType))
      throw new CoreError("WHATSAPP_MEDIA_TYPE_UNSUPPORTED");
    const allowedHost=host=>host==="lookaside.fbsbx.com"||host.endsWith(".fbcdn.net");
    let downloadUrl;
    try{downloadUrl=new URL(metadata.url);}catch{throw new CoreError("WHATSAPP_MEDIA_URL_INVALID");}
    if(downloadUrl.protocol!=="https:"||!allowedHost(downloadUrl.hostname))
      throw new CoreError("WHATSAPP_MEDIA_URL_HOST_REJECTED");
    let response=await this.fetchImpl(downloadUrl.toString(),{
      headers:{authorization:`Bearer ${this.accessToken}`},redirect:"manual"
    });
    if(response.status>=300&&response.status<400) {
      const location=response.headers.get("location");
      if(!location)throw new CoreError("WHATSAPP_MEDIA_REDIRECT_INVALID");
      let redirected;
      try{redirected=new URL(location,downloadUrl);}catch{throw new CoreError("WHATSAPP_MEDIA_REDIRECT_INVALID");}
      if(redirected.protocol!=="https:"||!allowedHost(redirected.hostname))
        throw new CoreError("WHATSAPP_MEDIA_REDIRECT_HOST_REJECTED");
      response=await this.fetchImpl(redirected.toString(),{
        headers:{authorization:`Bearer ${this.accessToken}`},redirect:"manual"
      });
    }
    if(!response.ok)throw new CoreError("WHATSAPP_MEDIA_DOWNLOAD_FAILED");
    const declared=Number(response.headers.get("content-length")||metadata.file_size);
    if(!Number.isSafeInteger(declared)||declared<1||declared>maxBytes)
      throw new CoreError("WHATSAPP_MEDIA_SIZE_REJECTED");
    const reader=response.body?.getReader?.();
    let bytes;
    if(reader) {
      const chunks=[];let total=0;
      while(true) {
        const part=await reader.read();if(part.done)break;
        total+=part.value.byteLength;
        if(total>maxBytes){await reader.cancel();throw new CoreError("WHATSAPP_MEDIA_SIZE_REJECTED");}
        chunks.push(part.value);
      }
      bytes=new Uint8Array(total);let offset=0;
      for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
    } else {
      const buffer=await response.arrayBuffer();
      if(buffer.byteLength>maxBytes)throw new CoreError("WHATSAPP_MEDIA_SIZE_REJECTED");
      bytes=new Uint8Array(buffer);
    }
    if(bytes.byteLength!==metadata.file_size)throw new CoreError("WHATSAPP_MEDIA_SIZE_MISMATCH");
    const actualHash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)))
      .map(value=>value.toString(16).padStart(2,"0")).join("");
    if(actualHash.toLowerCase()!==String(metadata.sha256||"").toLowerCase())
      throw new CoreError("WHATSAPP_MEDIA_HASH_MISMATCH");
    return {bytes,mimeType,sha256:actualHash};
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
  async sendApplicantProfileReviewFlow({recipient,flowId,flowToken}) {
    const payload={messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"interactive",
      interactive:{type:"flow",body:{text:"Review your extracted applicant profile. Confirm it if accurate or decline it if it is not. This does not submit an application."},
        action:{name:"flow",parameters:{flow_message_version:"3",flow_id:flowId,
          flow_cta:"Review applicant profile",flow_token:flowToken,flow_action:"navigate"}}}};
    const response=await this.fetchImpl(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/messages`,{
      method:"POST",headers:{authorization:`Bearer ${this.accessToken}`,"content-type":"application/json"},
      body:JSON.stringify(payload)
    });
    if(!response.ok)throw new CoreError("WHATSAPP_PROFILE_REVIEW_FLOW_DELIVERY_FAILED");
    const result=await response.json();
    if(!result?.messages?.[0]?.id)throw new CoreError("WHATSAPP_PROFILE_REVIEW_FLOW_RECEIPT_MISSING");
    return {messageId:result.messages[0].id};
  }
  async sendDocumentConsentFlow({recipient,flowId,flowToken}) {
    const payload={messaging_product:"whatsapp",recipient_type:"individual",to:recipient,type:"interactive",
      interactive:{type:"flow",body:{text:"Choose whether mrAI may extract relevant details from your uploaded document for this task. This does not submit anything."},
        action:{name:"flow",parameters:{flow_message_version:"3",flow_id:flowId,
          flow_cta:"Review document permission",flow_token:flowToken,flow_action:"navigate"}}}};
    const response=await this.fetchImpl(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/messages`,{
      method:"POST",headers:{authorization:`Bearer ${this.accessToken}`,"content-type":"application/json"},
      body:JSON.stringify(payload)
    });
    if(!response.ok)throw new CoreError("WHATSAPP_DOCUMENT_CONSENT_FLOW_DELIVERY_FAILED");
    const result=await response.json();
    if(!result?.messages?.[0]?.id)throw new CoreError("WHATSAPP_DOCUMENT_CONSENT_FLOW_RECEIPT_MISSING");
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
