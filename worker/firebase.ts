// Firebase ID token verification for the Sora Worker, without the Admin SDK.
// Fetches Google's public signing keys once per isolate, then verifies RS256 tokens locally.

export interface FirebaseUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let keyCache: { keys: Record<string, CryptoKey>; fetchedAt: number } | null = null;
const KEY_TTL_MS = 60 * 60 * 1000;

async function loadKeys(force = false): Promise<Record<string, CryptoKey>> {
  const now = Date.now();
  if (!force && keyCache && now - keyCache.fetchedAt < KEY_TTL_MS) return keyCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error('JWKS fetch failed: ' + res.status);
  const body = (await res.json()) as { keys?: Array<Record<string, unknown>> };
  const keys: Record<string, CryptoKey> = {};
  for (const jwk of body.keys || []) {
    const kid = String(jwk.kid || '');
    if (!kid) continue;
    keys[kid] = await crypto.subtle.importKey(
      'jwk',
      jwk as JsonWebKey,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
  }
  keyCache = { keys, fetchedAt: now };
  return keys;
}

const b64urlToBytes = (s: string): Uint8Array => {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

const decodeJson = (s: string): any => {
  try {
    return JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
  } catch {
    return null;
  }
};

export async function verifyIdToken(token: string, projectId: string): Promise<FirebaseUser | null> {
  if (!token || !projectId) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const rawHeader = parts[0], rawPayload = parts[1], rawSig = parts[2];
  const header = decodeJson(rawHeader);
  const payload = decodeJson(rawPayload);
  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || !header.kid) return null;

  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < now) return null;
  if (typeof payload.iat !== 'number' || payload.iat > now + 300) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== 'https://securetoken.google.com/' + projectId) return null;
  if (!payload.sub || typeof payload.sub !== 'string') return null;

  const verifyWith = async (keys: Record<string, CryptoKey>) => {
    const key = keys[header.kid];
    if (!key) return false;
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      b64urlToBytes(rawSig),
      new TextEncoder().encode(rawHeader + '.' + rawPayload),
    );
  };

  let ok = await verifyWith(await loadKeys());
  if (!ok) ok = await verifyWith(await loadKeys(true));
  if (!ok) return null;

  return {
    uid: String(payload.sub),
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : null,
  };
}
