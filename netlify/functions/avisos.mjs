// Envía los avisos al celular (Web Push). No guarda nada ni tiene claves propias: la base de datos
// (priv.push_tick en supabase.sql) le manda por HTTPS los textos, los celulares y las llaves para firmar.
// Sin las llaves de Los Favoritos nadie puede usarla para escribirle a los jugadores.
const enc = new TextEncoder();
const b64 = b => Buffer.from(b).toString('base64url');
const de64 = s => new Uint8Array(Buffer.from(String(s), 'base64url'));
const une = (...xs) => new Uint8Array(Buffer.concat(xs.map(x => Buffer.from(x))));
const { subtle } = globalThis.crypto;
const EC = { name: 'ECDH', namedCurve: 'P-256' }, ES = { name: 'ECDSA', namedCurve: 'P-256' };

// Solo los servicios de avisos de los navegadores: así no sirve para llamar a otras direcciones.
export function servicioValido(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && !u.username && (u.hostname === 'fcm.googleapis.com' || u.hostname === 'updates.push.services.mozilla.com'
      || u.hostname.endsWith('.push.apple.com') || u.hostname.endsWith('.notify.windows.com'));
  } catch { return false; }
}

export async function generarLlaves() {
  const k = await subtle.generateKey(ES, true, ['sign', 'verify']);
  return { publica: b64(await subtle.exportKey('raw', k.publicKey)), privada: (await subtle.exportKey('jwk', k.privateKey)).d };
}

async function hkdf(sal, ikm, info, largo) {
  const k = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sal, info }, k, largo * 8));
}

// Cifra el texto para un celular (RFC 8291, aes128gcm): el servicio de avisos no lo puede leer.
export async function cifrar(texto, p256dh, auth) {
  const suya = de64(p256dh), sal = crypto.getRandomValues(new Uint8Array(16));
  const par = await subtle.generateKey(EC, true, ['deriveBits']);
  const mia = new Uint8Array(await subtle.exportKey('raw', par.publicKey));
  const secreto = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: await subtle.importKey('raw', suya, EC, false, []) }, par.privateKey, 256));
  const ikm = await hkdf(de64(auth), secreto, une(enc.encode('WebPush: info\0'), suya, mia), 32);
  const llave = await subtle.importKey('raw', await hkdf(sal, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(sal, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const cuerpo = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, llave, une(enc.encode(texto), [2])));
  return une(sal, [0, 0, 16, 0], [mia.length], mia, cuerpo);
}

// Firma que identifica a Los Favoritos ante el servicio de avisos (VAPID, RFC 8292).
export async function firmar(origen, sitio, { publica, privada }) {
  const p = de64(publica);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64(p.slice(1, 33)), y: b64(p.slice(33, 65)), d: privada };
  const k = await subtle.importKey('jwk', jwk, ES, false, ['sign']);
  const j = o => b64(enc.encode(JSON.stringify(o)));
  const base = j({ typ: 'JWT', alg: 'ES256' }) + '.' + j({ aud: origen, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: sitio });
  return `vapid t=${base}.${b64(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, enc.encode(base)))}, k=${publica}`;
}

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export default async function handler(req) {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  let d; try { d = await req.json(); } catch { return json({ ok: false }, 400); }
  if (d?.accion === 'generar') return json({ ok: true, llaves: await generarLlaves() });
  if (!d?.llaves?.publica || !d.llaves.privada || !Array.isArray(d.envios) || d.envios.length > 300) return json({ ok: false }, 400);
  const sitio = new URL(req.url).origin, firmas = {}, muertas = [];
  let enviados = 0, fallidos = 0;
  await Promise.all(d.envios.map(async e => {
    try {
      if (!servicioValido(e.endpoint)) { muertas.push(e.endpoint); return; }
      const origen = new URL(e.endpoint).origin;
      const Authorization = await (firmas[origen] ??= firmar(origen, sitio, d.llaves));
      const body = await cifrar(JSON.stringify({ titulo: e.titulo, cuerpo: e.cuerpo, ver: e.ver, tag: e.tag }), e.p256dh, e.auth);
      const r = await fetch(e.endpoint, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(6000),
        headers: { Authorization, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high' } });
      if (r.ok) enviados++;
      else { fallidos++; if (r.status === 404 || r.status === 410) muertas.push(e.endpoint); } // desinstaló la app o apagó los avisos
    } catch { fallidos++; }
  }));
  return json({ ok: true, enviados, fallidos, muertas });
}

export const config = { path: '/api/avisos', rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] } };
