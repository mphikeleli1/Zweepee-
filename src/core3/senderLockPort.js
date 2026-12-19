/**
 * Verifies the existing sender Durable Object lease and monotonic fence.
 * A stale or expired lock must stop Core 3 before persistence or execution.
 */
export function createCore3SenderLockPort(namespace) {
  if (!namespace || typeof namespace.idFromName !== "function" || typeof namespace.get !== "function") {
    throw new Error("CORE3_SENDER_LOCK_NAMESPACE_REQUIRED");
  }
  return Object.freeze({
    async assertOwned(event) {
      const token = event?.senderLock?.token;
      const fence = event?.senderLock?.fence;
      const actorId = event?.actorId;
      if (typeof actorId !== "string" || !actorId.trim() ||
          typeof token !== "string" || !/^[0-9a-f-]{36}$/i.test(token) ||
          !Number.isSafeInteger(fence) || fence < 1) {
        throw new Error("CORE3_SENDER_LOCK_IDENTITY_INVALID");
      }
      const lockName = "whatsapp:" + actorId.replace(/[^0-9]/g,"");
      if (lockName === "whatsapp:") throw new Error("CORE3_SENDER_LOCK_ACTOR_INVALID");
      const stub = namespace.get(namespace.idFromName(lockName));
      const response = await stub.fetch("https://user-passport-do/inbound-lock/verify",{
        method:"POST",
        headers:{"Content-Type":"application/json","Cache-Control":"no-store"},
        body:JSON.stringify({token})
      });
      if (!response.ok) throw new Error("CORE3_SENDER_LOCK_NOT_OWNED");
      let grant;
      try { grant = await response.json(); } catch (_) {
        throw new Error("CORE3_SENDER_LOCK_RESPONSE_INVALID");
      }
      if (grant?.status !== "VERIFIED" || grant?.fence !== fence || grant?.success !== true) {
        throw new Error("CORE3_SENDER_LOCK_FENCE_MISMATCH");
      }
      return true;
    }
  });
}
