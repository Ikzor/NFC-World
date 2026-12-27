/** Web Push volgens RFC 8291 (versleuteling) en RFC 8292 (VAPID), met alleen WebCrypto. */

export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface VapidKeys {
  /** Ongecomprimeerd punt, base64url; dit krijgt de browser */
  publicKey: string;
  privateKey: JsonWebKey;
}

const TTL = 60 * 60; // een uur later is een ping mosterd na de maaltijd
const TOKEN_LIFE = 12 * 60 * 60;
const TIMEOUT = 10_000;
const utf8 = (s: string) => new TextEncoder().encode(s);

export const toBase64 = (b: Uint8Array | ArrayBuffer): string => Buffer.from(b as ArrayBuffer).toString("base64url");
export const fromBase64 = (s: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(s, "base64url"));

const concat = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

/** Alleen echte pushdiensten, anders kan een gast deze server willekeurige adressen laten aanroepen */
const PUSH_HOSTS = ["fcm.googleapis.com", "push.apple.com", "push.services.mozilla.com", "notify.windows.com"];

export function validSub(s: PushSub): boolean {
  let url: URL;
  try {
    url = new URL(s.endpoint);
  } catch {
    return false;
  }
  return url.protocol === "https:" && url.port === ""
    && PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`))
    && fromBase64(s.p256dh).length === 65 && fromBase64(s.auth).length === 16;
}

export async function newVapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  return {
    publicKey: toBase64(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer),
    privateKey: await crypto.subtle.exportKey("jwk", pair.privateKey) as JsonWebKey,
  };
}

/** Bewijst aan de pushdienst wie er stuurt. Geldt per pushdienst, dus hergebruik hem. */
export async function vapidHeader(endpoint: string, keys: VapidKeys, subject: string, now: number): Promise<string> {
  const part = (o: object) => toBase64(utf8(JSON.stringify(o)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + TOKEN_LIFE, sub: subject,
  })}`;
  const key = await crypto.subtle.importKey("jwk", keys.privateKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, utf8(unsigned));
  return `vapid t=${unsigned}.${toBase64(signature)}, k=${keys.publicKey}`;
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, secret: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8));
}

/** Zo kan de pushdienst de tekst niet lezen. `fixed` is er alleen voor het testvoorbeeld uit de RFC. */
export async function encrypt(
  sub: PushSub, text: string, fixed?: { salt: Uint8Array<ArrayBuffer>; pair: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const pair = fixed?.pair ?? await crypto.subtle.generateKey(curve, true, ["deriveBits"]) as CryptoKeyPair;
  const theirs = fromBase64(sub.p256dh);
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer);

  const algorithm = { name: "ECDH", public: await crypto.subtle.importKey("raw", theirs, curve, false, []) };
  // De Workers-types noemen dit veld $public; de runtime en de standaard gebruiken public
  const shared = new Uint8Array(await crypto.subtle.deriveBits(algorithm as unknown as SubtleCryptoDeriveKeyAlgorithm, pair.privateKey, 256));
  const secret = await hkdf(fromBase64(sub.auth), shared, concat(utf8("WebPush: info\0"), theirs, ours), 32);
  const key = await hkdf(salt, secret, utf8("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, secret, utf8("Content-Encoding: nonce\0"), 12);

  const aes = await crypto.subtle.importKey("raw", key, "AES-GCM", false, ["encrypt"]);
  // 2 is het scheidingsteken van het laatste blok
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(utf8(text), Uint8Array.of(2)));
  const recordSize = Uint8Array.of(0, 0, 16, 0); // 4096
  return concat(salt, recordSize, Uint8Array.of(ours.length), ours, new Uint8Array(sealed));
}

/** "gone" betekent dat dit adres nooit meer gaat werken */
export async function sendPush(
  sub: PushSub, text: string, authorization: string, send: typeof fetch = fetch,
): Promise<"ok" | "gone" | "failed"> {
  try {
    const res = await send(sub.endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT),
      headers: {
        authorization, ttl: String(TTL), urgency: "high",
        "content-encoding": "aes128gcm", "content-type": "application/octet-stream",
      },
      body: await encrypt(sub, text),
    });
    const reason = res.ok ? "" : (await res.text()).slice(0, 200);
    if (res.ok) await res.body?.cancel();
    else console.warn(`Pushdienst ${new URL(sub.endpoint).hostname}: ${res.status} ${reason}`);
    return res.ok ? "ok" : res.status === 404 || res.status === 410 ? "gone" : "failed";
  } catch (e) {
    console.warn("Melding niet verstuurd", e);
    return "failed";
  }
}
