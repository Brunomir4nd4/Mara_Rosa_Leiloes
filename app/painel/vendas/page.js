import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { listAuctions, listEntries, listLots } from "../../../lib/db";
import { getSessionUser } from "../../../lib/auth";
import { SESSION_COOKIE } from "../../../lib/session";
import { STATUS_INFO, brl } from "../../../lib/pista";
import { label } from "../../../lib/catalog";
import { buildSales, fmtDay, lotsLabel, parseSalesFilters, salesEntriesFor } from "../../../lib/sales";
import DayBars from "./DayBars";
import ReportActions from "../relatorio/ReportActions";
import Icon from "../../_ui/Icon";

// Relatório de vendas (resultado dos leilões) — visualizar ou salvar em PDF, com os filtros da aba "Vendas".
export const dynamic = "force-dynamic";

const TZ = "America/Sao_Paulo";
const pad = (n) => String(n).padStart(2, "0");

// linhas vazias para a tabela mais curta (Por comprador / Por fazenda) terminar junto com a outra
function FillerRows({ n }) {
  return Array.from({ length: Math.max(0, n) }, (_, i) => (
    <tr key={`fill-${i}`} className="rp-fill" aria-hidden="true"><td>{"\u00a0"}</td><td /><td /><td /></tr>
  ));
}
const fmt = (n) => n.toLocaleString("pt-BR");
const pct = (n, t) => (t ? `${Math.round((n / t) * 100)}%` : "0%");

export async function generateMetadata() {
  const d = new Date().toLocaleDateString("sv-SE", { timeZone: TZ });
  return { title: `Relatorio-de-vendas-Mara-Rosa-${d}` };
}

const Spark = () => (
  <span className="h2-spark" aria-hidden="true"><Icon name="spark" size={10} /><Icon name="spark" size={13} /><Icon name="spark" size={10} /></span>
);

