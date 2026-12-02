"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Select from "../_ui/Select";
import DatePicker from "../_ui/DatePicker";
import Icon from "../_ui/Icon";
import { STATUS_INFO, brl, channelLabel } from "../../lib/pista";
import { label } from "../../lib/catalog";
import { fmtDay, lotsLabel, salesQuery } from "../../lib/sales";

// Aba "Vendas": resultado dos leilões (vem da Pista) com filtros por data, fazenda, comprador, raça e situação.
// "Visualizar" e "Exportar PDF" abrem o relatório no mesmo padrão visual do relatório de pista.
const pad = (n) => String(n).padStart(2, "0");
const fmt = (n) => Number(n || 0).toLocaleString("pt-BR");
const EMPTY = { from: "", to: "", auction: "", farm: "", buyer: "", breed: "", status: "ARREMATADO" };
const TZ = "America/Sao_Paulo";
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: TZ });
const shift = (days) => new Date(Date.now() - days * 864e5).toLocaleDateString("sv-SE", { timeZone: TZ });

const PERIODS = [
  { id: "all", label: "Tudo", get: () => ({ from: "", to: "" }) },
  { id: "today", label: "Hoje", get: () => ({ from: today(), to: today() }) },
  { id: "7", label: "7 dias", get: () => ({ from: shift(6), to: today() }) },
  { id: "30", label: "30 dias", get: () => ({ from: shift(29), to: today() }) },
  { id: "year", label: "Este ano", get: () => ({ from: `${today().slice(0, 4)}-01-01`, to: today() }) },
];

// Quadro de barras: total vendido por grupo (vendedor, canal…)
function GroupBars({ title, groups }) {
  const max = Math.max(1, ...groups.map((g) => g.total));
  return (
    <section className="sl-card">
      <h2>{title}</h2>
      {groups.map((g) => (
        <div key={g.key} className="sl-bar">
          <div><b>{g.key}</b><small>{g.lots.length} {g.lots.length === 1 ? "lote" : "lotes"} · {fmt(g.heads)} cab.</small></div>
          <strong>{brl(g.total)}</strong>
          <i style={{ width: `${Math.max(3, (g.total / max) * 100)}%` }} aria-hidden="true" />
        </div>
      ))}
    </section>
  );
}

