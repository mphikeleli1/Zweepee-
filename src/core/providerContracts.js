import { CoreError } from "./index.js";
export function assertProviderAdapter(adapter,{providerKey,capability,action}) {
  if(!adapter||adapter.providerKey!==providerKey||typeof adapter.prepare!=="function"||
    typeof adapter.execute!=="function"||typeof adapter.reconcile!=="function"||
    typeof adapter.verifyReceipt!=="function")throw new CoreError("PROVIDER_ADAPTER_CONTRACT_INVALID");
  if(typeof adapter.supports!=="function"||adapter.supports(capability,action)!==true)
    throw new CoreError("PROVIDER_ACTION_NOT_SUPPORTED");
  return true;
}

export function assertReadOnlyProviderAdapter(adapter,{providerKey,capability,action}) {
  if(!adapter||adapter.providerKey!==providerKey||typeof adapter.read!=="function"||
    typeof adapter.supports!=="function"||adapter.supports(capability,action)!==true)
    throw new CoreError("READ_ONLY_PROVIDER_ADAPTER_CONTRACT_INVALID");
  return true;
}
