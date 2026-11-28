import { json, requireUser, serverError } from "../../../../lib/api";
import { ONLINE_WINDOW_MS, listActiveSessions } from "../../../../lib/auth";
import { formatCpf } from "../../../../lib/cpf";
import { getDb } from "../../../../lib/mongodb";
import { CLIENT_ROLE, ROLE_INFO, TI_ONLY } from "../../../../lib/roles";
import { listClients, usersByCpf } from "../../../../lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Início do dia em Brasília (UTC-3, sem horário de verão desde 2019)
function startOfTodayBR(now = Date.now()) {
  const BR = 3 * 3600e3;
  const d = new Date(now - BR);
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() + BR);
}

const seenAt = (s) => s.lastSeenAt ?? s.createdAt;
const iso = (d) => (d ? new Date(d).toISOString() : null);

// Cadastros e acessos (só TI): clientes que se cadastraram pelo site e quem está usando o sistema agora.
export async function GET(request) {
  const { denied } = await requireUser(request, TI_ONLY);
  if (denied) return denied;
  try {
    const now = Date.now();
    const onlineSince = now - ONLINE_WINDOW_MS;
    const [clients, sessions, loginsToday] = await Promise.all([
      listClients(),
      listActiveSessions(),
      getDb().then((db) => db.collection("logs").countDocuments({ type: "auth.login", at: { $gte: startOfTodayBR(now) } })),
    ]);

    // sessões ativas por CPF: quantas, última atividade e o IP da mais recente
    const byCpf = new Map();
    for (const s of sessions) {
      const g = byCpf.get(s.cpf) ?? { sessions: 0, lastSeen: null, ip: null, ua: null };
      g.sessions++;
      const t = seenAt(s);
      if (t && (!g.lastSeen || t > g.lastSeen)) Object.assign(g, { lastSeen: t, ip: s.ip ?? g.ip, ua: s.ua ?? g.ua });
      byCpf.set(s.cpf, g);
    }
    const isOnline = (g) => Boolean(g?.lastSeen && g.lastSeen.getTime() >= onlineSince);

    const clientRows = clients.map((c) => {
      const g = byCpf.get(c.cpf);
      return {
        id: c.id, name: c.name, cpf: formatCpf(c.cpf), phone: c.phone ?? null, email: c.email ?? null,
        active: Boolean(c.active), createdAt: iso(c.createdAt), consentAt: iso(c.consentAt),
        lastLoginAt: iso(c.lastLoginAt), lastLoginIp: c.lastLoginIp ?? null, loginCount: c.loginCount ?? 0,
        sessions: g?.sessions ?? 0, lastSeenAt: iso(g?.lastSeen), online: isOnline(g),
      };
    });

    // quem está acessando agora: todos (equipe + clientes) com sessão usada recentemente
    const onlineCpfs = [...byCpf.entries()].filter(([, g]) => isOnline(g)).map(([cpf]) => cpf);
    const who = await usersByCpf(onlineCpfs);
    const online = onlineCpfs
      .map((cpf) => {
        const g = byCpf.get(cpf);
        const u = who.get(cpf);
        if (!u) return null; // CPF sem usuário (ex.: removido) — a sessão não vale mais mesmo
        return {
          id: u.id, name: u.name, role: u.role, roleLabel: ROLE_INFO[u.role]?.label ?? u.role, system: Boolean(u.system),
          lastSeenAt: iso(g.lastSeen), ip: g.ip, ua: g.ua, sessions: g.sessions,
        };
      })
      .filter(Boolean)
      .sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : -1));

    const weekAgo = now - 7 * 864e5;
    return json({
      at: new Date(now).toISOString(),
      onlineWindowMin: Math.round(ONLINE_WINDOW_MS / 60000),
      kpis: {
        clients: clients.length,
        activeClients: clients.filter((c) => c.active).length,
        newClients7d: clients.filter((c) => c.createdAt && new Date(c.createdAt).getTime() >= weekAgo).length,
        onlineNow: online.length,
        onlineClients: online.filter((o) => o.role === CLIENT_ROLE).length,
        loginsToday,
        sessions: sessions.length,
      },
      clients: clientRows,
      online,
    });
  } catch (e) {
    return serverError(e);
  }
}
