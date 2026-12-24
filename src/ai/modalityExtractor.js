import { CoreError } from "../core/index.js";
const TEXT_MIME_TYPES=new Set(["text/plain","text/csv","text/html","application/xml","text/xml","application/json"]);
export function createModalityExtractor({ai,maxOutputChars=30000}={}) {
  return async function extract({bytes,mimeType,name="attachment"}) {
    if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>10*1024*1024)
      throw new CoreError("MODALITY_BYTES_INVALID");
    const type=String(mimeType||"").toLowerCase().split(";")[0].trim();
    if(!type)throw new CoreError("MODALITY_MIME_REQUIRED");
    let content;
    if(TEXT_MIME_TYPES.has(type)) {
      content=new TextDecoder("utf-8",{fatal:false}).decode(bytes);
    } else {
      if(typeof ai?.toMarkdown!=="function")throw new CoreError("MODALITY_EXTRACTION_UNAVAILABLE");
      const safeName=String(name).split(/[\\/]/).pop().slice(0,120)||"attachment";
      const result=await ai.toMarkdown({name:safeName,blob:new Blob([bytes],{type})});
      if(result?.format==="error"||typeof result?.data!=="string")
        throw new CoreError("MODALITY_EXTRACTION_FAILED");
      content=result.data;
    }
    if(typeof content!=="string"||!content.trim())throw new CoreError("MODALITY_EXTRACTION_EMPTY");
    if(content.length>maxOutputChars)throw new CoreError("MODALITY_EXTRACTION_TOO_LARGE");
    return {text:content.trim(),mimeType:type,name:String(name).slice(0,120)};
  };
}
