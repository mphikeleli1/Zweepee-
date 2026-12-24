const encoder=new TextEncoder();
function fromBase64(value) {
  const binary=atob(value);return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
export function createHkdfActorKeyProvider({keyRing,currentVersion}) {
  if(!keyRing||!Number.isInteger(currentVersion))throw new Error("VAULT_KEYRING_CONFIGURATION_REQUIRED");
  return {
    async currentVersionForActor(){return currentVersion;},
    async currentVersion(){return currentVersion;},
    async getKey(actorId,version) {
      const secret=keyRing[String(version)];
      if(!secret)throw new Error("VAULT_KEY_VERSION_UNAVAILABLE");
      const raw=typeof secret==="string"?fromBase64(secret):secret;
      if(!(raw instanceof Uint8Array)||raw.byteLength<32)throw new Error("VAULT_KEY_MATERIAL_INVALID");
      const material=await crypto.subtle.importKey("raw",raw,"HKDF",false,["deriveKey"]);
      return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:encoder.encode("mrAI-vault-key-salt-v1"),
        info:encoder.encode("actor:"+actorId+":version:"+version)},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    }
  };
}
