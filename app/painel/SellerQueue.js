"use client";

import { useMemo, useState } from "react";
import { label, lotTitle, summarize } from "../../lib/catalog";
import { CHANNELS, brl, channelLabel } from "../../lib/pista";
import Select from "../_ui/Select";

const pad = (n) => String(n).padStart(2, "0");
const fmt = (n) => n.toLocaleString("pt-BR");
const hour = (iso) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");

// Escritório: escolhe ou corrige o vendedor e o canal do lote (salva só com o botão)
function SaleEditor({ lot, sellers, locked, onSetSale }) {
  const p = lot.pista;
  const [sellerId, setSellerId] = useState(p.seller?.id ?? "");
  const [channel, setChannel] = useState(p.channel ?? null);
  const [saving, setSaving] = useState(false);
  const changed = sellerId !== (p.seller?.id ?? "") || channel !== (p.channel ?? null);
  // vendedor atual mesmo que tenha sido desativado depois
  const options = [
    { value: "", label: "Sem vendedor" },
    ...(p.seller && !sellers.some((s) => s.id === p.seller.id) ? [{ value: p.seller.id, label: `${p.seller.name} (desativado)` }] : []),
    ...sellers.map((s) => ({ value: s.id, label: s.name })),
  ];

  async function save() {
    setSaving(true);
    try { await onSetSale(lot, sellerId || null, channel); } catch {} finally { setSaving(false); }
  }

  return (
    <div className="sq-act sq-edit">
      <span>{p.seller ? `Registrado por ${p.seller.name}` : "Aguardando o vendedor"}</span>
      <Select id={`sq-seller-${lot.id}`} ariaLabel={`Vendedor do lote ${lot.lot}`} value={sellerId} onChange={setSellerId} options={options} />
      <div className="terms" role="group" aria-label={`Canal da venda do lote ${lot.lot}`}>
        {CHANNELS.map((c) => (
          <button key={c} type="button" className={channel === c ? "on" : ""} aria-pressed={channel === c} disabled={locked}
            onClick={() => setChannel(channel === c ? null : c)}>
            {channelLabel(c)}
          </button>
        ))}
      </div>
      {changed && !locked && (
        <div className="sq-save">
          <button type="button" className="ghost" onClick={() => { setSellerId(p.seller?.id ?? ""); setChannel(p.channel ?? null); }} disabled={saving}>Desfazer</button>
          <button type="button" className="primary" onClick={save} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</button>
        </div>
      )}
    </div>
  );
}

