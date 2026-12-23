import { CoreError } from "../core/index.js";

export class D1VaultMetadataStore {
  constructor(db){if(!db?.prepare)throw new CoreError("CORE_DATABASE_UNAVAILABLE");this.db=db;}
  async insert(row) {
    await this.db.prepare(`INSERT INTO mrai_vault_objects
      (object_id,actor_id,task_id,object_key,key_version,data_nonce,encrypted_metadata,metadata_nonce,
       ciphertext_digest,byte_length,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(row.objectId,row.actorId,row.taskId,row.objectKey,row.keyVersion,row.dataNonce,row.encryptedMetadata,
        row.metadataNonce,row.ciphertextDigest,row.byteLength,row.createdAt).run();
  }
  async getOwned({actorId,objectId}) {
    const r=await this.db.prepare("SELECT * FROM mrai_vault_objects WHERE actor_id=? AND object_id=?")
      .bind(actorId,objectId).first();
    return r?{objectId:r.object_id,actorId:r.actor_id,taskId:r.task_id,objectKey:r.object_key,
      keyVersion:r.key_version,dataNonce:r.data_nonce,encryptedMetadata:r.encrypted_metadata,
      metadataNonce:r.metadata_nonce,ciphertextDigest:r.ciphertext_digest,byteLength:r.byte_length,
      createdAt:r.created_at,deletedAt:r.deleted_at}:null;
  }
  async tombstone({actorId,objectId,deletedAt}) {
    const r=await this.db.prepare("UPDATE mrai_vault_objects SET deleted_at=? WHERE actor_id=? AND object_id=? AND deleted_at IS NULL")
      .bind(deletedAt,actorId,objectId).run();
    if(r.meta?.changes!==1)throw new CoreError("VAULT_DELETE_CONFLICT");
  }
}