export default function SalesBoard({ api }) {
  const [f, setF] = useState(EMPTY);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const query = salesQuery(f);
  const apiRef = useRef(api);
  apiRef.current = api;
  useEffect(() => {
    let alive = true;
    setLoading(true);
    apiRef.current(`/api/admin/sales${query ? `?${query}` : ""}`)
      .then((d) => { if (alive) { setData(d); setError(""); } })
      .catch((e) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [query]);

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const period = PERIODS.find((p) => { const v = p.get(); return v.from === f.from && v.to === f.to; })?.id ?? "custom";
  const active = [f.from || f.to, f.auction, f.farm, f.buyer, f.breed, f.status !== "ARREMATADO"].filter(Boolean).length;
  const open = (pdf) => window.open(`/painel/vendas?${query}${pdf ? `${query ? "&" : ""}pdf=1` : ""}`, "_blank", "noopener");

  const t = data?.totals;
  const o = data?.options;
  const showAll = f.status === "TODOS";
  const maxBuyer = useMemo(() => Math.max(1, ...(data?.byBuyer ?? []).map((b) => b.total)), [data]);
  // mais de um dia no filtro: os lotes aparecem com o dia (cada leilão tem os seus lotes 1..N)
  const multiDay = (data?.auctionsInReport ?? data?.byDay?.length ?? 0) > 1;

  return (
    <div className="sl">
      {/* ===== Filtros ===== */}
      <section className="sl-filters" aria-label="Filtros do relatório">
        <div className="sl-periods" role="group" aria-label="Período">
          {PERIODS.map((p) => (
            <button key={p.id} type="button" className={period === p.id ? "on" : ""} onClick={() => set(p.get())}>{p.label}</button>
          ))}
        </div>
        <div className="sl-grid">
          <div className="sl-field">
            <span>De</span>
            <DatePicker id="sl-from" value={f.from} max={f.to || undefined} onChange={(v) => set({ from: v })} placeholder="Desde o início" ariaLabel="Data inicial" />
          </div>
          <div className="sl-field">
            <span>Até</span>
            <DatePicker id="sl-to" value={f.to} min={f.from || undefined} onChange={(v) => set({ to: v })} placeholder="Até hoje" ariaLabel="Data final" />
          </div>
          <div className="sl-field">
            <span id="sl-auc-l">Leilão</span>
            <Select id="sl-auc" value={f.auction} onChange={(v) => set({ auction: v })} ariaLabel="Leilão"
              options={[{ value: "", label: "Todos os leilões" }, ...(o?.auctions ?? []).map((a) => ({ value: a.id, label: `${fmtDay(a.date)} · ${a.name}${a.status === "FINALIZADO" ? "" : " (em andamento)"}` }))]} />
          </div>
          <div className="sl-field">
            <span id="sl-farm-l">Fazenda</span>
            <Select id="sl-farm" value={f.farm} onChange={(v) => set({ farm: v })} ariaLabel="Fazenda"
              options={[{ value: "", label: "Todas as fazendas" }, ...(o?.farms ?? []).map((x) => ({ value: x, label: x }))]} />
          </div>
          <div className="sl-field">
            <span id="sl-buyer-l">Comprador</span>
            {/* compradores registrados na Pista (lotes com resultado) */}
            <Select id="sl-buyer" value={f.buyer} onChange={(v) => set({ buyer: v })} ariaLabel="Comprador"
              options={[{ value: "", label: "Todos os compradores" }, ...(o?.buyers ?? []).map((x) => ({ value: x, label: x }))]} />
          </div>
          <div className="sl-field">
            <span id="sl-breed-l">Raça</span>
            <Select id="sl-breed" value={f.breed} onChange={(v) => set({ breed: v })} ariaLabel="Raça"
              options={[{ value: "", label: "Todas as raças" }, ...(o?.breeds ?? []).map((x) => ({ value: x, label: label(x) }))]} />
          </div>
          <div className="sl-field">
            <span id="sl-st-l">Situação</span>
            <Select id="sl-st" value={f.status} onChange={(v) => set({ status: v })} ariaLabel="Situação"
              options={[
                { value: "ARREMATADO", label: "Vendidos" },
                { value: "TODOS", label: "Todos" },
                { value: "DEFENDIDO", label: "Defendidos" },
                { value: "NAO_ARREMATADO", label: "Não arrematados" },
              ]} />
          </div>
        </div>
        <div className="sl-actions">
          <span className="sl-count">
            {loading ? "Atualizando…" : `${fmt(t?.lots)} ${t?.lots === 1 ? "lote" : "lotes"}`}
            {active > 0 && <button type="button" className="sl-clear" onClick={() => setF(EMPTY)}>Limpar filtros ({active})</button>}
          </span>
          <button type="button" className="sl-btn" onClick={() => open(false)} disabled={!data}><Icon name="info" size={16} /> Visualizar relatório</button>
          <button type="button" className="sl-btn pri" onClick={() => open(true)} disabled={!data}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg> Exportar PDF
          </button>
        </div>
      </section>

      {error && <div className="vbox" role="alert"><span className="vbox-ico" aria-hidden="true">!</span><div><strong>Não foi possível carregar</strong><p>{error}</p></div></div>}

      {data && (
        <>
          {/* ===== Resumo ===== */}
          <dl className="kpis sl-kpis">
            <div className="kpi hl" style={{ "--i": 0 }}><dt>Total vendido</dt><dd className="sl-money" style={{ "--len": brl(t.revenue).length }}>{brl(t.revenue)}</dd><p>{t.first ? `${fmtDay(t.first)} a ${fmtDay(t.last)}` : "Sem vendas no filtro"}</p></div>
            <div className="kpi" style={{ "--i": 1 }}><dt>Lotes vendidos</dt><dd>{fmt(t.sold)}</dd><p>{t.avgLot ? `${brl(t.avgLot)} por lote` : "—"}</p></div>
            <div className="kpi" style={{ "--i": 2 }}><dt>Cabeças vendidas</dt><dd>{fmt(t.soldHeads)}</dd><p>{t.avgHead ? `${brl(t.avgHead)} por cabeça` : "—"}</p></div>
            <div className="kpi t-info" style={{ "--i": 3 }}><dt>Compradores</dt><dd>{fmt(data.byBuyer.length)}</dd><p>{data.byFarm.length} fazendas vendedoras</p></div>
            {showAll && <div className="kpi t-warn" style={{ "--i": 4 }}><dt>Defendidos / sem venda</dt><dd>{t.defended + t.unsold}</dd><p>{t.defended} defendidos · {t.unsold} não arrematados</p></div>}
          </dl>

          {/* ===== Lotes ===== */}
          <section className="sl-card">
            <h2>Vendas por lote</h2>
            {data.rows.length === 0 ? (
              <div className="empty-card"><strong>Nenhum resultado</strong><p>Ajuste os filtros ou registre resultados na aba Pista.</p></div>
            ) : (
              <div className="sl-rows">
                <div className="sl-row sl-th" aria-hidden="true">
                  <span>Data</span><span>Lote</span><span>Fazenda · gado</span><span>Comprador · prazo</span><span className="n">Valor</span>
                </div>
                {data.rows.map((x) => (
                  <article key={x.id} className="sl-row">
                    <span className="sl-date" data-l="Data">{fmtDay(x.date)}</span>
                    <span className="sl-lot"><b>Lote {pad(x.lot)}</b>{showAll && <em className={`pill p-${x.status.toLowerCase()}`}>{STATUS_INFO[x.status].short}</em>}</span>
                    <span className="sl-farm"><b>{x.farm}</b><small>{x.title} · {x.breeds.map(label).join(" / ")}</small></span>
                    <span className="sl-buyer"><b>{x.buyer || "—"}</b><small>{x.status === "ARREMATADO"
                      ? [x.term, x.seller && `Vend. ${x.seller}`, channelLabel(x.channel)].filter(Boolean).join(" · ")
                      : x.status === "DEFENDIDO" ? `Pretendido ${brl(x.ownerAsk)}` : ""}</small></span>
                    <span className="sl-val n">
                      <b>{x.status === "ARREMATADO" ? brl(x.value) : x.proposal ? brl(x.proposal) : "—"}</b>
                      <small>{x.perHead ? `${brl(x.perHead)}/cab.` : x.proposal ? "maior proposta" : ""}</small>
                    </span>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* ===== Refugos vendidos à parte (fora da pista: não entram no Total vendido) ===== */}
          {data.refugos?.rows.length > 0 && (
            <section className="sl-card sl-refugos">
              <h2>Refugos vendidos à parte</h2>
              <p className="sl-sub">Vendidos fora da pista (destino registrado na aba Refugos). Não entram no Total vendido.</p>
              <div className="sl-rows">
                <div className="sl-row sl-th" aria-hidden="true">
                  <span>Data</span><span>Motivo</span><span>Fazenda · gado</span><span>Comprador</span><span className="n">Valor</span>
                </div>
                {data.refugos.rows.map((x) => (
                  <article key={x.id} className="sl-row">
                    <span className="sl-date" data-l="Data">{fmtDay(x.date)}</span>
                    <span className="sl-lot"><em className="pill p-refugo">{label(x.reason)}</em></span>
                    <span className="sl-farm"><b>{x.farm}</b><small>{x.title} · {label(x.breed)}</small></span>
                    <span className="sl-buyer"><b>{x.buyer || "—"}</b><small>{x.auctionName}</small></span>
                    <span className="sl-val n"><b>{brl(x.value)}</b><small>{x.quantity ? `${brl(Math.round(x.value / x.quantity))}/cab.` : ""}</small></span>
                  </article>
                ))}
                <div className="sl-row sl-tot">
                  <span>Total</span><span /><span>{fmt(data.refugos.heads)} {data.refugos.heads === 1 ? "cabeça" : "cabeças"}</span><span /><span className="n"><b>{brl(data.refugos.total)}</b></span>
                </div>
              </div>
            </section>
          )}

          {data.byBuyer.length > 0 && (
            <div className="sl-cols">
              <section className="sl-card">
                <h2>Por comprador</h2>
                {data.byBuyer.map((b) => (
                  <div key={b.key} className="sl-bar">
                    <div><b>{b.key}</b><small>{b.lots.length === 1 ? "Lote" : "Lotes"} {lotsLabel(b, multiDay)} · {fmt(b.heads)} cab.</small></div>
                    <strong>{brl(b.total)}</strong>
                    <i style={{ width: `${Math.max(3, (b.total / maxBuyer) * 100)}%` }} aria-hidden="true" />
                  </div>
                ))}
              </section>
              <section className="sl-card">
                <h2>Por fazenda vendedora</h2>
                {data.byFarm.map((b) => (
                  <div key={b.key} className="sl-bar">
                    <div><b>{b.key}</b><small>{b.lots.length === 1 ? "Lote" : "Lotes"} {lotsLabel(b, multiDay)} · {fmt(b.heads)} cab.</small></div>
                    <strong>{brl(b.total)}</strong>
                    <i style={{ width: `${Math.max(3, (b.total / Math.max(1, ...data.byFarm.map((x) => x.total))) * 100)}%` }} aria-hidden="true" />
                  </div>
                ))}
              </section>
            </div>
          )}
          {data.bySeller?.length > 0 && (
            <div className="sl-cols">
              <GroupBars title="Por vendedor" groups={data.bySeller} />
              <GroupBars title="Por canal de venda" groups={data.byChannel} />
            </div>
          )}
          <p className="sl-note">A data de cada venda é a data do leilão em que o lote foi vendido. Vendedor e canal são registrados pelo vendedor na aba Pista.</p>
        </>
      )}
    </div>
  );
}
