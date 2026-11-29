// Métricas e saúde do sistema para o painel de Infra (só TI).
// Nunca devolve valores de segredos: só se cada variável está configurada.
import os from "node:os";
import { getDb } from "./mongodb";
import { logStats } from "./logs";

const startedAt = new Date();
const NEXT_VERSION = "15.5"; // versão principal do Next.js usada no projeto (package.json)

async function safe(fn, fallback = null) {
  try { return await fn(); } catch { return fallback; }
}

export async function infraMetrics() {
  const t0 = performance.now();
  const db = await getDb();
  await db.command({ ping: 1 });
  const pingMs = Math.round((performance.now() - t0) * 10) / 10;

  const now = new Date();
  const day = new Date(now - 864e5);
  const col = (n) => db.collection(n);
  // eventos com limite de gravação guardam as repetições em meta.repeated: soma 1 + repeated
  const sumLogs = (type, since) => safe(async () => (await col("logs").aggregate([
    { $match: { type, at: { $gte: since } } },
    { $group: { _id: null, n: { $sum: { $add: [1, { $ifNull: ["$meta.repeated", 0] }] } } } },
  ]).toArray())[0]?.n ?? 0, 0);
  const count = (n, q = {}) => safe(() => (Object.keys(q).length ? col(n).countDocuments(q) : col(n).estimatedDocumentCount()), 0);

  const [stats, build, counts, storage, security, activity, logs] = await Promise.all([
    safe(() => db.stats()),
    safe(() => db.admin().buildInfo()),
    Promise.all([
      count("users"), count("farms"), count("entries"), count("lots"), count("pickups"),
      count("chats"), count("messages"), count("logs"), count("media.files"),
    ]).then(([users, farms, entries, lots, pickups, chats, messages, logs, files]) => ({ users, farms, entries, lots, pickups, chats, messages, logs, files })),
    safe(() => col("media.files").aggregate([
      { $group: { _id: { $arrayElemAt: [{ $split: ["$filename", "-"] }, 0] }, n: { $sum: 1 }, bytes: { $sum: "$length" } } },
      { $sort: { bytes: -1 } },
    ]).toArray(), []),
    Promise.all([
      count("sessions", { expiresAt: { $gt: now } }),
      sumLogs("auth.login_failed", day),
      sumLogs("auth.login_blocked", day),
      sumLogs("auth.forbidden", day),
      count("logs", { type: "auth.login", at: { $gte: day } }),
      count("chat_presence", { lastSeen: { $gte: new Date(now - 45_000) } }),
      count("chat_presence", { lastSeen: { $gte: day } }),
    ]).then(([sessions, failed, blocked, forbidden, logins, online, active24h]) => ({ sessions, failed, blocked, forbidden, logins, online, active24h })),
    Promise.all([
      count("entries", { createdAt: { $gte: day } }),
      count("messages", { createdAt: { $gte: day } }),
      count("logs", { type: "pista.result", at: { $gte: day } }),
      count("pickups", { createdAt: { $gte: day } }),
    ]).then(([entries, messages, pista, pickups]) => ({ entries, messages, pista, pickups })),
    safe(() => logStats(), { total: 0, last24h: { info: 0, warn: 0, error: 0 }, hourly: [], topTypes: [] }),
  ]);

  const mem = process.memoryUsage();
  const env = process.env;
  return {
    at: now.toISOString(),
    app: {
      node: process.version, next: NEXT_VERSION, env: env.NODE_ENV ?? "—",
      host: env.VERCEL ? `Vercel${env.VERCEL_REGION ? ` · ${env.VERCEL_REGION}` : ""}` : `${os.hostname()} · ${os.platform()}`,
      deploy: env.VERCEL_ENV ?? null, commit: env.VERCEL_GIT_COMMIT_SHA ? env.VERCEL_GIT_COMMIT_SHA.slice(0, 7) : null,
      startedAt: startedAt.toISOString(), uptimeSec: Math.round(process.uptime()),
      memory: { rss: mem.rss, heapUsed: mem.heapUsed, heapTotal: mem.heapTotal },
      cpus: os.cpus()?.length ?? null, load: os.loadavg?.()[0] ?? null, tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
    db: {
      ok: true, pingMs, name: db.databaseName, version: build?.version ?? null,
      collections: stats?.collections ?? null, objects: stats?.objects ?? null,
      dataSize: stats?.dataSize ?? null, storageSize: stats?.storageSize ?? null, indexSize: stats?.indexSize ?? null,
    },
    counts,
    storage: {
      files: storage.reduce((t, s) => t + s.n, 0), bytes: storage.reduce((t, s) => t + s.bytes, 0),
      byKind: storage.map((s) => ({ kind: s._id, n: s.n, bytes: s.bytes })),
    },
    security,
    activity,
    config: [
      { key: "MONGODB_URI", label: "Conexão com o banco", ok: Boolean(env.MONGODB_URI) },
      { key: "MONGODB_DB", label: "Nome do banco", ok: Boolean(env.MONGODB_DB), optional: true },
      { key: "AUTH_SECRET", label: "Chave das sessões", ok: Boolean(env.AUTH_SECRET) && env.AUTH_SECRET.length >= 32 },
      { key: "ADMIN_ACCOUNTS", label: "Contas do sistema", ok: Boolean(env.ADMIN_ACCOUNTS) },
      { key: "BLOB_READ_WRITE_TOKEN", label: "Envio de vídeos (Vercel Blob)", ok: Boolean(env.BLOB_READ_WRITE_TOKEN), optional: true },
    ],
    logs,
  };
}
