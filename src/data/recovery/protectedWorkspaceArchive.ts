import { MAX_ARCHIVE_BYTES, parseWorkspaceArchive } from "./workspaceArchive.ts";

export const PROTECTED_ARCHIVE_TYPE = "lifeos-protected-workspace";
export const BACKUP_ITERATIONS = 600_000;
export const MIN_BACKUP_PASSWORD_LENGTH = 12;
export const MAX_PROTECTED_ARCHIVE_BYTES = Math.ceil((MAX_ARCHIVE_BYTES + 16) / 3) * 4 + 512;
const FORMAT = 1;
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true });

type Header = {
  type: typeof PROTECTED_ARCHIVE_TYPE;
  version: 1;
  cipher: "AES-256-GCM";
  kdf: "PBKDF2-SHA256";
  iterations: number;
  salt: string;
  nonce: string;
};
type Envelope = Header & { ciphertext: string };

const invalid = () => new Error("This protected backup has an unsupported or invalid format.");
const unlockFailure = () => new Error("Could not unlock the backup. Check the password and file.");

function base64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function bytes(text: string, maximum: number): Uint8Array<ArrayBuffer> {
  if (typeof text !== "string" || text.length > Math.ceil(maximum / 3) * 4 || text.length % 4 !== 0) throw invalid();
  let binary: string;
  try { binary = atob(text); } catch { throw invalid(); }
  if (binary.length > maximum || btoa(binary) !== text) throw invalid();
  const result = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) result[index] = binary.charCodeAt(index);
  return result;
}

function additionalData(header: Header) {
  return ENCODER.encode(JSON.stringify([
    header.type, header.version, header.cipher, header.kdf, header.iterations, header.salt, header.nonce,
  ]));
}

function passwordBytes(password: string) {
  if (typeof password !== "string" || password.length > 1024) throw Error("Use a backup password of 12 or more characters.");
  const result = ENCODER.encode(password);
  if ([...password].length < MIN_BACKUP_PASSWORD_LENGTH || result.byteLength > 1024) {
    result.fill(0);
    throw Error("Use a backup password of 12 or more characters and at most 1024 UTF-8 bytes.");
  }
  return result;
}

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, usage: KeyUsage, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const secret = passwordBytes(password);
  try {
    const material = await crypto.subtle.importKey("raw", secret, "PBKDF2", false, ["deriveKey"]);
    signal?.throwIfAborted();
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: BACKUP_ITERATIONS },
      material, { name: "AES-GCM", length: 256 }, false, [usage]);
    signal?.throwIfAborted();
    return key;
  } finally {
    secret.fill(0);
  }
}

export async function protectWorkspaceArchive(archive: string, password: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  await parseWorkspaceArchive(archive);
  signal?.throwIfAborted();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const header: Header = { type: PROTECTED_ARCHIVE_TYPE, version: FORMAT, cipher: "AES-256-GCM",
    kdf: "PBKDF2-SHA256", iterations: BACKUP_ITERATIONS, salt: base64(salt), nonce: base64(nonce) };
  const key = await derive(password, salt, "encrypt", signal);
  const plaintext = ENCODER.encode(archive);
  try {
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce,
      additionalData: additionalData(header), tagLength: 128 }, key, plaintext);
    signal?.throwIfAborted();
    return JSON.stringify({ ...header, ciphertext: base64(new Uint8Array(ciphertext)) });
  } finally {
    plaintext.fill(0);
  }
}

export async function unlockWorkspaceArchive(text: string, password: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (typeof text !== "string" || text.length > MAX_PROTECTED_ARCHIVE_BYTES ||
      ENCODER.encode(text).byteLength > MAX_PROTECTED_ARCHIVE_BYTES) throw invalid();
  let envelope: Envelope;
  try { envelope = JSON.parse(text) as Envelope; } catch { throw invalid(); }
  if (!envelope || typeof envelope !== "object" || Object.keys(envelope).length !== 8 ||
      envelope.type !== PROTECTED_ARCHIVE_TYPE || envelope.version !== FORMAT || envelope.cipher !== "AES-256-GCM" ||
      envelope.kdf !== "PBKDF2-SHA256" || envelope.iterations !== BACKUP_ITERATIONS) throw invalid();
  const { ciphertext, ...header } = envelope;
  const salt = bytes(header.salt, 16);
  const nonce = bytes(header.nonce, 12);
  const encrypted = bytes(ciphertext, MAX_ARCHIVE_BYTES + 16);
  if (salt.length !== 16 || nonce.length !== 12 || encrypted.length <= 16) throw invalid();

  const key = await derive(password, salt, "decrypt", signal);
  let contents: ArrayBuffer;
  try {
    contents = await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce,
      additionalData: additionalData(header), tagLength: 128 }, key, encrypted);
  } catch { throw unlockFailure(); }
  const plaintext = new Uint8Array(contents);
  try {
    signal?.throwIfAborted();
    const archive = DECODER.decode(plaintext);
    await parseWorkspaceArchive(archive);
    signal?.throwIfAborted();
    return archive;
  } finally {
    plaintext.fill(0);
  }
}
