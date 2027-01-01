import crypto from "node:crypto";
import { AppError, ValidationError } from "@/lib/errors";

function configError(message: string): AppError {
  return new AppError({
    message,
    code: "CONFIGURATION_ERROR",
    statusCode: 500,
    exposeMessage: true,
  });
}

const ENVELOPE_PREFIX = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;

function resolveEncryptionKey(overrideKey?: string): Buffer {
  const raw = (overrideKey ?? process.env.RESOURCE_ENCRYPTION_KEY ?? "").trim();
  if (!raw) {
    throw configError(
      "RESOURCE_ENCRYPTION_KEY is not configured. Refusing to store or decrypt credentials in plaintext.",
    );
  }

  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, "hex");
  } else {
    key = Buffer.from(raw, "base64");
  }

  if (key.length !== KEY_BYTES) {
    throw configError(
      "RESOURCE_ENCRYPTION_KEY must decode to exactly 32 bytes (256-bit AES key).",
    );
  }
  return key;
}

export function isCredentialVaultConfigured(overrideKey?: string): boolean {
  try {
    resolveEncryptionKey(overrideKey);
    return true;
  } catch {
    return false;
  }
}

export function encryptCredentialSecret(
  plaintext: string,
  overrideKey?: string,
): string {
  if (!plaintext) {
    throw new ValidationError("Credential secret cannot be empty.");
  }
  const key = resolveEncryptionKey(overrideKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    ENVELOPE_PREFIX,
    iv.toString("base64"),
    tag.toString("base64"),
    encrypted.toString("base64"),
  ].join(":");
}

export function decryptCredentialSecret(
  envelope: string,
  overrideKey?: string,
): string {
  const parts = envelope.split(":");
  if (parts.length !== 4 || parts[0] !== ENVELOPE_PREFIX) {
    throw new ValidationError("Invalid encrypted credential envelope format.");
  }

  const [, ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new ValidationError("Malformed encrypted credential envelope.");
  }

  const key = resolveEncryptionKey(overrideKey);
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(dataB64, "base64");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  try {
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new ValidationError(
      "Failed to decrypt credential secret. Key mismatch or tampered payload.",
    );
  }
}
