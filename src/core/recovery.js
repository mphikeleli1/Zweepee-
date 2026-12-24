import { reconcileAttempt } from "./execution.js";
export async function runRecoverySweep({store,adapters,limit=20}) {
  const claimed=await store.claimRecovery({limit}),outcomes=[];
  for(const attempt of claimed) {
    const adapter=adapters?.[attempt.providerKey];
    if(!adapter) {
      await store.releaseRecovery({attemptId:attempt.attemptId,actorId:attempt.actorId,leaseToken:attempt.leaseToken});
      outcomes.push({attemptId:attempt.attemptId,status:"WAITING_FOR_PROVIDER"});continue;
    }
    try {outcomes.push(await reconcileAttempt({store,attempt,adapter}));}
    catch {
      try{await store.releaseRecovery({attemptId:attempt.attemptId,actorId:attempt.actorId,leaseToken:attempt.leaseToken});}catch{}
      outcomes.push({attemptId:attempt.attemptId,status:"RECONCILING"});
    }
  }
  return {claimed:claimed.length,outcomes};
}