// Cartão de um lote arrematado: dados da venda + (vendedor) botões de canal ou (escritório) editor do vendedor
function SaleCard({ row, mine, office, busy, locked, onPick, sellers, onSetSale }) {
  const { lot, s } = row;
  const p = lot.pista;
  const claimed = Boolean(p.seller);
  return (
    <article className={`sq-card${claimed ? " mine" : ""}`}>
      <div className="sq-no"><small>Lote</small>{pad(lot.lot)}</div>
      <div className="sq-info">
        <h3>{lotTitle(s)}</h3>
        <p>{lot.farm} · {s.breeds.map(label).join(" / ")}</p>
        <dl>
          <div><dt>Valor</dt><dd>{brl(p.value)}</dd></div>
          <div><dt>Comprador</dt><dd>{p.buyer || "—"}</dd></div>
          <div><dt>Prazo</dt><dd>{p.term || "—"}</dd></div>
          <div><dt>{claimed ? "Registrado às" : "Arrematado às"}</dt><dd>{hour(claimed ? p.sellerAt : p.updatedAt)}</dd></div>
        </dl>
      </div>
      {office ? (
        <SaleEditor lot={lot} sellers={sellers} locked={locked} onSetSale={onSetSale} />
      ) : (
        <div className="sq-act">
          <span>{mine ? "Canal da venda" : "Fui eu que vendi — por onde?"}</span>
          <div className="terms" role="group" aria-label={`Canal da venda do lote ${lot.lot}`}>
            {CHANNELS.map((c) => (
              <button key={c} type="button" className={p.channel === c && mine ? "on" : ""} aria-pressed={mine && p.channel === c}
                disabled={busy || locked || (mine && p.channel === c)} onClick={() => onPick(lot, c)}>
                {channelLabel(c)}
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

/* ---------- Fila dos vendedores ---------- */
// Vendedor (usuário Pista): "A registrar" = lotes arrematados sem vendedor (o mais recente em cima); um clique no
// canal registra a venda no nome de quem está logado. "Meus arremates" = o que ele já registrou (troca o canal).
// Escritório (office): a mesma fila só para acompanhar, com todos os lotes já registrados e por quem.
export default function SellerQueue({ me, lots, entries, onClaim, onSetSale, sellers = [], locked = false, office = false }) {
  const [busy, setBusy] = useState(null);
  const entriesById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  const sold = useMemo(() => lots
    .filter((l) => l.kind !== "REFUGO" && l.pista?.status === "ARREMATADO")
    .map((l) => ({ lot: l, s: summarize(l.entryIds.map((id) => entriesById.get(id)).filter(Boolean)) })), [lots, entriesById]);

  const byRecent = (key) => (a, b) => (b.lot.pista[key] ?? "").localeCompare(a.lot.pista[key] ?? "");
  const open = sold.filter((r) => !r.lot.pista.seller).sort(byRecent("updatedAt"));
  const claimed = sold.filter((r) => r.lot.pista.seller).sort(byRecent("sellerAt"));
  const mine = claimed.filter((r) => r.lot.pista.seller.id === me.id);
  const listed = office ? claimed : mine;
  const total = listed.reduce((t, r) => t + (r.lot.pista.value ?? 0), 0);
  const heads = listed.reduce((t, r) => t + r.s.quantity, 0);
  const sellersCount = new Set(claimed.map((r) => r.lot.pista.seller.id)).size;

  async function pick(lot, channel) {
    setBusy(lot.id);
    try { await onClaim(lot, channel); } catch {} finally { setBusy(null); }
  }

  return (
    <div className="pista sq">
      <dl className="ps-stats">
        <div className="hl"><dt>A registrar</dt><dd>{open.length}</dd><span className="ps-sub">{open.length ? "lotes arrematados sem vendedor" : "nenhum lote esperando"}</span></div>
        <div className="c-arr"><dt>{office ? "Registrados" : "Meus arremates"}</dt><dd>{listed.length}</dd></div>
        <div className="money-stat"><dt>{office ? "Total registrado" : "Meu total vendido"}</dt><dd>{brl(total)}</dd><span className="ps-sub">{heads ? `${fmt(heads)} ${heads === 1 ? "cabeça" : "cabeças"}` : "—"}</span></div>
        {office
          ? <div><dt>Vendedores</dt><dd>{sellersCount}</dd><span className="ps-sub">com venda registrada</span></div>
          : <div><dt>De outros vendedores</dt><dd>{claimed.length - mine.length}</dd></div>}
      </dl>

      {locked && <p className="lb-locked">Leilão finalizado: as vendas ficam só para consulta.</p>}
      {office && <p className="sq-note">Acompanhamento da fila dos vendedores (usuários Pista). Escolha ou corrija o vendedor e o canal em cada lote e clique em Salvar.</p>}

      <section className="sq-sec" aria-labelledby="sq-open">
        <h2 id="sq-open">Arrematados aguardando vendedor <span className="sq-live" aria-hidden="true" />{" "}<small>atualiza sozinho</small></h2>
        {open.length === 0 ? (
          <div className="empty-card"><strong>Nenhum lote aguardando vendedor</strong><p>Quando um lote for salvo como Arrematado, ele aparece aqui na hora.</p></div>
        ) : (
          <div className="sq-list" aria-live="polite">
            {open.map((r) => <SaleCard key={r.lot.id + (r.lot.pista.sellerAt ?? "")} row={r} office={office} busy={busy === r.lot.id} locked={locked} onPick={pick} sellers={sellers} onSetSale={onSetSale} />)}
          </div>
        )}
      </section>

      {listed.length > 0 && (
        <section className="sq-sec" aria-labelledby="sq-mine">
          <h2 id="sq-mine">{office ? "Registrados pelos vendedores" : "Meus arremates"}</h2>
          <div className="sq-list">
            {listed.map((r) => <SaleCard key={r.lot.id + (r.lot.pista.sellerAt ?? "") + (r.lot.pista.channel ?? "")} row={r} mine={!office} office={office} busy={busy === r.lot.id} locked={locked} onPick={pick} sellers={sellers} onSetSale={onSetSale} />)}
          </div>
        </section>
      )}
    </div>
  );
}
