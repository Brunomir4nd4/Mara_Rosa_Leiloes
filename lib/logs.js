// Registro de eventos do sistema (auditoria, segurança e erros) — visto só pelo TI no painel de Infra.
// - Fica na coleção "logs" e se apaga sozinho depois de 90 dias (índice TTL).
// - Nunca grava senha, token, cookie nem conteúdo de mensagem: só o que aconteceu, quem fez e de onde.
// - Gravar log nunca derruba a operação principal: qualquer falha aqui é ignorada.
import { getDb } from "./mongodb";

export const LOG_TTL_DAYS = 90;
export const LOG_LEVELS = ["info", "warn", "error"];

// Categorias (prefixo do tipo) usadas no filtro do painel
export const LOG_CATEGORIES = {
  auth: "Login e sessões",
  user: "Usuários",
  farm: "Fazendas",
  entry: "Desembarque",
  lot: "Lotes",
  pista: "Pista",
  pickup: "Retirada",
  refugo: "Refugos",
  media: "Arquivos",
  chat: "Chat",
  system: "Sistema e erros",
};

let setup;
async function col() {
  const c = (await getDb()).collection("logs");
  setup ??= Promise.all([
    c.createIndex({ at: 1 }, { expireAfterSeconds: LOG_TTL_DAYS * 86400 }),
    c.createIndex({ type: 1, at: -1 }),
    c.createIndex({ level: 1, at: -1 }),
  ]).catch((e) => { setup = undefined; throw e; });
  await setup;
  return c;
}

const clip = (v, n) => (typeof v === "string" ? v.slice(0, n) : v);
const ipOf = (request) => request?.headers?.get?.("x-real-ip") || request?.headers?.get?.("x-forwarded-for")?.split(",")[0].trim() || null;

// Eventos que um script em loop poderia repetir sem fim: grava no máximo 1 por minuto por (tipo, usuário/IP).
// As repetições suprimidas entram como "repeated" no próximo evento gravado. (Por servidor; suficiente contra loop.)
const THROTTLED = new Set(["auth.forbidden", "auth.login_failed", "auth.login_blocked", "auth.signup_blocked", "user.signup_duplicate"]);
const throttle = new Map(); // chave → { until, skipped }
function throttled(type, user, request) {
  if (!THROTTLED.has(type)) return { skip: false, repeated: 0 };
  const key = `${type}|${user?.id ?? ""}|${ipOf(request) ?? ""}`;
  const now = Date.now();
  const t = throttle.get(key);
  if (t && t.until > now) { t.skipped++; return { skip: true }; }
  const repeated = t?.skipped ?? 0;
  throttle.set(key, { until: now + 60_000, skipped: 0 });
  if (throttle.size > 5000) for (const [k, v] of throttle) if (v.until < now) throttle.delete(k);
  return { skip: false, repeated };
}

// logEvent({ type: "auth.login", message, level?, user?, request?, meta? })
// user: { id, name, role } (o usuário que fez a ação). meta: dados extras pequenos (ids, números).
export async function logEvent({ type, message, level = "info", user = null, request = null, meta = null }) {
  try {
    const th = throttled(type, user, request);
    if (th.skip) return;
    if (th.repeated) meta = { ...(meta ?? {}), repeated: th.repeated };
    const doc = {
      at: new Date(),
      level: LOG_LEVELS.includes(level) ? level : "info",
      type: clip(String(type || "system.event"), 60),
      message: clip(String(message || ""), 500),
      user: user ? { id: user.id ?? null, name: clip(user.system ? "Conta do sistema" : user.name ?? null, 80), role: user.role ?? null } : null,
      ip: ipOf(request),
      ua: clip(request?.headers?.get?.("user-agent") || null, 160),
      path: request?.url ? clip(new URL(request.url).pathname, 160) : null,
      method: request?.method ?? null,
      meta: meta && typeof meta === "object" ? JSON.parse(JSON.stringify(meta, (k, v) => (typeof v === "string" ? v.slice(0, 200) : v))) : null,
    };
    await (await col()).insertOne(doc);
  } catch (e) {
    console.error("Falha ao gravar log:", e.message);
  }
}

// Atalho para erro inesperado do servidor (stack curta, sem dados do usuário)
export function logError(err, { request = null, where = null } = {}) {
  return logEvent({
    type: "system.error", level: "error", request,
    message: `${where ? `${where}: ` : ""}${err?.message ?? String(err)}`,
    meta: { stack: String(err?.stack ?? "").split("\n").slice(0, 6).join("\n") },
  });
}

// Lista para o painel: filtros por nível, categoria, texto e período; paginação por data (before)
export async function listLogs({ level, category, q, from, to, before, limit = 100 } = {}) {
  const c = await col();
  const filter = {};
  if (LOG_LEVELS.includes(level)) filter.level = level;
  if (category && LOG_CATEGORIES[category]) filter.type = { $regex: `^${category}\\.` };
  const at = {};
  if (from) at.$gte = new Date(from);
  if (to) at.$lte = new Date(to);
  if (before) at.$lt = new Date(before);
  if (Object.keys(at).length) filter.at = at;
  if (q) {
    const rx = { $regex: String(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 80), $options: "i" };
    filter.$or = [{ message: rx }, { "user.name": rx }, { ip: rx }, { type: rx }];
  }
  const docs = await c.find(filter).sort({ at: -1 }).limit(Math.min(Number(limit) || 100, 300)).toArray();
  return docs.map(({ _id, ...d }) => ({ id: _id.toString(), ...d, at: d.at.toISOString() }));
}

// Contagens para as métricas: por nível nas últimas 24 h e eventos por hora
export async function logStats() {
  const c = await col();
  const since = new Date(Date.now() - 864e5);
  const [byLevel, byHour, byType, total] = await Promise.all([
    c.aggregate([{ $match: { at: { $gte: since } } }, { $group: { _id: "$level", n: { $sum: 1 } } }]).toArray(),
    c.aggregate([
      { $match: { at: { $gte: since } } },
      { $group: { _id: { $dateTrunc: { date: "$at", unit: "hour" } }, n: { $sum: 1 }, err: { $sum: { $cond: [{ $eq: ["$level", "error"] }, 1, 0] } }, warn: { $sum: { $cond: [{ $eq: ["$level", "warn"] }, 1, 0] } } } },
      { $sort: { _id: 1 } },
    ]).toArray(),
    c.aggregate([{ $match: { at: { $gte: since } } }, { $group: { _id: "$type", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 8 }]).toArray(),
    c.estimatedDocumentCount(),
  ]);
  return {
    total,
    last24h: Object.fromEntries(LOG_LEVELS.map((l) => [l, byLevel.find((x) => x._id === l)?.n ?? 0])),
    hourly: byHour.map((h) => ({ hour: h._id.toISOString(), n: h.n, error: h.err, warn: h.warn })),
    topTypes: byType.map((t) => ({ type: t._id, n: t.n })),
  };
}
