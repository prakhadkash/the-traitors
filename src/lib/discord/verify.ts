import { createPublicKey, verify as edVerify } from "node:crypto";
import { discordConfig } from "./config";

/**
 * Discord signs every interaction request with Ed25519. We must verify it or
 * reject with 401 — Discord actively probes this during app setup and will
 * refuse to register the endpoint if a bad signature is ever accepted.
 *
 * The signature covers `timestamp + rawBody`. We verify against the app's
 * public key (hex from the portal). No dependency: Node's crypto verifies
 * Ed25519 once the 32-byte raw key is wrapped in its SPKI DER header.
 */
const SPKI_ED25519_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function publicKeyObject() {
  const raw = Buffer.from(discordConfig.publicKey, "hex");
  const der = Buffer.concat([SPKI_ED25519_PREFIX, raw]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

export function verifyInteraction(
  rawBody: string,
  signature: string | null,
  timestamp: string | null,
): boolean {
  if (!signature || !timestamp || !discordConfig.publicKey) return false;
  try {
    const message = Buffer.from(timestamp + rawBody);
    const sig = Buffer.from(signature, "hex");
    return edVerify(null, message, publicKeyObject(), sig);
  } catch {
    return false;
  }
}
