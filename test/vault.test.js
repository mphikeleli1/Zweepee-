import test from "node:test";
import assert from "node:assert/strict";
import { VaultService } from "../src/vault/vaultService.js";

test("Vault encrypts bytes, scopes reads by actor and returns plaintext only to owner",async()=>{
  const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const rows=new Map(),objects=new Map();
  const metadataStore={async insert(r){rows.set(r.objectId,r);},async getOwned({actorId,objectId}){const r=rows.get(objectId);return r?.actorId===actorId?r:null;},
    async tombstone({actorId,objectId,deletedAt}){const r=rows.get(objectId);if(r?.actorId===actorId)r.deletedAt=deletedAt;}};
  const objectStore={async put(k,v){objects.set(k,v);},async get(k){const v=objects.get(k);return v?{async arrayBuffer(){return v;}}:null;},
    async delete(k){objects.delete(k);}};
  const vault=new VaultService({metadataStore,objectStore,keyProvider:{async currentVersion(){return 1;},async getKey(){return key;}}});
  const saved=await vault.store({actorId:"actor-a",contentType:"text/plain",filename:"note.txt",data:new TextEncoder().encode("private")});
  const read=await vault.read({actorId:"actor-a",objectId:saved.objectId});
  assert.equal(new TextDecoder().decode(read.data),"private");
  await assert.rejects(()=>vault.read({actorId:"actor-b",objectId:saved.objectId}),{code:"VAULT_OBJECT_NOT_FOUND"});
});