export default async function VendasPage({ searchParams }) {
  // tem valores e compradores: confere a sessão no banco
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await getSessionUser(token);
  if (!user) redirect("/api/auth/logout?next=/painel/vendas");
  if (!user.tabs.includes("vendas")) redirect("/painel");

  const filters = parseSalesFilters(await searchParams);
  const [lots, entries, auctions] = await Promise.all([listLots(), listEntries(), listAuctions()]);
  // venda de refugo (valor e comprador) só para TI e Administrativo
  const r = buildSales(lots, salesEntriesFor(entries, user.role), filters, auctions);
  const chosen = auctions.find((a) => a.id === filters.auction);
  const t = r.totals;
  const issued = new Date().toLocaleString("pt-BR", { timeZone: TZ, dateStyle: "long", timeStyle: "short" });

  // descrição dos filtros usados (vai no cabeçalho do PDF)
  const period = filters.from || filters.to
    ? `${filters.from ? fmtDay(filters.from) : "início"} a ${filters.to ? fmtDay(filters.to) : "hoje"}`
    : t.first ? `${fmtDay(t.first)} a ${fmtDay(t.last)}` : "Todo o período";
  const applied = [
    filters.status === "TODOS" ? "Todas as situações" : STATUS_INFO[filters.status].label,
    chosen && `Leilão: ${chosen.name} (${fmtDay(chosen.date)})`,
    filters.farm && `Fazenda: ${filters.farm}`,
    filters.buyer && `Comprador: ${filters.buyer}`,
    filters.breed && `Raça: ${label(filters.breed)}`,
  ].filter(Boolean);
  const showAll = filters.status === "TODOS";
  const pairRows = Math.max(r.byBuyer.length, r.byFarm.length);

  return (
    <div className="rp">
      <ReportActions title="Relatório de vendas" backHref="/painel?aba=vendas" backLabel="Vendas" />

      <article className="sheet">
        <header className="rp-head">
          <div className="rp-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpg" alt="Mara Rosa Leilões – A vitrine do boi" width={886} height={861} />
          </div>
          <div className="rp-title">
            <span className="rp-kick">Mara Rosa Leilões · A vitrine do boi</span>
            <h1>Relatório de Vendas</h1>
            <p>Período: {period} · emitido em {issued}</p>
            <p className="rp-filters">{applied.join(" · ")}</p>
          </div>
          <dl className="rp-meta">
            <div><dt>Lotes no relatório</dt><dd>{t.lots}</dd></div>
            <div><dt>Cabeças</dt><dd>{fmt(t.heads)}</dd></div>
            <div><dt>Dias de leilão</dt><dd>{r.byDay.length}</dd></div>
          </dl>
        </header>

        <section className="rp-kpis" aria-label="Resumo">
          <div className="k-big">
            <span>Total vendido</span>
            <strong>{brl(t.revenue)}</strong>
            <em>{t.avgHead ? `${brl(t.avgHead)} por cabeça (média)` : "Nenhum lote vendido"}</em>
          </div>
          <div className="k-arr"><span>Lotes vendidos</span><strong>{t.sold}</strong><em>{t.avgLot ? `${brl(t.avgLot)} por lote` : "—"}</em></div>
          <div><span>Cabeças vendidas</span><strong>{fmt(t.soldHeads)}</strong><em>{showAll ? `de ${fmt(t.heads)} ofertadas` : "no período"}</em></div>
          {showAll && <div className="k-def"><span>Defendidos</span><strong>{t.defended}</strong><em>{pct(t.defended, t.lots)} dos lotes</em></div>}
          {showAll && <div className="k-nao"><span>Não arrematados</span><strong>{t.unsold}</strong><em>{pct(t.unsold, t.lots)} dos lotes</em></div>}
          <div><span>Compradores</span><strong>{r.byBuyer.length}</strong><em>{r.byFarm.length} fazendas vendedoras</em></div>
        </section>

        <section className="rp-sec">
          <h2><Spark /> Vendas por lote <Spark /></h2>
          {r.rows.length === 0 ? (
            <p className="rp-empty">Nenhum resultado com estes filtros.</p>
          ) : (
            <table className="rp-table">
              <thead>
                <tr>
                  <th>Data</th><th>Lote</th><th>Fazenda</th><th className="n">Qtd.</th><th>Categoria</th><th>Raça</th>
                  {showAll && <th>Situação</th>}
                  <th className="n">Vlr lote</th><th className="n">Por cabeça</th><th>Comprador</th><th>Prazo</th>
                </tr>
              </thead>
              <tbody>
                {r.rows.map((x) => (
                  <tr key={x.id}>
                    <td>{fmtDay(x.date)}</td>
                    <td className="lot">{pad(x.lot)}</td>
                    <td>{x.farm}</td>
                    <td className="n">{x.quantity}</td>
                    <td>{x.categories.join(" + ")}</td>
                    <td>{x.breeds.map(label).join(" / ").toUpperCase()}</td>
                    {showAll && <td><span className={`pill p-${x.status.toLowerCase()}`}>{STATUS_INFO[x.status].short}</span></td>}
                    <td className="n strong">{x.status === "ARREMATADO" ? brl(x.value) : x.proposal ? <small>prop. {brl(x.proposal)}</small> : ""}</td>
                    <td className="n">{x.perHead ? brl(x.perHead) : ""}</td>
                    <td>{x.buyer}</td>
                    <td>{x.term}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Totais</td>
                  <td className="n">{fmt(t.heads)}</td>
                  <td colSpan={showAll ? 3 : 2} />
                  <td className="n strong">{brl(t.revenue)}</td>
                  <td className="n">{t.avgHead ? brl(t.avgHead) : ""}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          )}
        </section>

        {r.refugos.rows.length > 0 && (
          <section className="rp-sec">
            <h2><Spark /> Refugos vendidos à parte <Spark /></h2>
            <p className="rp-note">Vendidos fora da pista. Não entram no Total vendido.</p>
            <table className="rp-table">
              <thead>
                <tr><th>Data</th><th>Fazenda</th><th className="n">Qtd.</th><th>Gado</th><th>Motivo</th><th className="n">Valor</th><th className="n">Por cabeça</th><th>Comprador</th></tr>
              </thead>
              <tbody>
                {r.refugos.rows.map((x) => (
                  <tr key={x.id}>
                    <td>{fmtDay(x.date)}</td>
                    <td>{x.farm}</td>
                    <td className="n">{x.quantity}</td>
                    <td>{x.title}</td>
                    <td>{label(x.reason)}</td>
                    <td className="n strong">{brl(x.value)}</td>
                    <td className="n">{x.quantity ? brl(Math.round(x.value / x.quantity)) : ""}</td>
                    <td>{x.buyer}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={2}>Totais</td><td className="n">{fmt(r.refugos.heads)}</td><td colSpan={2} /><td className="n strong">{brl(r.refugos.total)}</td><td colSpan={2} /></tr>
              </tfoot>
            </table>
          </section>
        )}

        {/* as duas tabelas lado a lado com o mesmo número de linhas: a mais curta ganha linhas vazias (terminam juntas) */}
        <section className="rp-sec rp-cols">
          <div>
            <h3>Por comprador</h3>
            {r.byBuyer.length === 0 ? <p className="rp-empty">Nenhuma venda.</p> : (
              <table className="rp-table small rp-pair">
                {/* mesma grade de colunas nas duas tabelas (Por comprador e Por fazenda ficam alinhadas) */}
                <colgroup><col className="c-name" /><col className="c-lots" /><col className="c-heads" /><col className="c-total" /></colgroup>
                <thead><tr><th>Comprador</th><th>Lotes</th><th className="n">Cabeças</th><th className="n">Total</th></tr></thead>
                <tbody>
                  {r.byBuyer.map((b) => (
                    <tr key={b.key}><td>{b.key}</td><td>{lotsLabel(b, r.auctionsInReport > 1)}</td><td className="n">{fmt(b.heads)}</td><td className="n strong">{brl(b.total)}</td></tr>
                  ))}
                  <FillerRows n={pairRows - r.byBuyer.length} />
                </tbody>
              </table>
            )}
          </div>
          <div>
            <h3>Por fazenda vendedora</h3>
            {r.byFarm.length === 0 ? <p className="rp-empty">Nenhuma venda.</p> : (
              <table className="rp-table small rp-pair">
                <colgroup><col className="c-name" /><col className="c-lots" /><col className="c-heads" /><col className="c-total" /></colgroup>
                <thead><tr><th>Fazenda</th><th>Lotes</th><th className="n">Cabeças</th><th className="n">Total</th></tr></thead>
                <tbody>
                  {r.byFarm.map((b) => (
                    <tr key={b.key}><td>{b.key}</td><td>{lotsLabel(b, r.auctionsInReport > 1)}</td><td className="n">{fmt(b.heads)}</td><td className="n strong">{brl(b.total)}</td></tr>
                  ))}
                  <FillerRows n={pairRows - r.byFarm.length} />
                </tbody>
              </table>
            )}
          </div>
        </section>

        {r.byDay.length > 1 && (
          <section className="rp-sec">
            <h3>Por dia de leilão</h3>
            <DayBars days={r.byDay} />
          </section>
        )}

        <footer className="rp-foot">
          <span>Mara Rosa Leilões · Relatório de vendas</span>
          <span>Valores em reais (R$) · Data da venda = data do leilão · Gerado em {issued}</span>
        </footer>
      </article>
    </div>
  );
}
