import { CoreError } from "../core/index.js";
const MODEL="@cf/openai/whisper-large-v3-turbo";
function toBase64(bytes) {
  let binary="";
  const chunkSize=8192;
  for(let offset=0;offset<bytes.length;offset+=chunkSize)
    binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+chunkSize,bytes.length)));
  return btoa(binary);
}
export function createVoiceTranscriber({ai,model=MODEL}) {
  if(!ai||typeof ai.run!=="function")throw new CoreError("VOICE_TRANSCRIPTION_AI_UNAVAILABLE");
  return async function transcribe({bytes,mimeType}) {
    if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>16*1024*1024)
      throw new CoreError("VOICE_AUDIO_BYTES_INVALID");
    if(!/^audio\//.test(mimeType||""))throw new CoreError("VOICE_AUDIO_MIME_INVALID");
    const result=await ai.run(model,{audio:toBase64(bytes),task:"transcribe"});
    if(typeof result?.text!=="string"||!result.text.trim()||result.text.length>30000)
      throw new CoreError("VOICE_TRANSCRIPTION_EMPTY_OR_INVALID");
    return result.text.trim();
  };
}
