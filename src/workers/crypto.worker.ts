import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  changePassphraseCore,
  decryptEnvelopeBytesCore,
  derivePassphraseKek,
  encryptEnvelopeBytesCore,
  fromBase64,
  generateRandomBytes,
  initVaultCore,
  recoverVaultCore,
  toBase64,
  unlockVaultCore,
  type VaultHeader,
} from '../crypto/e2eeCore';

export type { VaultHeader };

type CryptoRequest =
  | {
      type: 'INIT_VAULT';
      requestId: string;
      passphrase: string;
      isConstrainedDevice?: boolean;
    }
  | {
      type: 'UNLOCK_VAULT';
      requestId: string;
      passphrase: string;
      header: VaultHeader;
    }
  | {
      type: 'RECOVER_VAULT';
      requestId: string;
      recoveryKey: string;
      newPassphrase: string;
      header: VaultHeader;
      isConstrainedDevice?: boolean;
    }
  | {
      type: 'CHANGE_PASSPHRASE';
      requestId: string;
      currentPassphrase: string;
      newPassphrase: string;
      header: VaultHeader;
      isConstrainedDevice?: boolean;
    }
  | {
      type: 'LOCK_VAULT';
      requestId: string;
    }
  | {
      type: 'HAS_KEY';
      requestId: string;
    }
  | {
      type: 'INIT_NAMED_VAULT';
      requestId: string;
      vaultId: string;
      passphrase: string;
      isConstrainedDevice?: boolean;
    }
  | {
      type: 'UNLOCK_NAMED_VAULT';
      requestId: string;
      vaultId: string;
      passphrase: string;
      header: VaultHeader;
    }
  | {
      type: 'LOCK_NAMED_VAULT';
      requestId: string;
      vaultId: string;
    }
  | {
      type: 'LOCK_ALL_NAMED_VAULTS';
      requestId: string;
    }
  | {
      type: 'HAS_NAMED_VAULT_KEY';
      requestId: string;
      vaultId: string;
    }
  | {
      type: 'ENCRYPT_DOC';
      requestId: string;
      docId: string;
      schemaVersion: number;
      plaintext: ArrayBuffer;
      vaultId?: string | null;
    }
  | {
      type: 'DECRYPT_DOC';
      requestId: string;
      docId: string;
      schemaVersion: number;
      iv: string;
      ciphertext: string;
      vaultId?: string | null;
    }
  | {
      type: 'ENCRYPT_ENVELOPE';
      requestId: string;
      aad: string;
      plaintext: ArrayBuffer;
      vaultId?: string | null;
    }
  | {
      type: 'DECRYPT_ENVELOPE';
      requestId: string;
      aad: string;
      iv: string;
      ciphertext: string;
      vaultId?: string | null;
    }
  | {
      type: 'ENCRYPT_BYTES';
      requestId: string;
      aad: string;
      bytes: ArrayBuffer;
      vaultId?: string | null;
    }
  | {
      type: 'DECRYPT_BYTES';
      requestId: string;
      aad: string;
      iv: string;
      ciphertext: string;
      vaultId?: string | null;
    }
  | {
      type: 'ENCRYPT_BACKUP';
      requestId: string;
      payload: ArrayBuffer;
      passphrase?: string;
    }
  | {
      type: 'DECRYPT_BACKUP';
      requestId: string;
      archiveJson: string;
      passphrase?: string;
    };

let activeMasterKey: CryptoKey | null = null;
const namedVaultKeys = new Map<string, CryptoKey>();

function resolveKeyForOperation(vaultId?: string | null): CryptoKey {
  if (vaultId) {
    const key = namedVaultKeys.get(vaultId);
    if (!key) {
      throw new Error('Private Vault is locked');
    }
    return key;
  }
  if (!activeMasterKey) {
    throw new Error('Vault is locked');
  }
  return activeMasterKey;
}

