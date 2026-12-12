import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** URL-safe random token with `bytes` bytes of entropy (default 256 bits). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256Hex(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacHex(secret: string, value: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

/**
 * Reward redemption code derived from the allocation id with an HMAC (REW-04):
 * unpredictable without the secret, reproducible for the owner without storing
 * the plaintext. 16 symbols from a 32-symbol alphabet = 80 bits.
 */
export function deriveRedemptionCode(secret: string, allocationId: string): string {
  const digest = createHmac("sha256", secret).update(`reward-code:${allocationId}`).digest();
  let code = "";
  for (let i = 0; i < 16; i++) code += CODE_ALPHABET.charAt((digest[i] ?? 0) % 32);
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}-${code.slice(12, 16)}`;
}

/** Normalizes user-typed codes (case, spaces, dashes) before hashing. */
export function normalizeRedemptionCode(input: string): string {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return raw.length === 16
    ? `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`
    : raw;
}
