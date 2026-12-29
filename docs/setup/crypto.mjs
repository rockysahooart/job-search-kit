// Encrypts answers for one person: the holder of the private key.
// Used by the page (seal) and by feedback/read.mjs (open), so both run the same code.
// Built only on Web Crypto: a new P-256 key pair per submission, ECDH, HKDF-SHA-256
// and AES-256-GCM, which also detects any change to the text.

const PREFIX = "JSK1.";
const CURVE = { name: "ECDH", namedCurve: "P-256" };
const BLOCK = 2048; // answers are padded to this size, so length says little about them
const enc = new TextEncoder();
const subtle = globalThis.crypto?.subtle;

const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};

const toText = (bytes) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
};

const toBytes = (text) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

const publicPart = ({ kty, crv, x, y }) => ({ kty, crv, x, y });

async function rawPublic(jwk) {
  const key = await subtle.importKey("jwk", publicPart(jwk), CURVE, true, []);
  return { key, raw: new Uint8Array(await subtle.exportKey("raw", key)) };
}

const keyId = async (raw) => new Uint8Array(await subtle.digest("SHA-256", raw)).slice(0, 8);

async function sharedKey(privateKey, publicKey, ephemeralRaw, recipientRaw, use) {
  const bits = await subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256);
  const base = await subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  const info = join(enc.encode("job-search-kit feedback v1"), ephemeralRaw, recipientRaw);
  return subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info },
    base, { name: "AES-GCM", length: 256 }, false, [use]);
}

export async function seal(publicJwk, value) {
  const to = await rawPublic(publicJwk);
  const mine = await subtle.generateKey(CURVE, false, ["deriveBits"]);
  const mineRaw = new Uint8Array(await subtle.exportKey("raw", mine.publicKey));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header = join(await keyId(to.raw), mineRaw, iv);
  const plain = enc.encode(JSON.stringify(value));
  const padded = new Uint8Array(Math.ceil(plain.length / BLOCK) * BLOCK).fill(32);
  padded.set(plain);
  const key = await sharedKey(mine.privateKey, to.key, mineRaw, to.raw, "encrypt");
  const sealed = await subtle.encrypt({ name: "AES-GCM", iv, additionalData: header }, key, padded);
  return PREFIX + toText(join(header, new Uint8Array(sealed)));
}

export async function open(privateJwk, text) {
  const clean = text.replace(/\s+/g, "");
  if (!clean.startsWith(PREFIX)) throw new Error("This isn't an encrypted answer file.");
  const all = toBytes(clean.slice(PREFIX.length));
  if (all.length < 85 + 16) throw new Error("The text is cut off. Ask for the file instead.");
  const header = all.slice(0, 85);
  const me = await rawPublic(privateJwk);
  if ((await keyId(me.raw)).some((b, i) => b !== header[i])) {
    throw new Error("These answers were encrypted for a different key.");
  }
  const theirRaw = header.slice(8, 73);
  const theirs = await subtle.importKey("raw", theirRaw, CURVE, true, []);
  const mine = await subtle.importKey("jwk", privateJwk, CURVE, false, ["deriveBits"]);
  const key = await sharedKey(mine, theirs, theirRaw, me.raw, "decrypt");
  let plain;
  try {
    plain = await subtle.decrypt(
      { name: "AES-GCM", iv: header.slice(73), additionalData: header }, key, all.slice(85));
  } catch {
    throw new Error("The text was changed or cut off. Ask for the file instead.");
  }
  return JSON.parse(new TextDecoder().decode(plain));
}
