import { describe, expect, it } from 'vitest';
import {
  changePassphraseCore,
  decryptJsonEnvelopeCore,
  encryptJsonEnvelopeCore,
  initVaultCore,
  recoverVaultCore,
  unlockVaultCore,
} from '../src/crypto/e2eeCore';

describe('SILO-BOOK Zero-Knowledge Cryptography (AES-256-GCM + Argon2id)', () => {
  it('generates unique 96-bit IVs and leaves zero plaintext in ciphertext', async () => {
    const { masterKey } = await initVaultCore('correct-horse-battery-staple', {
      isConstrainedDevice: true,
    });

    const payload = {
      title: 'Top Secret Q4 Merger Memo',
      content: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Strictly confidential board acquisition figures.' }],
          },
        ],
      },
      folderId: 'folder-executive',
      wordCount: 6,
    };

    const aad = 'silo-cloud-doc:doc-1:v1';
    const enc1 = await encryptJsonEnvelopeCore(masterKey, aad, payload);
    const enc2 = await encryptJsonEnvelopeCore(masterKey, aad, payload);

    expect(enc1.iv).not.toEqual(enc2.iv);
    expect(enc1.ciphertext).not.toEqual(enc2.ciphertext);
    expect(enc1.ciphertext).not.toContain('Merger');
    expect(enc1.ciphertext).not.toContain('confidential');
    expect(enc1.ciphertext).not.toContain('folder-executive');

    const dec = await decryptJsonEnvelopeCore<typeof payload>(
      masterKey,
      aad,
      enc1.iv,
      enc1.ciphertext,
    );
    expect(dec).toEqual(payload);
  });

  it('rejects wrong passphrase and rejects AAD cross-record ciphertext swapping', async () => {
    const { header, masterKey } = await initVaultCore('strong-passphrase-1234', {
      isConstrainedDevice: true,
    });

    await expect(unlockVaultCore('wrong-passphrase-9999', header)).rejects.toThrow();

    const docCipher = await encryptJsonEnvelopeCore(masterKey, 'silo-cloud-doc:doc-A:v1', {
      title: 'Doc A',
      secret: 'alpha',
    });

    await expect(
      decryptJsonEnvelopeCore(masterKey, 'silo-cloud-doc:doc-B:v1', docCipher.iv, docCipher.ciphertext),
    ).rejects.toThrow();
  });

  it('supports Recovery Key unwrap and passphrase rotation while preserving document decryptability', async () => {
    const { header: h1, recoveryKey, masterKey: key1 } = await initVaultCore('initial-pass-001', {
      isConstrainedDevice: true,
    });

    const docCipher = await encryptJsonEnvelopeCore(key1, 'doc:persist-1:v1', {
      text: 'Must survive passphrase changes',
    });

    // Change passphrase cleanly
    const rotated = await changePassphraseCore('initial-pass-001', 'rotated-pass-002', h1, {
      isConstrainedDevice: true,
    });
    expect(rotated.recoveryKey).not.toEqual(recoveryKey);
    await expect(unlockVaultCore('initial-pass-001', rotated.header)).rejects.toThrow();

    const unlockedViaNew = await unlockVaultCore('rotated-pass-002', rotated.header);
    const decryptedAfterChange = await decryptJsonEnvelopeCore<{ text: string }>(
      unlockedViaNew,
      'doc:persist-1:v1',
      docCipher.iv,
      docCipher.ciphertext,
    );
    expect(decryptedAfterChange.text).toBe('Must survive passphrase changes');

    // Recover using the new recovery key into passphrase 003
    const recovered = await recoverVaultCore(rotated.recoveryKey, 'recovered-pass-003', rotated.header, {
      isConstrainedDevice: true,
    });
    const unlockedViaRecovered = await unlockVaultCore('recovered-pass-003', recovered.header);
    const decryptedAfterRecovery = await decryptJsonEnvelopeCore<{ text: string }>(
      unlockedViaRecovered,
      'doc:persist-1:v1',
      docCipher.iv,
      docCipher.ciphertext,
    );
    expect(decryptedAfterRecovery.text).toBe('Must survive passphrase changes');
  });
});
