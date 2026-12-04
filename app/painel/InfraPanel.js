"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Icon from "../_ui/Icon";
import Select from "../_ui/Select";

// Infra e logs (só TI): saúde do sistema, métricas de uso, armazenamento, segurança e o registro de eventos.
const TZ = "America/Sao_Paulo";
const fmt = (n) => (n == null ? "—" : Number(n).toLocaleString("pt-BR"));
const bytes = (b) => {
  if (b == null) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0, v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: v < 10 && i ? 1 : 0 })} ${u[i]}`;
};
const dur = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}min` : `${m}min`;
};
const when = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const hourLabel = (iso) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

const CATEGORIES = [
  ["", "Todas as categorias"], ["auth", "Login e sessões"], ["user", "Usuários"], ["farm", "Fazendas"], ["entry", "Desembarque"],
  ["lot", "Lotes"], ["pista", "Pista"], ["pickup", "Retirada"], ["refugo", "Refugos"], ["media", "Arquivos"], ["chat", "Chat"], ["system", "Sistema e erros"],
];
const LEVELS = { info: "Info", warn: "Alerta", error: "Erro" };
const STORAGE_KIND = { chat: "Chat", desembarque: "Desembarque (refugos)", lote: "Vídeos dos lotes", avatar: "Fotos de perfil" };

