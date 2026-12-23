import { CoreError } from "../core/index.js";

const encoder=new TextEncoder();
const decoder=new TextDecoder();
const aadFor=(actorId,objectId,keyVersion)=>encoder.encode(`mrai-vault:v1:${actorId}:${objectId}:${keyVersion}`);
const hex=(bytes)=>Array.from(new Uint8Array(bytes)).map(b=>b.toString(16).padStart(2,"0")).join("");

function bytes(value) {
  if(value instanceof Uint8Array)return value;
  if(value instanceof ArrayBuffer)return new Uint8Array(value);
  throw new CoreError("VAULT_BYTES_REQUIRED");
}

export class VaultService {
  constructor({metadataStore,objectStore,keyProvider,id=()=>crypto.randomUUID(),clock=()=>Date.now(),maxBytes=25*1024*1024}) {
    if(!metadataStore||!objectStore||!keyProvider?.getKey)throw new CoreError("VAULT_DEPENDENCY_UNAVAILABLE");
    this.metadataStore=metadataStore;this.objectStore=objectStore;this.keyProvider=keyProvider;
    this.id=id;this.clock=clock;this.maxBytes=maxBytes;
  }

  async store({actorId,taskId=null,contentType,filename=null,data,metadata={}}) {
    if(!actorId||!contentType)throw new CoreError("VAULT_OWNER_OR_TYPE_REQUIRED");
    const plain=bytes(data);
    if(plain.byteLength===0||plain.byteLength>this.maxBytes)throw new CoreError("VAULT_OBJECT_SIZE_INVALID");
    const objectId=this.id(),keyVersion=await this.keyProvider.currentVersion(actorId);
    const key=await this.keyProvider.getKey(actorId,keyVersion);
    const nonce=crypto.getRandomValues(new Uint8Array(12));
    const aad=aadFor(actorId,objectId,keyVersion);
    const metadataBytes=encoder.encode(JSON.stringify({contentType,filename,metadata}));
    const encryptedMetadata=await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:aad},key,metadataBytes);
    const dataNonce=crypto.getRandomValues(new Uint8Array(12));
    const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv:dataNonce,additionalData:aad},key,plain);
    const objectKey=`vault/${actorId}/${objectId}`;
    const digest=hex(await crypto.subtle.digest("SHA-256",ciphertext));
    await this.objectStore.put(objectKey,ciphertext,{httpMetadata:{contentType:"application/octet-stream"}});
    try {
      await this.metadataStore.insert({objectId,actorId,taskId,objectKey,keyVersion,dataNonce:hex(dataNonce),
        encryptedMetadata:hex(encryptedMetadata),metadataNonce:hex(nonce),ciphertextDigest:digest,
        byteLength:plain.byteLength,createdAt:this.clock()});
    } catch(error) {
      try{await this.objectStore.delete(objectKey);}catch{}
      throw error;
    }
    return {objectId,actorId,byteLength:plain.byteLength,createdAt:this.clock()};
  }

  async read({actorId,objectId}) {
    const record=await this.metadataStore.getOwned({actorId,objectId});
    if(!record||record.deletedAt)throw new CoreError("VAULT_OBJECT_NOT_FOUND");
    const stored=await this.objectStore.get(record.objectKey);
    if(!stored)throw new CoreError("VAULT_CIPHERTEXT_MISSING");
    const ciphertext=bytes(await stored.arrayBuffer());
    const digest=hex(await crypto.subtle.digest("SHA-256",ciphertext));
    if(digest!==record.ciphertextDigest)throw new CoreError("VAULT_CIPHERTEXT_INTEGRITY_FAILURE");
    const key=await this.keyProvider.getKey(actorId,record.keyVersion);
    const aad=aadFor(actorId,objectId,record.keyVersion);
    const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromHex(record.dataNonce),additionalData:aad},key,ciphertext);
    const metadataPlain=await crypto.subtle.decrypt({name:"AES-GCM",iv:fromHex(record.metadataNonce),additionalData:aad},key,fromHex(record.encryptedMetadata));
    return {data:new Uint8Array(plain),metadata:JSON.parse(decoder.decode(metadataPlain))};
  }

  async delete({actorId,objectId}) {
    const record=await this.metadataStore.getOwned({actorId,objectId});
    if(!record||record.deletedAt)return {deleted:true};
    await this.metadataStore.tombstone({actorId,objectId,deletedAt:this.clock()});
    await this.objectStore.delete(record.objectKey);
    return {deleted:true};
  }
}

function fromHex(value) {
  if(typeof value!=="string"||value.length%2||!/^[0-9a-f]+$/i.test(value))throw new CoreError("VAULT_ENCODING_INVALID");
  const out=new Uint8Array(value.length/2);
  for(let i=0;i<out.length;i++)out[i]=parseInt(value.slice(i*2,i*2+2),16);
  return out;
}
