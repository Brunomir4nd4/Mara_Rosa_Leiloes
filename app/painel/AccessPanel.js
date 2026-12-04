"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { maskPhone } from "../../lib/phone";
import Icon from "../_ui/Icon";
import { useConfirm } from "./confirm";

// Cadastros e acessos (só TI): clientes que se cadastraram pelo site e quem está usando o sistema agora.
const TZ = "America/Sao_Paulo";
const fmtN = (n) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));
const dateTime = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const dateOnly = (iso) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: TZ }) : "—");
function ago(iso, now = Date.now()) {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "agora há pouco";
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  return dateTime(iso);
}
const waLink = (phone) => (phone ? `https://wa.me/55${String(phone).replace(/\D/g, "")}` : null);
const norm = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const FILTERS = [
  ["ALL", "Todos"],
  ["ONLINE", "Acessando agora"],
  ["NEVER", "Nunca acessaram"],
  ["INACTIVE", "Inativos"],
];
const matchFilter = (c, f) =>
  f === "ALL" || (f === "ONLINE" && c.online) || (f === "NEVER" && !c.lastLoginAt) || (f === "INACTIVE" && !c.active);

// navegador resumido a partir do user-agent (só para dar contexto ao TI)
function device(ua) {
  if (!ua) return null;
  const mobile = /Mobi|Android|iPhone|iPad/i.test(ua);
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : null;
  return [b, mobile ? "celular" : "computador"].filter(Boolean).join(" · ");
}

