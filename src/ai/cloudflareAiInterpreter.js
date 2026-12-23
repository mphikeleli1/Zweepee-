import { CoreError } from "../core/index.js";

export function createCloudflareAiInterpreter({binding,model}) {
  if(!binding?.run||!model)throw new CoreError("AI_INTERPRETER_CONFIGURATION_MISSING");
  return {
    async interpretStructured({system,input,responseSchema}) {
      const result=await binding.run(model,{
        messages:[{role:"system",content:system},
          {role:"user",content:JSON.stringify({input,responseSchema})}],
        response_format:{type:"json_object"}
      });
      const content=result?.response??result?.output_text??result?.result;
      if(typeof content!=="string")throw new CoreError("AI_INTERPRETER_INVALID_RESPONSE");
      try{return JSON.parse(content);}catch{throw new CoreError("AI_INTERPRETER_INVALID_JSON");}
    }
  };
}
