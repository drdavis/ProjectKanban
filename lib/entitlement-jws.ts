import type { KeyObject } from "node:crypto";
import { compactVerify } from "jose";

export type EntitlementPublicKey = KeyObject | CryptoKey;

export function isCanonicalBase64url(value: unknown): value is string {
  return typeof value === "string" && value.length > 0
    && /^[A-Za-z0-9_-]+$/.test(value)
    && Buffer.from(value, "base64url").toString("base64url") === value;
}

export function decodeCanonicalJson(segment: string): unknown {
  if (!isCanonicalBase64url(segment)) return undefined;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(Buffer.from(segment, "base64url"));
  } catch {
    return undefined;
  }
  try {
    const value: unknown = JSON.parse(text);
    return hasDuplicateJsonProperties(text) ? undefined : value;
  } catch {
    return undefined;
  }
}

/** Reject duplicate decoded property names independently within every object. */
function hasDuplicateJsonProperties(text: string): boolean {
  const objects: Array<Set<string> | undefined> = [];
  for (let index = 0; index < text.length;) {
    const character = text[index];
    if (character === "{") {
      objects.push(new Set());
      index += 1;
      continue;
    }
    if (character === "[") {
      objects.push(undefined);
      index += 1;
      continue;
    }
    if (character === "}" || character === "]") {
      objects.pop();
      index += 1;
      continue;
    }
    if (character !== '"') {
      index += 1;
      continue;
    }
    const start = index++;
    let escaped = false;
    while (index < text.length) {
      const current = text[index++];
      if (escaped) escaped = false;
      else if (current === "\\") escaped = true;
      else if (current === '"') break;
    }
    if (text[index - 1] !== '"') return true;
    let following = index;
    while (/\s/.test(text[following] ?? "")) following += 1;
    if (text[following] !== ":") continue;
    const object = objects.at(-1);
    if (!object) return true;
    let property: string;
    try {
      property = JSON.parse(text.slice(start, index));
    } catch {
      return true;
    }
    if (object.has(property)) return true;
    object.add(property);
  }
  return false;
}

export async function verifyEd25519CompactJws(token: string, key: EntitlementPublicKey): Promise<boolean> {
  try {
    await compactVerify(token, key, { algorithms: ["Ed25519"] });
    return true;
  } catch {
    return false;
  }
}