export default function AccessPanel({ api, push }) {
  const confirm = useConfirm();
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [auto, setAuto] = useState(true);
  const [busy, setBusy] = useState({}); // id do cliente → ação em andamento
  const apiRef = useRef(api);
  apiRef.current = api;

  const load = useCallback(() => {
    apiRef.current("/api/admin/access").then((d) => { setData(d); setErr(""); }).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => { load(); }, [load]);
  // atualização automática a cada 30 s
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [auto, load]);

  const clients = data?.clients ?? [];
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k]) => [k, clients.filter((c) => matchFilter(c, k)).length])), [clients]);
  const shown = useMemo(() => {
    const term = norm(q.trim());
    const digits = q.replace(/\D/g, "");
    return clients.filter((c) => matchFilter(c, filter) && (!term
      || norm(c.name).includes(term) || norm(c.email).includes(term)
      || (digits.length >= 3 && (c.cpf.replace(/\D/g, "").includes(digits) || String(c.phone ?? "").includes(digits)))));
  }, [clients, filter, q]);

  async function act(c, action) {
    const ask = {
      deactivate: { title: `Desativar ${c.name}?`, message: "A pessoa sai do site na hora e não consegue mais entrar até ser reativada.", confirmLabel: "Desativar" },
      end_sessions: { tone: "warn", title: `Encerrar as sessões de ${c.name}?`, message: "A pessoa precisa entrar de novo com CPF e senha.", confirmLabel: "Encerrar sessões" },
      delete: { title: `Excluir o cadastro de ${c.name}?`, message: "O CPF fica livre de novo (para o dono verdadeiro se cadastrar ou para a equipe criar um usuário). Isso não pode ser desfeito.", confirmLabel: "Excluir cadastro" },
    }[action];
    if (ask && !(await confirm(ask))) return;
    setBusy((b) => ({ ...b, [c.id]: action }));
    try {
      const r = await apiRef.current(`/api/admin/access/${c.id}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }),
      });
      setData((d) => d && ({
        ...d,
        clients: r.deleted ? d.clients.filter((x) => x.id !== c.id) : d.clients.map((x) => (x.id === c.id ? { ...x, active: r.active, ...(r.sessions === 0 ? { sessions: 0, online: false } : {}) } : x)),
        online: r.sessions === 0 ? d.online.filter((o) => o.id !== c.id) : d.online,
      }));
      push?.({
        deactivate: { type: "info", title: "Cliente desativado", message: `${c.name} não consegue mais entrar. As sessões abertas foram encerradas.` },
        activate: { title: "Cliente reativado", message: `${c.name} já pode entrar de novo com CPF e senha.` },
        end_sessions: { type: "info", title: "Sessões encerradas", message: `${c.name} precisa entrar de novo.` },
        delete: { type: "info", title: "Cadastro excluído", message: `O CPF de ${c.name} está livre de novo.` },
      }[action]);
      load();
    } catch (e) {
      push?.({ type: "error", title: "Não foi possível concluir", message: e.message });
    } finally {
      setBusy((b) => { const n = { ...b }; delete n[c.id]; return n; });
    }
  }

  const k = data?.kpis;
  const now = data ? new Date(data.at).getTime() : Date.now();
  const win = data?.onlineWindowMin ?? 5;

  return (
    <div className="acc">
      <div className="acc-top">
        <p className="acc-note"><Icon name="lock" size={14} /> Área restrita ao TI. Mostra quem se cadastrou pelo site e quem está usando o sistema. Os dados pessoais aqui são protegidos pela LGPD: use só para atendimento.</p>
        <label className="acc-auto"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Atualizar a cada 30 s</label>
        <button type="button" className="acc-btn" onClick={load}>Atualizar agora</button>
      </div>

      {err && <div className="vbox" role="alert"><span className="vbox-ico" aria-hidden="true">!</span><div><strong>Não foi possível carregar</strong><p>{err}</p></div></div>}
      {!data && !err && <div className="acc-skel" aria-label="Carregando"><i /><i /><i /><i /></div>}

      {data && (
        <>
          <dl className="kpis acc-kpis">
            <div className="kpi" style={{ "--i": 0 }}><dt>Clientes cadastrados</dt><dd>{fmtN(k.clients)}</dd><p>{fmtN(k.activeClients)} {k.activeClients === 1 ? "ativo" : "ativos"}</p></div>
            <div className="kpi t-info" style={{ "--i": 1 }}><dt>Novos em 7 dias</dt><dd>{fmtN(k.newClients7d)}</dd><p>cadastros pelo site</p></div>
            <div className="kpi hl" style={{ "--i": 2 }}><dt>Acessando agora</dt><dd>{fmtN(k.onlineNow)}</dd><p>{fmtN(k.onlineClients)} {k.onlineClients === 1 ? "cliente" : "clientes"} · {fmtN(k.onlineNow - k.onlineClients)} da equipe</p></div>
            <div className="kpi" style={{ "--i": 3 }}><dt>Logins hoje</dt><dd>{fmtN(k.loginsToday)}</dd><p>{fmtN(k.sessions)} {k.sessions === 1 ? "sessão aberta" : "sessões abertas"}</p></div>
          </dl>
          <p className="acc-hint">
            <Icon name="info" size={14} />
            <span><b>Acessando agora</b> = sessão aberta com atividade nos últimos {win} minutos. O painel conta a cada uso; o catálogo avisa a cada 2 min enquanto está aberto na tela. Quem fecha a página sai da lista em até {win} min.</span>
          </p>

          {/* ===== Clientes ===== */}
          <section className="acc-sec">
            <div className="acc-head">
              <h3>Clientes cadastrados pelo site</h3>
              <label className="acc-search">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" /></svg>
                <input type="search" placeholder="Buscar por nome, CPF, telefone ou e-mail" aria-label="Buscar cliente"
                  value={q} onChange={(e) => setQ(e.target.value)} />
                {q && <button type="button" className="acc-search-x" onClick={() => setQ("")} aria-label="Limpar busca">×</button>}
              </label>
            </div>
            <div className="chips-row acc-chips" role="group" aria-label="Filtrar clientes">
              {FILTERS.map(([key, label]) => (
                <button key={key} type="button" className={`chip${filter === key ? " on" : ""}`} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                  {label} <em>{counts[key]}</em>
                </button>
              ))}
            </div>

            {clients.length === 0 ? (
              <div className="empty-card"><strong>Nenhum cliente cadastrado ainda</strong><p>Quando alguém criar a conta em /cadastro, aparece aqui.</p></div>
            ) : shown.length === 0 ? (
              <div className="empty-card"><strong>Nenhum cliente encontrado</strong><p>Troque o filtro ou a busca.</p></div>
            ) : (
              <ul className="acc-list" aria-label="Clientes">
                <li className="acc-row acc-th" aria-hidden="true">
                  <span>Cliente</span><span>Contato</span><span>Cadastro</span><span>Último acesso</span><span>Acessos</span><span>Situação</span><span className="acc-th-act">Ações</span>
                </li>
                {shown.map((c) => {
                  const b = busy[c.id];
                  return (
                    <li key={c.id} className={`acc-row${c.active ? "" : " off"}`}>
                      <div className="acc-who">
                        <strong>
                          <span className="acc-name">{c.name}</span>
                          {c.online && <em className="acc-live" title="Acessando agora">online</em>}
                          {!c.active && <em className="acc-off-tag">inativo</em>}
                        </strong>
                        <span className="mono">CPF {c.cpf}</span>
                        <small className="acc-since">Cadastro em {dateOnly(c.createdAt)}</small>
                      </div>
                      <div className="acc-contact">
                        {c.phone ? (
                          <a href={waLink(c.phone)} target="_blank" rel="noopener noreferrer" className="acc-wa" aria-label={`Abrir WhatsApp de ${c.name}: ${maskPhone(c.phone)}`}>
                            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3zm4.6 12.6c-.2.6-1.1 1.1-1.6 1.2-.4.1-1 .1-1.6-.1-.4-.1-.9-.3-1.5-.6-2.6-1.1-4.3-3.8-4.5-4-.1-.2-1-1.4-1-2.6s.6-1.8.9-2.1c.2-.2.5-.3.6-.3h.5c.1 0 .4 0 .6.4l.8 1.9c.1.1.1.3 0 .5l-.3.5-.4.4c-.1.1-.3.3-.1.6.2.3.7 1.2 1.6 1.9 1.1.9 2 1.2 2.3 1.4.3.1.5.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.8.9c.3.1.4.2.5.3.1.1.1.7-.1 1.3z" /></svg>
                            {maskPhone(c.phone)}
                          </a>
                        ) : <span className="acc-mut">Sem telefone</span>}
                        {c.email ? <a href={`mailto:${c.email}`} className="acc-mail">{c.email}</a> : <span className="acc-mut">Sem e-mail</span>}
                      </div>
                      <div className="acc-cell" data-label="Cadastro">{dateOnly(c.createdAt)}</div>
                      <div className="acc-cell" data-label="Último acesso">
                        {c.lastLoginAt ? (
                          <>
                            <span title={dateTime(c.lastLoginAt)}>{dateTime(c.lastLoginAt)}</span>
                            <small className="mono">{c.lastLoginIp ? `IP ${c.lastLoginIp}` : ""}</small>
                          </>
                        ) : <span className="acc-mut">Nunca acessou</span>}
                      </div>
                      <div className="acc-cell" data-label="Acessos">
                        <b>{fmtN(c.loginCount)}</b>
                        <small>{c.sessions ? `${c.sessions} ${c.sessions === 1 ? "sessão aberta" : "sessões abertas"}` : "sem sessão aberta"}</small>
                      </div>
                      <div className="acc-cell" data-label="Situação">
                        <span className={`usr-st${c.active ? " on" : ""}`}>{c.active ? "Ativo" : "Inativo"}</span>
                      </div>
                      <div className="acc-act">
                        <button type="button" className="mini" disabled={Boolean(b) || !c.sessions} onClick={() => act(c, "end_sessions")}
                          title={c.sessions ? "Desconecta a pessoa de todos os aparelhos" : "Nenhuma sessão aberta"}>
                          {b === "end_sessions" ? "Encerrando…" : "Encerrar sessões"}
                        </button>
                        <button type="button" className={`mini${c.active ? " danger" : " pri"}`} disabled={Boolean(b)} onClick={() => act(c, c.active ? "deactivate" : "activate")}>
                          {b === "deactivate" ? "Desativando…" : b === "activate" ? "Reativando…" : c.active ? "Desativar" : "Reativar"}
                        </button>
                        <button type="button" className="mini danger" disabled={Boolean(b)} onClick={() => act(c, "delete")}
                          title="Apaga o cadastro e libera o CPF (ex.: alguém usou o CPF de outra pessoa)">
                          {b === "delete" ? "Excluindo…" : "Excluir"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* ===== Quem está acessando agora ===== */}
          <section className="acc-sec">
            <div className="acc-head">
              <h3>Quem está acessando agora <em className="acc-count">{data.online.length}</em></h3>
              <span className="acc-mut">Equipe e clientes · atividade nos últimos {win} min</span>
            </div>
            {data.online.length === 0 ? (
              <div className="empty-card"><strong>Ninguém acessando agora</strong><p>Além de você, ninguém usou o sistema nos últimos {win} minutos.</p></div>
            ) : (
              <ul className="acc-online">
                {data.online.map((o) => (
                  <li key={o.id}>
                    <span className="acc-dot" aria-hidden="true" />
                    <div className="acc-who">
                      <strong>{o.name}</strong>
                      <span>{device(o.ua) ?? "Navegador não identificado"}{o.sessions > 1 ? ` · ${o.sessions} sessões` : ""}</span>
                    </div>
                    <span className={`role-tag r-${o.role.toLowerCase()}`}>{o.roleLabel}</span>
                    <span className="acc-cell" data-label="Último uso">{ago(o.lastSeenAt, now)}</span>
                    <span className="acc-cell mono" data-label="IP">{o.ip ?? "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