// Eventos por hora (últimas 24 h): barras empilhadas info / alerta / erro, com dica ao passar o mouse
function HourlyChart({ hourly }) {
  const [tip, setTip] = useState(null);
  // completa as 24 horas (horas sem evento = 0)
  const byHour = new Map(hourly.map((h) => [new Date(h.hour).getTime(), h]));
  const end = new Date(); end.setMinutes(0, 0, 0);
  const hours = Array.from({ length: 24 }, (_, i) => {
    const t = end.getTime() - (23 - i) * 3600e3;
    const h = byHour.get(t) ?? { n: 0, error: 0, warn: 0 };
    return { t, info: h.n - h.error - h.warn, warn: h.warn, error: h.error, n: h.n };
  });
  const max = Math.max(1, ...hours.map((h) => h.n));
  const total = hours.reduce((s, h) => s + h.n, 0);
  return (
    <figure className="inf-chart">
      <figcaption>
        <strong>Eventos por hora · últimas 24 h</strong>
        <span className="inf-legend">
          <i className="lg-info" />Info <i className="lg-warn" />Alerta <i className="lg-error" />Erro
        </span>
      </figcaption>
      <div className="inf-bars" role="img" aria-label={`${total} eventos nas últimas 24 horas`} onMouseLeave={() => setTip(null)}>
        <span className="inf-max" aria-hidden="true">{max}</span>
        {hours.map((h, i) => (
          <div key={h.t} className="inf-col" onMouseEnter={() => setTip(i)} onFocus={() => setTip(i)} tabIndex={0}
            aria-label={`${hourLabel(new Date(h.t).toISOString())}: ${h.n} eventos`}>
            <div className="inf-stack" style={{ height: `${(h.n / max) * 100}%` }}>
              {h.error > 0 && <span className="s-error" style={{ flexGrow: h.error }} />}
              {h.warn > 0 && <span className="s-warn" style={{ flexGrow: h.warn }} />}
              {h.info > 0 && <span className="s-info" style={{ flexGrow: h.info }} />}
            </div>
            {tip === i && (
              <div className={`inf-tip${i > 17 ? " left" : ""}`} role="tooltip">
                <b>{hourLabel(new Date(h.t).toISOString())}</b>
                <span>{h.n} {h.n === 1 ? "evento" : "eventos"}</span>
                {h.warn > 0 && <span className="t-warn">{h.warn} {h.warn === 1 ? "alerta" : "alertas"}</span>}
                {h.error > 0 && <span className="t-error">{h.error} {h.error === 1 ? "erro" : "erros"}</span>}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="inf-axis" aria-hidden="true">
        {hours.map((h, i) => <span key={h.t}>{i % 6 === 0 || i === 23 ? hourLabel(new Date(h.t).toISOString()) : ""}</span>)}
      </div>
    </figure>
  );
}

export default function InfraPanel({ api }) {
  const [m, setM] = useState(null);
  const [mErr, setMErr] = useState("");
  const [logs, setLogs] = useState(null);
  const [more, setMore] = useState(false);
  const [f, setF] = useState({ level: "", category: "", q: "" });
  const [qText, setQText] = useState("");
  const [auto, setAuto] = useState(true);
  const [open, setOpen] = useState(null); // log aberto (detalhes)
  const apiRef = useRef(api);
  apiRef.current = api;

  const loadMetrics = useCallback(() => {
    apiRef.current("/api/admin/infra").then((d) => { setM(d); setMErr(""); }).catch((e) => setMErr(e.message));
  }, []);

  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const queryRef = useRef(query);
  queryRef.current = query;
  const logsRef = useRef(logs);
  logsRef.current = logs;
  // refresh (atualização automática): junta os eventos novos no topo, sem perder as páginas antigas já carregadas.
  // Se a página nova não encosta nas carregadas (mais de 100 eventos desde a última), recomeça dela:
  // juntar deixaria um buraco no meio da lista.
  const loadLogs = useCallback((append = false, before = null, refresh = false) => {
    const q = new URLSearchParams(query);
    q.set("limit", "100");
    if (before) q.set("before", before);
    return apiRef.current(`/api/admin/logs?${q}`).then((list) => {
      if (queryRef.current !== query) return; // filtro mudou enquanto carregava: resposta velha
      const old = logsRef.current;
      const have = new Set((old ?? []).map((l) => l.id));
      const merge = refresh && !append && old?.length > list.length && list.some((l) => have.has(l.id));
      if (append) setLogs((o) => [...(o ?? []), ...list]);
      else if (merge) setLogs((o) => { const h = new Set(o.map((l) => l.id)); return [...list.filter((l) => !h.has(l.id)), ...o]; });
      else setLogs(list);
      if (!merge) setMore(list.length === 100);
    }).catch((e) => setMErr(e.message));
  }, [query]);

  useEffect(() => { loadMetrics(); }, [loadMetrics]);
  useEffect(() => { loadLogs(); }, [loadLogs]);
  useEffect(() => {
    const t = setTimeout(() => setF((x) => (x.q === qText.trim() ? x : { ...x, q: qText.trim() })), 350);
    return () => clearTimeout(t);
  }, [qText]);
  // atualização automática a cada 15 s (métricas e primeira página do log)
  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => { loadMetrics(); loadLogs(false, null, true); }, 15000);
    return () => clearInterval(t);
  }, [auto, loadMetrics, loadLogs]);

  function exportCsv() {
    const rows = [["Data", "Nível", "Tipo", "Mensagem", "Usuário", "Função", "IP", "Caminho"],
      ...(logs ?? []).map((l) => [when(l.at), LEVELS[l.level], l.type, l.message, l.user?.name ?? "", l.user?.role ?? "", l.ip ?? "", l.path ?? ""])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `logs-mara-rosa-${new Date().toLocaleDateString("sv-SE", { timeZone: TZ })}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const memPct = m ? Math.round((m.app.memory.heapUsed / m.app.memory.heapTotal) * 100) : 0;
  const errors24 = m?.logs.last24h.error ?? 0;

  return (
    <div className="inf">
      <div className="inf-top">
        <p className="inf-note"><Icon name="lock" size={14} /> Área restrita ao TI. Os logs ficam guardados por 90 dias e nunca registram senhas nem conteúdo de mensagens.</p>
        <label className="inf-auto"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Atualizar a cada 15 s</label>
        <button type="button" className="inf-btn" onClick={() => { loadMetrics(); loadLogs(); }}>Atualizar agora</button>
      </div>

      {mErr && <div className="vbox" role="alert"><span className="vbox-ico" aria-hidden="true">!</span><div><strong>Problema ao consultar</strong><p>{mErr}</p></div></div>}
      {!m && !mErr && <div className="inf-skel"><i /><i /><i /><i /></div>}

      {m && (
        <>
          {/* ===== Saúde ===== */}
          <section className="inf-health">
            <div className={`inf-status ${errors24 ? "warn" : "ok"}`}>
              <span className="inf-dot" aria-hidden="true" />
              <div>
                <strong>{errors24 ? `Sistema no ar · ${errors24} ${errors24 === 1 ? "erro" : "erros"} nas últimas 24 h` : "Sistema no ar · sem erros nas últimas 24 h"}</strong>
                <span>Banco respondeu em {m.db.pingMs} ms · atualizado {when(m.at)}</span>
              </div>
            </div>
            <dl className="kpis inf-kpis">
              <div className="kpi" style={{ "--i": 0 }}><dt>Online agora</dt><dd>{fmt(m.security.online)}</dd><p>{fmt(m.security.active24h)} usaram nas últimas 24 h</p></div>
              <div className="kpi" style={{ "--i": 1 }}><dt>Sessões ativas</dt><dd>{fmt(m.security.sessions)}</dd><p>{fmt(m.security.logins)} {m.security.logins === 1 ? "login" : "logins"} em 24 h</p></div>
              <div className={`kpi${m.security.failed + m.security.blocked ? " t-warn" : ""}`} style={{ "--i": 2 }}><dt>Falhas de login (24 h)</dt><dd>{fmt(m.security.failed)}</dd><p>{fmt(m.security.blocked)} {m.security.blocked === 1 ? "bloqueio" : "bloqueios"} · {fmt(m.security.forbidden)} {m.security.forbidden === 1 ? "acesso negado" : "acessos negados"}</p></div>
              <div className={`kpi${errors24 ? " t-warn" : " t-info"}`} style={{ "--i": 3 }}><dt>Erros (24 h)</dt><dd>{fmt(errors24)}</dd><p>{fmt(m.logs.last24h.warn)} {m.logs.last24h.warn === 1 ? "alerta" : "alertas"} · {fmt(m.logs.total)} {m.logs.total === 1 ? "evento guardado" : "eventos guardados"}</p></div>
            </dl>
          </section>

          <HourlyChart hourly={m.logs.hourly} />

          {/* ===== Servidor, banco e armazenamento ===== */}
          <div className="inf-grid">
            <section className="inf-card">
              <h3><Icon name="server" size={14} /> Aplicação</h3>
              <dl className="inf-dl">
                <div><dt>Ambiente</dt><dd>{m.app.env}{m.app.deploy ? ` · ${m.app.deploy}` : ""}</dd></div>
                <div><dt>Servidor</dt><dd>{m.app.host}</dd></div>
                <div><dt>Versões</dt><dd>Node {m.app.node} · Next.js {m.app.next}</dd></div>
                {m.app.commit && <div><dt>Commit</dt><dd className="mono">{m.app.commit}</dd></div>}
                <div><dt>No ar há</dt><dd>{dur(m.app.uptimeSec)}</dd></div>
                <div><dt>Memória</dt><dd>{bytes(m.app.memory.heapUsed)} de {bytes(m.app.memory.heapTotal)} ({memPct}%) · RSS {bytes(m.app.memory.rss)}</dd></div>
                <div className="inf-meter" aria-hidden="true"><i style={{ width: `${memPct}%` }} className={memPct > 85 ? "hot" : ""} /></div>
                <div><dt>Fuso do servidor</dt><dd>{m.app.tz}</dd></div>
              </dl>
            </section>
            <section className="inf-card">
              <h3><Icon name="db" size={14} /> Banco de dados</h3>
              <dl className="inf-dl">
                <div><dt>Status</dt><dd><span className="inf-ok">Conectado</span> · {m.db.pingMs} ms</dd></div>
                <div><dt>Banco</dt><dd className="mono">{m.db.name}{m.db.version ? ` · MongoDB ${m.db.version}` : ""}</dd></div>
                <div><dt>Coleções</dt><dd>{fmt(m.db.collections)} · {fmt(m.db.objects)} documentos</dd></div>
                <div><dt>Dados</dt><dd>{bytes(m.db.dataSize)} · ocupando {bytes(m.db.storageSize)}</dd></div>
                <div><dt>Índices</dt><dd>{bytes(m.db.indexSize)}</dd></div>
              </dl>
            </section>
            <section className="inf-card">
              <h3><Icon name="camera" size={14} /> Arquivos (fotos e vídeos)</h3>
              <p className="inf-big">{bytes(m.storage.bytes)} <small>em {fmt(m.storage.files)} arquivos</small></p>
              {m.storage.byKind.map((s) => (
                <div key={s.kind} className="inf-share">
                  <span>{STORAGE_KIND[s.kind] ?? s.kind}</span><b>{bytes(s.bytes)}</b><small>{fmt(s.n)}</small>
                  <i style={{ width: `${m.storage.bytes ? Math.max(2, (s.bytes / m.storage.bytes) * 100) : 0}%` }} aria-hidden="true" />
                </div>
              ))}
              {m.storage.byKind.length === 0 && <p className="inf-muted">Nenhum arquivo enviado.</p>}
            </section>
            <section className="inf-card">
              <h3><Icon name="info" size={14} /> Uso do sistema</h3>
              <dl className="inf-dl cols">
                <div><dt>Usuários</dt><dd>{fmt(m.counts.users)}</dd></div>
                <div><dt>Fazendas</dt><dd>{fmt(m.counts.farms)}</dd></div>
                <div><dt>Desembarques</dt><dd>{fmt(m.counts.entries)} <small>+{fmt(m.activity.entries)} em 24 h</small></dd></div>
                <div><dt>Lotes vinculados</dt><dd>{fmt(m.counts.lots)}</dd></div>
                <div><dt>Retiradas</dt><dd>{fmt(m.counts.pickups)}</dd></div>
                <div><dt>Resultados de pista</dt><dd>{fmt(m.activity.pista)} <small>em 24 h</small></dd></div>
                <div><dt>Conversas</dt><dd>{fmt(m.counts.chats)}</dd></div>
                <div><dt>Mensagens</dt><dd>{fmt(m.counts.messages)} <small>+{fmt(m.activity.messages)} em 24 h</small></dd></div>
              </dl>
            </section>
            <section className="inf-card">
              <h3><Icon name="lock" size={14} /> Configuração do servidor</h3>
              <ul className="inf-cfg">
                {m.config.map((c) => (
                  <li key={c.key} className={c.ok ? "ok" : c.optional ? "opt" : "bad"}>
                    <span className="inf-cfg-ico" aria-hidden="true">{c.ok ? "✓" : c.optional ? "–" : "!"}</span>
                    <span><b>{c.label}</b><small className="mono">{c.key}</small></span>
                    <em>{c.ok ? "Configurado" : c.optional ? "Padrão" : "Faltando"}</em>
                  </li>
                ))}
              </ul>
              <p className="inf-muted">Só mostramos se cada variável existe; os valores nunca saem do servidor.</p>
            </section>
            <section className="inf-card">
              <h3><Icon name="alert" size={14} /> Mais frequentes (24 h)</h3>
              {m.logs.topTypes.length === 0 ? <p className="inf-muted">Nenhum evento nas últimas 24 h.</p> : (
                <ol className="inf-top-types">
                  {m.logs.topTypes.map((t) => <li key={t.type}><span className="mono">{t.type}</span><b>{fmt(t.n)}</b></li>)}
                </ol>
              )}
            </section>
          </div>
        </>
      )}

      {/* ===== Registro de eventos ===== */}
      <section className="inf-logs">
        <div className="inf-logs-head">
          <h3>Registro de eventos</h3>
          <button type="button" className="inf-btn" onClick={exportCsv} disabled={!logs?.length}>Exportar CSV</button>
        </div>
        <div className="inf-filters">
          <div className="inf-levels" role="group" aria-label="Nível">
            {[["", "Todos"], ["info", "Info"], ["warn", "Alertas"], ["error", "Erros"]].map(([v, l]) => (
              <button key={v} type="button" className={`${f.level === v ? "on" : ""} lv-${v || "all"}`} onClick={() => setF((x) => ({ ...x, level: v }))}>{l}</button>
            ))}
          </div>
          <Select id="inf-cat" value={f.category} onChange={(v) => setF((x) => ({ ...x, category: v }))} ariaLabel="Categoria"
            options={CATEGORIES.map(([value, label]) => ({ value, label }))} />
          <input type="search" className="inf-q" placeholder="Buscar mensagem, usuário ou IP" value={qText} onChange={(e) => setQText(e.target.value)} aria-label="Buscar no registro" />
        </div>
        {!logs ? <div className="inf-skel"><i /><i /></div> : logs.length === 0 ? (
          <div className="empty-card"><strong>Nenhum evento</strong><p>Nada registrado com estes filtros.</p></div>
        ) : (
          <div className="inf-table" role="table" aria-label="Registro de eventos">
            <div className="inf-tr inf-th" role="row">
              <span role="columnheader">Quando</span><span role="columnheader">Nível</span><span role="columnheader">Evento</span><span role="columnheader">Usuário</span><span role="columnheader">IP</span>
            </div>
            {logs.map((l) => (
              <Fragment key={l.id}>
                <button type="button" role="row" className={`inf-tr lv-${l.level}${open === l.id ? " open" : ""}`} onClick={() => setOpen((x) => (x === l.id ? null : l.id))} aria-expanded={open === l.id}>
                  <span role="cell" className="mono">{when(l.at)}</span>
                  <span role="cell"><em className={`inf-lv lv-${l.level}`}>{LEVELS[l.level]}</em></span>
                  <span role="cell" className="inf-msg"><small className="mono">{l.type}</small>{l.message}</span>
                  <span role="cell">{l.user ? <>{l.user.name}<small>{l.user.role}</small></> : "—"}</span>
                  <span role="cell" className="mono">{l.ip ?? "—"}</span>
                </button>
                {open === l.id && (
                  <div className="inf-detail" role="row">
                    <dl>
                      {l.method && <div><dt>Requisição</dt><dd className="mono">{l.method} {l.path}</dd></div>}
                      {l.ua && <div><dt>Navegador</dt><dd>{l.ua}</dd></div>}
                      {l.meta && <div><dt>Detalhes</dt><dd><pre>{JSON.stringify(l.meta, null, 2)}</pre></dd></div>}
                    </dl>
                  </div>
                )}
              </Fragment>
            ))}
          </div>
        )}
        {more && <button type="button" className="inf-more" onClick={() => loadLogs(true, logs.at(-1)?.at)}>Carregar mais antigos</button>}
      </section>
    </div>
  );
}
