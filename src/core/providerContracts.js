import { CoreError } from "./index.js";

const EXECUTABLE=new Set(["VERIFIED"]);
const STATES=new Set(["CONFIGURED","VERIFIED","PREPARATION_ONLY","NOT_CONFIGURED","UNAVAILABLE","RETIRED"]);

export class D1CapabilityRegistry {
  constructor(db,{clock=()=>Date.now()}={}) {
    if(!db?.prepare)throw new CoreError("CAPABILITY_REGISTRY_DATABASE_UNAVAILABLE");
    this.db=db;this.clock=clock;
  }
  async list({capability,action}) {
    if(!capability||!action)throw new CoreError("CAPABILITY_LOOKUP_INCOMPLETE");
    const rows=await this.db.prepare(`SELECT capability_key,action_key,provider_key,readiness,
      integration_type,authority_source,requires_human,verified_at,verification_expires_at,
      configuration_version,metadata_json
      FROM mrai_provider_capabilities WHERE capability_key=? AND action_key=?
      AND readiness<>'RETIRED' ORDER BY CASE readiness WHEN 'VERIFIED' THEN 0
      WHEN 'CONFIGURED' THEN 1 WHEN 'PREPARATION_ONLY' THEN 2 WHEN 'NOT_CONFIGURED' THEN 3 ELSE 4 END`)
      .bind(capability,action).all();
    return (rows.results??[]).map(row=>({...row,metadata:row.metadata_json?JSON.parse(row.metadata_json):{},
      executable:EXECUTABLE.has(row.readiness)&&row.verification_expires_at>this.clock()}));
  }
  async resolve({capability,action,adapters}) {
    const candidates=await this.list({capability,action});
    const ready=candidates.find(candidate=>candidate.executable&&adapters?.[candidate.provider_key]);
    if(ready)return {status:"READY",providerKey:ready.provider_key,capability:ready};
    if(candidates.some(c=>c.readiness==="PREPARATION_ONLY"||c.readiness==="CONFIGURED"))
      return {status:"PREPARATION_ONLY",candidates};
    if(candidates.some(c=>c.readiness==="UNAVAILABLE"))return {status:"UNAVAILABLE",candidates};
    return {status:"NOT_CONFIGURED",candidates};
  }
}

export function assertProviderAdapter(adapter,{providerKey,capability,action}) {
  if(!adapter||adapter.providerKey!==providerKey||typeof adapter.prepare!=="function"||
    typeof adapter.execute!=="function"||typeof adapter.reconcile!=="function"||
    typeof adapter.verifyReceipt!=="function")throw new CoreError("PROVIDER_ADAPTER_CONTRACT_INVALID");
  if(typeof adapter.supports!=="function"||adapter.supports(capability,action)!==true)
    throw new CoreError("PROVIDER_ACTION_NOT_SUPPORTED");
  return true;
}

export async function prepareProviderAction({registry,adapters,capability,action,request}) {
  const resolution=await registry.resolve({capability,action,adapters});
  if(resolution.status!=="READY")return resolution;
  const adapter=adapters[resolution.providerKey];
  assertProviderAdapter(adapter,{providerKey:resolution.providerKey,capability,action});
  const proposal=await adapter.prepare({capability,action,request});
  if(!proposal||proposal.capability!==capability||proposal.action!==action||
    !proposal.target||!proposal.payload)throw new CoreError("PROVIDER_PREPARATION_INVALID");
  return {status:"PREPARED",providerKey:resolution.providerKey,target:proposal.target,payload:proposal.payload,
    sourceEvidence:proposal.sourceEvidence??null};
}
