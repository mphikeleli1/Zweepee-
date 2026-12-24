import { CoreError, routeInbound } from "../core/index.js";
const encoder=new TextEncoder();
const hex=(bytes)=>Array.from(new Uint8Array(bytes)).map((b)=>b.toString(16).padStart(2,"0")).join("");
async function verifySignature(rawBody,signature,appSecret) {
  if(!signature?.startsWith("sha256=")||!appSecret)return false;
  const key=await crypto.subtle.importKey("raw",encoder.encode(appSecret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const expected="sha256="+hex(await crypto.subtle.sign("HMAC",key,encoder.encode(rawBody)));
  if(expected.length!==signature.length)return false;
  let mismatch=0;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^signature.charCodeAt(i);
  return mismatch===0;
}
function normalize(message,phoneNumberId) {
  const base={provider:"whatsapp",sourceEventId:message.id,from:message.from,phoneNumberId,providerTimestamp:message.timestamp};
  if(message.type==="text")return {...base,kind:"FREEFORM_TEXT",text:message.text?.body??""};
  if(message.type==="audio")return {...base,kind:"VOICE_NOTE",media:{id:message.audio?.id,mimeType:message.audio?.mime_type}};
  if(message.type==="image")return {...base,kind:"IMAGE",media:{id:message.image?.id},caption:message.image?.caption??""};
  if(message.type==="document")return {...base,kind:"DOCUMENT",media:{id:message.document?.id},fileName:message.document?.filename,caption:message.document?.caption??""};
  if(message.type==="location")return {...base,kind:"LOCATION",location:message.location};
  if(message.type==="interactive"||message.type==="button")return {...base,kind:"PROTOCOL",interaction:message.interactive??message.button};
  return {...base,kind:"UNSUPPORTED"};
}
export async function handleWhatsAppWebhook(request,env,ports) {
  const url=new URL(request.url);
  if(request.method==="GET") {
    const mode=url.searchParams.get("hub.mode"),token=url.searchParams.get("hub.verify_token"),challenge=url.searchParams.get("hub.challenge");
    if(mode==="subscribe"&&token&&token===env.WHATSAPP_VERIFY_TOKEN&&challenge)
      return new Response(challenge,{status:200,headers:{"content-type":"text/plain"}});
    return new Response("Forbidden",{status:403});
  }
  if(request.method!=="POST")return new Response("Method not allowed",{status:405});
  const raw=await request.text();
  if(!await verifySignature(raw,request.headers.get("x-hub-signature-256"),env.WHATSAPP_APP_SECRET))
    return new Response("Unauthorized",{status:401});
  let payload;try{payload=JSON.parse(raw);}catch{return new Response("Bad request",{status:400});}
  if(payload.object!=="whatsapp_business_account"||!Array.isArray(payload.entry))return new Response("Accepted",{status:200});
  if(!ports?.resolveActor||!ports?.inboundStore||!ports?.corePorts)throw new CoreError("WHATSAPP_INGRESS_DEPENDENCY_UNAVAILABLE");
  for(const entry of payload.entry)for(const change of entry.changes??[]) {
    const value=change.value??{},phoneNumberId=value.metadata?.phone_number_id;
    for(const message of value.messages??[]) {
      const n=normalize(message,phoneNumberId);
      if(n.kind==="UNSUPPORTED") continue;
      if(!env.WHATSAPP_PHONE_NUMBER_ID||n.phoneNumberId!==env.WHATSAPP_PHONE_NUMBER_ID)continue;
      const actor=await ports.resolveActor({provider:"whatsapp",senderId:message.from,providerAccountId:phoneNumberId});
      if(!actor?.actorId)continue;
      if(!actor.authenticated && n.kind!=="PROTOCOL") {
        if(!ports.requestPinFlow) throw new CoreError("PIN_FLOW_UNAVAILABLE");
        await ports.requestPinFlow({actorId:actor.actorId,identityId:actor.identityId,recipient:message.from});
        continue;
      }
      const claim=await ports.inboundStore.claimInbound({actorId:actor.actorId,source:"whatsapp",sourceEventId:message.id,taskId:null});
      if(!claim?.claimed)continue;
      let event;
      if(n.kind==="FREEFORM_TEXT")event={kind:"FREEFORM_TEXT",text:n.text,actorId:actor.actorId,identityId:actor.identityId,from:message.from,sourceEventId:message.id};
      else if(n.kind==="VOICE_NOTE")event={kind:"VOICE_NOTE",media:n.media,actorId:actor.actorId,identityId:actor.identityId,from:message.from,sourceEventId:message.id};
      else if(["IMAGE","DOCUMENT","LOCATION"].includes(n.kind))event={...n,actorId:actor.actorId,identityId:actor.identityId,from:message.from};
      else if(n.kind==="PROTOCOL")event={kind:"PROTOCOL",actorId:actor.actorId,sourceEventId:message.id,identityId:actor.identityId,payload:n};
      else continue;
      try {
        await routeInbound(event,ports.corePorts);
        await ports.inboundStore.completeInbound({actorId:actor.actorId,source:"whatsapp",
          sourceEventId:message.id,leaseToken:claim.leaseToken});
      } catch(error) {
        await ports.inboundStore.failInbound({actorId:actor.actorId,source:"whatsapp",
          sourceEventId:message.id,leaseToken:claim.leaseToken,errorCode:error?.code??"INBOUND_PROCESSING_FAILED"});
        throw error;
      }
    }
  }
  return new Response("OK",{status:200});
}
