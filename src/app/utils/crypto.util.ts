/* Utilities for client-side encryption using Web Crypto API.
   - PBKDF2 for password hashing/derivation
   - AES-GCM 256 for encryption of prescriptions and sensitive blobs
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bufToBase64(buffer: ArrayBuffer | Uint8Array) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

export async function generateSalt() {
  const s = crypto.getRandomValues(new Uint8Array(16));
  return bufToBase64(s);
}

export async function hashPassword(password: string, saltBase64: string) {
  const salt = base64ToArrayBuffer(saltBase64);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']);
  const derivedBits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' }, keyMaterial, 256);
  return bufToBase64(derivedBits);
}

export async function deriveKeyFromPassword(password: string, saltBase64: string) {
  const salt = base64ToArrayBuffer(saltBase64);
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), { name: 'PBKDF2' }, false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150000, hash: 'SHA-256' }, keyMaterial, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return key;
}

export async function encryptWithKey(key: CryptoKey, data: ArrayBuffer) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);
  return {
    iv: bufToBase64(iv),
    data: bufToBase64(ct)
  };
}

export async function decryptWithKey(key: CryptoKey, ivBase64: string, dataBase64: string) {
  const iv = base64ToArrayBuffer(ivBase64);
  const ct = base64ToArrayBuffer(dataBase64);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(iv) }, key, ct);
  return plain;
}

export async function arrayBufferToBlobUrl(buffer: ArrayBuffer, type = 'application/octet-stream') {
  const blob = new Blob([buffer], { type });
  return URL.createObjectURL(blob);
}
