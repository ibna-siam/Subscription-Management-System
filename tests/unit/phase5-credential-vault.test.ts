import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  decryptCredentialSecret,
  encryptCredentialSecret,
  isCredentialVaultConfigured,
} from "@/lib/credential-vault";

describe("Phase 5 Encrypted Credential Vault (AES-256-GCM)", () => {
  const keyBase64 = crypto.randomBytes(32).toString("base64");
  const keyHex = crypto.randomBytes(32).toString("hex");

  it("encrypts and decrypts secrets round-trip with base64 and hex 32-byte keys", () => {
    expect(isCredentialVaultConfigured(keyBase64)).toBe(true);
    expect(isCredentialVaultConfigured(keyHex)).toBe(true);

    const secret = "email=pool@provider.test\npassword=S3cr3t!Pass#2027";
    const env1 = encryptCredentialSecret(secret, keyBase64);
    const env2 = encryptCredentialSecret(secret, keyBase64);

    // Random IV ensures unique ciphertexts each call
    expect(env1).not.toBe(env2);
    expect(env1).not.toContain("S3cr3t!Pass#2027");
    expect(env1.startsWith("v1:")).toBe(true);
    expect(decryptCredentialSecret(env1, keyBase64)).toBe(secret);

    const envHex = encryptCredentialSecret(secret, keyHex);
    expect(decryptCredentialSecret(envHex, keyHex)).toBe(secret);
  });

  it("rejects tampered ciphertext, wrong keys, and missing keys (fail-closed)", () => {
    const secret = "top-secret-license";
    const envelope = encryptCredentialSecret(secret, keyBase64);
    const parts = envelope.split(":");
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${Buffer.from("tampered").toString("base64")}`;

    expect(() => decryptCredentialSecret(tampered, keyBase64)).toThrow();
    expect(() => decryptCredentialSecret(envelope, keyHex)).toThrow();
    expect(isCredentialVaultConfigured("short-invalid-key")).toBe(false);
    expect(() => encryptCredentialSecret(secret, "")).toThrow();
  });
});
