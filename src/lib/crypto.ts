import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual, createHmac } from "node:crypto";

import { serverEnv } from "@/lib/env";

/**
 * Cifra simetrica para os segredos da Meta (token da API e app secret).
 *
 * Formato armazenado: v1:<iv-b64>:<authTag-b64>:<ciphertext-b64>
 * Um dump do Postgres, sozinho, nao revela o token: a chave vive so no ambiente.
 */

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // recomendado para GCM
const PREFIX = "v1";

function getKey(): Buffer {
  const raw = serverEnv.encryptionKey;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(
      "ENCRYPTION_KEY precisa ter 32 bytes em base64. Gere uma com: npm run keygen",
    );
  }
  return key;
}

export function encrypt(plaintext: string): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64"), authTag.toString("base64"), encrypted.toString("base64")].join(":");
}

export function decrypt(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error("Segredo cifrado em formato invalido.");
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = createDecipheriv(ALGORITHM, getKey(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

/** Ultimos 4 caracteres do segredo, unico pedaco que a interface exibe. */
export function last4(secret: string): string {
  return secret.slice(-4);
}

/**
 * Verifica a assinatura X-Hub-Signature-256 dos webhooks da Meta.
 * Comparacao em tempo constante para nao vazar o segredo por timing.
 */
export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const received = Buffer.from(header.slice("sha256=".length), "hex");
  if (received.length !== expected.length) return false;
  return timingSafeEqual(expected, received);
}
