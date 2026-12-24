import type { Identity, Note, Person, Profile } from "./types";

const utf8 = new TextEncoder();
// Keep the existing identity and wire format labels so earlier accounts can unlock their chats.
const curve = { name: "ECDH", namedCurve: "P-256" };

function encode(bytes: Uint8Array) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384)
    s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(s);
}
function decode(s: string) {
  const raw = atob(s);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
async function encrypt(key: CryptoKey, data: BufferSource, context: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const value = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8.encode(context) },
    key,
    data,
  );
  const output = new Uint8Array(12 + value.byteLength);
  output.set(iv);
  output.set(new Uint8Array(value), 12);
  return encode(output);
}
function decrypt(key: CryptoKey, box: string, context: string) {
  const bytes = decode(box);
  return crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.subarray(0, 12),
      additionalData: utf8.encode(context),
    },
    key,
    bytes.subarray(12),
  );
}
function recoveryKey(code: string) {
  return crypto.subtle.importKey("raw", decode(code.trim()), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
export async function generateIdentity(id: string) {
  if (!crypto.subtle)
    throw Error("Open Cecilia on localhost or HTTPS to use encryption.");
  const pair = await crypto.subtle.generateKey(curve, true, ["deriveBits"]);
  const pub = encode(
    new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
  );
  const recovery = encode(crypto.getRandomValues(new Uint8Array(32)));
  const privateBytes = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const backup = await encrypt(
    await recoveryKey(recovery),
    privateBytes,
    JSON.stringify(["Mayfly identity", id, pub]),
  );
  return { pub, backup, recovery };
}
export async function unlock(p: Profile, recovery: string) {
  try {
    const raw = await decrypt(
      await recoveryKey(recovery),
      p.backup,
      JSON.stringify(["Mayfly identity", p.id, p.pub]),
    );
    return await crypto.subtle.importKey("pkcs8", raw, curve, false, [
      "deriveBits",
    ]);
  } catch {
    throw Error("That recovery code cannot unlock this account.");
  }
}
export async function channel(me: Identity, other: Person) {
  const pub = await crypto.subtle.importKey(
    "raw",
    decode(other.pub),
    curve,
    false,
    [],
  );
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: pub },
    me.secret,
    256,
  );
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, [
    "deriveKey",
  ]);
  const pair = [me, other].map((p) => p.id + ":" + p.pub).sort();
  const salt = await crypto.subtle.digest(
    "SHA-256",
    utf8.encode(JSON.stringify(pair)),
  );
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt, info: utf8.encode("Mayfly v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const safety = Array.from(new Uint8Array(salt), (v) =>
    v.toString(16).padStart(2, "0"),
  )
    .join("")
    .match(/.{4}/g)!
    .join(" ");
  return { key, safety };
}
type Header = Pick<Note, "id" | "sender" | "target"> & {
  kind: Note["kind"] | "reaction" | "story" | "audience";
};
function aad(n: Header, file: boolean) {
  return JSON.stringify(["Mayfly v1", n.id, n.sender, n.target, n.kind, file]);
}
export async function seal(
  key: CryptoKey,
  n: Header,
  data: unknown,
  file?: Blob,
) {
  const body = await encrypt(
    key,
    utf8.encode(JSON.stringify(data)),
    aad(n, false),
  );
  const payload = file
    ? await encrypt(key, await file.arrayBuffer(), aad(n, true))
    : undefined;
  return { body, file: payload };
}
export async function openNote<T>(
  key: CryptoKey,
  n: Header & { body: string },
): Promise<T> {
  const raw = await decrypt(key, n.body, aad(n, false));
  return JSON.parse(new TextDecoder().decode(raw));
}
export function openFile(key: CryptoKey, n: Header, file: string) {
  return decrypt(key, file, aad(n, true));
}
export async function sealAppearance(
  me: Identity,
  target: string,
  settings: unknown,
) {
  return encrypt(
    await recoveryKey(me.recovery),
    utf8.encode(JSON.stringify(settings)),
    JSON.stringify(["Cecilia appearance v1", me.id, target]),
  );
}
export async function openAppearance(
  me: Identity,
  target: string,
  box: string,
): Promise<unknown> {
  const bytes = await decrypt(
    await recoveryKey(me.recovery),
    box,
    JSON.stringify(["Cecilia appearance v1", me.id, target]),
  );
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function storyKey(encoded?: string) {
  const code = encoded ?? encode(crypto.getRandomValues(new Uint8Array(32)));
  return { code, key: await recoveryKey(code) };
}

const archiveLabel = "Cecilia device backup v1";
async function archiveKey(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (password.length < 12)
    throw Error("Enter a passphrase of at least 12 characters.");
  const key = await crypto.subtle.importKey(
    "raw",
    utf8.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function sealArchive(password: string, data: unknown) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return (
    "CEC1." +
    encode(salt) +
    "." +
    (await encrypt(
      await archiveKey(password, salt),
      utf8.encode(JSON.stringify(data)),
      archiveLabel,
    ))
  );
}
export async function readArchive<T>(
  password: string,
  body: string,
): Promise<T> {
  const [version, salt, box, ...more] = body.split(".");
  if (version !== "CEC1" || !salt || !box || more.length || salt.length !== 24)
    throw Error("Invalid Cecilia backup.");
  try {
    const raw = await decrypt(
      await archiveKey(password, decode(salt)),
      box,
      archiveLabel,
    );
    return JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw Error("Incorrect passphrase or damaged backup.");
  }
}
