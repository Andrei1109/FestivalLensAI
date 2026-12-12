import { createHmac } from "node:crypto";

/**
 * REW-04 — redemption codes (ADR-010).
 * The code is DERIVED from the allocation id with an HMAC secret, so it is never stored:
 *   code = base32(HMAC(secret, "code:" + allocationId))[0..16], shown as XXXX-XXXX-XXXX-XXXX (80 bits)
 *   code_hash = HMAC(secret, "hash:" + normalized code)  (stored, unique)
 * A database leak reveals neither codes nor a way to compute them without the secret.
 */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32 (no I, L, O, U)

function base32(bytes: Buffer, length: number): string {
  let out = "";
  let bits = 0;
  let value = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5 && out.length < length) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  return out;
}

export function rewardCode(secret: string, allocationId: string): string {
  const raw = base32(createHmac("sha256", secret).update(`code:${allocationId}`).digest(), 16);
  return raw.match(/.{4}/g)?.join("-") ?? raw;
}

/** Accepts lower case, spaces/dashes and the usual look-alikes (O→0, I/L→1). */
export function normalizeCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{16}$/.test(s) ? s : null;
}

export function rewardCodeHash(secret: string, code: string): string | null {
  const n = normalizeCode(code);
  return n ? createHmac("sha256", secret).update(`hash:${n}`).digest("hex") : null;
}
