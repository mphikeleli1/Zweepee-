#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error('Usage: D1_BACKUP_ENCRYPTION_KEY=<base64> node scripts/decrypt-d1-backup.mjs <backup.sql.enc> <backup.sql>');
}
const key = Buffer.from(process.env.D1_BACKUP_ENCRYPTION_KEY || '', 'base64');
if (key.length !== 32) throw new Error('D1_BACKUP_ENCRYPTION_KEY must decode to exactly 32 bytes');

const header = Buffer.from('MRAID-D1-BACKUP-V1\\0');
const packed = fs.readFileSync(inputPath);
const minimumLength = header.length + 12 + 16 + 1;
if (packed.length < minimumLength || !packed.subarray(0, header.length).equals(header)) {
  throw new Error('Backup header or length is invalid');
}
const ivStart = header.length;
const tagStart = ivStart + 12;
const ciphertextStart = tagStart + 16;
const iv = packed.subarray(ivStart, tagStart);
const tag = packed.subarray(tagStart, ciphertextStart);
const ciphertext = packed.subarray(ciphertextStart);
const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
decipher.setAuthTag(tag);
const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
fs.writeFileSync(outputPath, plaintext, { mode: 0o600, flag: 'wx' });
console.log('Encrypted D1 backup decrypted locally.');
