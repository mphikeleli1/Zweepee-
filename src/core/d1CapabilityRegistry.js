import { CoreError } from "./index.js";
import { assertProviderAdapter, assertReadOnlyProviderAdapter } from "./providerContracts.js";
const EXECUTABLE=new Set(["VERIFIED"]);
export class D1CapabilityRegistry {
  constructor(db,{clock=()=>Date.now()}={}) {
    if(!db?.prepare)throw new CoreError("CAPABILITY_REGISTRY_DATABASE_UNAVAILABLE");
    this.db=db;this.clock=clock;
  }
  async list({capability,action}) {
    if(!capability||!action)throw new CoreError("CAPABILITY_LOOKUP_INCOMPLETE");
    const rows=await this.db.prepare(`SELECT capability_key,action_key,provider_key,readiness,
      integration_type,authority_source,requires_human,execution_mode,verified_at,verification_expires_at,
      configuration_version,metadata_json,operation_class FROM mrai_provider_capabilities
      WHERE capability_key=? AND action_key=? AND readiness<>'RETIRED'
      ORDER BY CASE integration_type WHEN 'DIRECT_API' THEN 0 WHEN 'OFFICIAL_PORTAL' THEN 1
      WHEN 'THIRD_PARTY' THEN 2 ELSE 3 END,
      CASE readiness WHEN 'VERIFIED' THEN 0 WHEN 'CONFIGURED' THEN 1
      WHEN 'PREPARATION_ONLY' THEN 2 WHEN 'NOT_CONFIGURED' THEN 3 ELSE 4 END`)
      .bind(capability,action).all();
    return (rows.results??[]).map(row=>({...row,metadata:row.metadata_json?JSON.parse(row.metadata_json):{},
      executable:EXECUTABLE.has(row.readiness)&&row.verification_expires_at>this.clock()}));
  }
  async resolve({capability,action,adapters}) {
    const candidates=await this.list({capability,action});
    const direct=candidates.filter(c=>["DIRECT_API","OFFICIAL_PORTAL"].includes(c.integration_type));
    const viableDirect=direct.filter(c=>["VERIFIED","CONFIGURED","PREPARATION_ONLY"].includes(c.readiness));
    if(viableDirect.length) {
      const ready=viableDirect.find(c=>c.executable&&adapters?.[c.provider_key]);
      if(ready)return {status:"READY",providerKey:ready.provider_key,capability:ready,executionMode:ready.execution_mode};
      return {status:"PREPARATION_ONLY",candidates:viableDirect};
    }
    const thirdParty=candidates.filter(c=>c.integration_type==="THIRD_PARTY");
    const ready=thirdParty.find(c=>c.executable&&adapters?.[c.provider_key]);
    if(ready)return {status:"READY",providerKey:ready.provider_key,capability:ready,executionMode:ready.execution_mode};
    if(thirdParty.some(c=>["CONFIGURED","PREPARATION_ONLY"].includes(c.readiness)))
      return {status:"PREPARATION_ONLY",candidates:thirdParty};
    if(candidates.some(c=>c.readiness==="UNAVAILABLE"))return {status:"UNAVAILABLE",candidates};
    return {status:"NOT_CONFIGURED",candidates};
  }
}
export async function prepareProviderAction({registry,adapters,capability,action,request}) {
  const resolution=await registry.resolve({capability,action,adapters});
  if(resolution.status!=="READY")return resolution;
  const adapter=adapters[resolution.providerKey];
  if(resolution.executionMode==="READ_ONLY") {
    assertReadOnlyProviderAdapter(adapter,{providerKey:resolution.providerKey,capability,action});
    const result=await adapter.read({capability,action,request,configuration:resolution.capability.metadata??{}});
    if(!result||typeof result.summary!=="string"||!result.summary.trim()||result.summary.length>5000||
      !Array.isArray(result.results)||result.results.length>20)
      throw new CoreError("READ_ONLY_PROVIDER_RESULT_INVALID");
    return {status:"READ_ONLY_RESULT",providerKey:resolution.providerKey,summary:result.summary.trim(),
      results:result.results,sourceEvidence:result.sourceEvidence??null};
  }
  if(!resolution.capability || (resolution.capability.operation_class!=="GENERAL" &&
    resolution.capability.operation_class!=="APPLICATION_SUBMISSION"))
    return {status:"PREPARATION_ONLY",reason:"ACTION_OPERATION_CLASS_UNCONFIGURED"};
  assertProviderAdapter(adapter,{providerKey:resolution.providerKey,capability,action});
  const proposal=await adapter.prepare({capability,action,request});
  if(!proposal||proposal.capability!==capability||proposal.action!==action||
    !proposal.target||!proposal.payload||typeof proposal.summary!=="string"||!proposal.summary.trim()||proposal.summary.length>1000)
    throw new CoreError("PROVIDER_PREPARATION_INVALID");
  return {status:"PREPARED",providerKey:resolution.providerKey,target:proposal.target,payload:proposal.payload,
    summary:proposal.summary.trim(),sourceEvidence:proposal.sourceEvidence??null};
}