self.onmessage = async (event: MessageEvent<CryptoRequest>) => {
  const msg = event.data;
  if (!msg) return;

  try {
    switch (msg.type) {
      case 'INIT_VAULT': {
        const { header, recoveryKey, masterKey } = await initVaultCore(msg.passphrase, {
          isConstrainedDevice: msg.isConstrainedDevice,
        });
        activeMasterKey = masterKey;
        self.postMessage({
          type: 'VAULT_INITIALIZED',
          requestId: msg.requestId,
          header,
          recoveryKey,
        });
        break;
      }

      case 'UNLOCK_VAULT': {
        activeMasterKey = await unlockVaultCore(msg.passphrase, msg.header);
        self.postMessage({ type: 'VAULT_UNLOCKED', requestId: msg.requestId });
        break;
      }

      case 'RECOVER_VAULT': {
        const { header, masterKey } = await recoverVaultCore(
          msg.recoveryKey,
          msg.newPassphrase,
          msg.header,
          { isConstrainedDevice: msg.isConstrainedDevice },
        );
        activeMasterKey = masterKey;
        self.postMessage({
          type: 'VAULT_RECOVERED',
          requestId: msg.requestId,
          header,
        });
        break;
      }

      case 'CHANGE_PASSPHRASE': {
        const { header, recoveryKey, masterKey } = await changePassphraseCore(
          msg.currentPassphrase,
          msg.newPassphrase,
          msg.header,
          { isConstrainedDevice: msg.isConstrainedDevice },
        );
        activeMasterKey = masterKey;
        self.postMessage({
          type: 'PASSPHRASE_CHANGED',
          requestId: msg.requestId,
          header,
          recoveryKey,
        });
        break;
      }

      case 'LOCK_VAULT': {
        activeMasterKey = null;
        namedVaultKeys.clear();
        self.postMessage({ type: 'VAULT_LOCKED', requestId: msg.requestId });
        break;
      }

      case 'HAS_KEY': {
        self.postMessage({
          type: 'HAS_KEY_RESULT',
          requestId: msg.requestId,
          unlocked: activeMasterKey !== null,
        });
        break;
      }

      case 'INIT_NAMED_VAULT': {
        const { header, recoveryKey, masterKey } = await initVaultCore(msg.passphrase, {
          isConstrainedDevice: msg.isConstrainedDevice,
        });
        namedVaultKeys.set(msg.vaultId, masterKey);
        self.postMessage({
          type: 'NAMED_VAULT_INITIALIZED',
          requestId: msg.requestId,
          header,
          recoveryKey,
        });
        break;
      }

      case 'UNLOCK_NAMED_VAULT': {
        const key = await unlockVaultCore(msg.passphrase, msg.header);
        namedVaultKeys.set(msg.vaultId, key);
        self.postMessage({ type: 'NAMED_VAULT_UNLOCKED', requestId: msg.requestId });
        break;
      }

      case 'LOCK_NAMED_VAULT': {
        namedVaultKeys.delete(msg.vaultId);
        self.postMessage({ type: 'NAMED_VAULT_LOCKED', requestId: msg.requestId });
        break;
      }

      case 'LOCK_ALL_NAMED_VAULTS': {
        namedVaultKeys.clear();
        self.postMessage({ type: 'ALL_NAMED_VAULTS_LOCKED', requestId: msg.requestId });
        break;
      }

      case 'HAS_NAMED_VAULT_KEY': {
        self.postMessage({
          type: 'HAS_NAMED_VAULT_KEY_RESULT',
          requestId: msg.requestId,
          unlocked: namedVaultKeys.has(msg.vaultId),
        });
        break;
      }

      case 'ENCRYPT_DOC': {
        const key = resolveKeyForOperation(msg.vaultId);
        const aad = `${msg.docId}:v${msg.schemaVersion}`;
        const plainBytes = new Uint8Array(msg.plaintext);
        const { iv, ciphertext } = await encryptEnvelopeBytesCore(key, aad, plainBytes);
        plainBytes.fill(0);
        self.postMessage({
          type: 'DOC_ENCRYPTED',
          requestId: msg.requestId,
          iv,
          ciphertext,
        });
        break;
      }

      case 'DECRYPT_DOC': {
        const key = resolveKeyForOperation(msg.vaultId);
        const aad = `${msg.docId}:v${msg.schemaVersion}`;
        const plainBytes = await decryptEnvelopeBytesCore(key, aad, msg.iv, msg.ciphertext);
        const buf = plainBytes.buffer.slice(
          plainBytes.byteOffset,
          plainBytes.byteOffset + plainBytes.byteLength,
        );
        self.postMessage(
          {
            type: 'DOC_DECRYPTED',
            requestId: msg.requestId,
            plaintext: buf,
          },
          { transfer: [buf] },
        );
        break;
      }

      case 'ENCRYPT_ENVELOPE': {
        const key = resolveKeyForOperation(msg.vaultId);
        const plainBytes = new Uint8Array(msg.plaintext);
        const { iv, ciphertext } = await encryptEnvelopeBytesCore(key, msg.aad, plainBytes);
        plainBytes.fill(0);
        self.postMessage({
          type: 'ENVELOPE_ENCRYPTED',
          requestId: msg.requestId,
          iv,
          ciphertext,
        });
        break;
      }

      case 'DECRYPT_ENVELOPE': {
        const key = resolveKeyForOperation(msg.vaultId);
        const plainBytes = await decryptEnvelopeBytesCore(key, msg.aad, msg.iv, msg.ciphertext);
        const buf = plainBytes.buffer.slice(
          plainBytes.byteOffset,
          plainBytes.byteOffset + plainBytes.byteLength,
        );
        self.postMessage(
          {
            type: 'ENVELOPE_DECRYPTED',
            requestId: msg.requestId,
            plaintext: buf,
          },
          { transfer: [buf] },
        );
        break;
      }

      case 'ENCRYPT_BYTES': {
        const key = resolveKeyForOperation(msg.vaultId);
        const plainBytes = new Uint8Array(msg.bytes);
        const { iv, ciphertext } = await encryptEnvelopeBytesCore(key, msg.aad, plainBytes);
        plainBytes.fill(0);
        self.postMessage({
          type: 'BYTES_ENCRYPTED',
          requestId: msg.requestId,
          iv,
          ciphertext,
        });
        break;
      }

      case 'DECRYPT_BYTES': {
        const key = resolveKeyForOperation(msg.vaultId);
        const plainBytes = await decryptEnvelopeBytesCore(key, msg.aad, msg.iv, msg.ciphertext);
        const buf = plainBytes.buffer.slice(
          plainBytes.byteOffset,
          plainBytes.byteOffset + plainBytes.byteLength,
        );
        self.postMessage(
          {
            type: 'BYTES_DECRYPTED',
            requestId: msg.requestId,
            bytes: buf,
          },
          { transfer: [buf] },
        );
        break;
      }

      case 'ENCRYPT_BACKUP': {
        const plainBytes = new Uint8Array(msg.payload);
        if (msg.passphrase) {
          const salt = generateRandomBytes(16);
          const { key, actualKdf, actualIterations } = await derivePassphraseKek(
            msg.passphrase,
            salt,
            { kdf: 'argon2id', memorySize: 32768, iterations: 2, parallelism: 1 },
          );
          const { iv, ciphertext } = await aesGcmEncrypt(key, plainBytes, 'veildoc-backup-v1');
          plainBytes.fill(0);
          const archive = JSON.stringify({
            format: 'veildoc-backup',
            version: 2,
            mode: 'passphrase',
            kdf: actualKdf,
            salt: toBase64(salt),
            memorySize: 32768,
            iterations: actualIterations,
            parallelism: 1,
            iv: toBase64(iv),
            ciphertext: toBase64(ciphertext),
          });
          self.postMessage({ type: 'BACKUP_ENCRYPTED', requestId: msg.requestId, archive });
        } else if (activeMasterKey) {
          const { iv, ciphertext } = await aesGcmEncrypt(
            activeMasterKey,
            plainBytes,
            'veildoc-backup-v1',
          );
          plainBytes.fill(0);
          const archive = JSON.stringify({
            format: 'veildoc-backup',
            version: 2,
            mode: 'vault-key',
            iv: toBase64(iv),
            ciphertext: toBase64(ciphertext),
          });
          self.postMessage({ type: 'BACKUP_ENCRYPTED', requestId: msg.requestId, archive });
        } else {
          throw new Error('Provide a backup passphrase or unlock the Vault first');
        }
        break;
      }

      case 'DECRYPT_BACKUP': {
        const parsed = JSON.parse(msg.archiveJson) as {
          format?: string;
          version?: number;
          mode?: string;
          kdf?: 'argon2id' | 'pbkdf2';
          salt?: string;
          memorySize?: number;
          iterations?: number;
          parallelism?: number;
          iv?: string;
          ciphertext?: string;
        };
        if (parsed.format !== 'veildoc-backup' || !parsed.iv || !parsed.ciphertext) {
          throw new Error('Unrecognized .privdoc backup archive');
        }

        let key: CryptoKey;
        if (parsed.mode === 'passphrase') {
          if (!msg.passphrase) {
            throw new Error('PASSPHRASE_REQUIRED');
          }
          const derived = await derivePassphraseKek(msg.passphrase, fromBase64(parsed.salt!), {
            kdf: parsed.kdf ?? 'argon2id',
            memorySize: parsed.memorySize ?? 32768,
            iterations: parsed.iterations ?? 2,
            parallelism: parsed.parallelism ?? 1,
          });
          key = derived.key;
        } else {
          if (!activeMasterKey) {
            throw new Error('VAULT_LOCKED_FOR_BACKUP');
          }
          key = activeMasterKey;
        }

        const plainBytes = await aesGcmDecrypt(
          key,
          fromBase64(parsed.iv),
          fromBase64(parsed.ciphertext),
          'veildoc-backup-v1',
        );
        const buf = plainBytes.buffer.slice(
          plainBytes.byteOffset,
          plainBytes.byteOffset + plainBytes.byteLength,
        );
        self.postMessage(
          { type: 'BACKUP_DECRYPTED', requestId: msg.requestId, payload: buf },
          { transfer: [buf] },
        );
        break;
      }
    }
  } catch (err) {
    self.postMessage({
      type: 'CRYPTO_ERROR',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : 'Cryptographic operation failed',
    });
  }
};
