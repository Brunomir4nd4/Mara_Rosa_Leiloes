// Sessão do painel: token assinado com HMAC-SHA256 guardado em cookie httpOnly.
// Usa só Web Crypto, então funciona tanto no middleware (edge) quanto nas rotas (Node).
export const SESSION_COOKIE = "mr_session";
export const SESSION_MAX_AGE = 60 * 60 * 8; // 8 horas sem uso (renovada enquanto a pessoa usa o painel — lib/auth.js)

// Sessões de cliente têm o id começando com "c." — o middleware (edge, sem banco) usa isso só como dica
// para mandar o cliente ao catálogo em vez do painel. A permissão de verdade é sempre a função lida do banco.
export const CLIENT_SID_PREFIX = "c.";
export const isClientSid = (sid) => typeof sid === "string" && sid.startsWith(CLIENT_SID_PREFIX);

// Opções do cookie da sessão (login e renovação usam as mesmas)
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: SESSION_MAX_AGE,
};

const enc = new TextEncoder();

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(str) {
  const s = atob(str.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function hmacKey() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET ausente ou curto (mínimo 32 caracteres). Configure no .env.local.");
  }
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

// O token não carrega o CPF (LGPD): só o id da sessão (registrada no banco, lib/auth.js) e a validade.
// O middleware confere só a assinatura (rápido); as rotas e páginas com dados conferem a sessão no banco.
export async function createSessionToken(sid) {
  const payload = b64url(enc.encode(JSON.stringify({ sid, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(payload)));
  return `${payload}.${b64url(sig)}`;
}

export async function verifySessionToken(token) {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(), fromB64url(sig), enc.encode(payload));
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!data.exp || data.exp < Date.now() / 1000) return null;
    return data;
  } catch {
    return null;
  }
}


