// Relatório de vendas: resultado dos leilões a partir da Pista (sem dependências de Node — usado na API e na página).
// A data de cada venda é a data do leilão do lote (ou, sem leilão, a data do registro na Pista, fuso de São Paulo).
import { label, lotTitle, summarize } from "./catalog";
import { PISTA_STATUS, channelLabel } from "./pista";
import { SALE_ROLES } from "./refugo-destino";

export const SALES_TZ = "America/Sao_Paulo";
const RESULT_STATUS = PISTA_STATUS.filter((s) => s !== "AGUARDANDO");
export const dayKey = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: SALES_TZ }); // 2026-11-28
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const clean = (v, n = 120) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// Lê e valida os filtros vindos da URL (searchParams ou objeto simples)
export function parseSalesFilters(src) {
  const get = (k) => (typeof src?.get === "function" ? src.get(k) : src?.[k]) ?? "";
  const status = String(get("status"));
  return {
    from: isDay(get("from")) ? get("from") : "",
    to: isDay(get("to")) ? get("to") : "",
    farm: clean(get("farm")),
    buyer: clean(get("buyer")),
    breed: clean(get("breed"), 20),
    auction: /^[0-9a-f]{24}$/.test(String(get("auction"))) ? String(get("auction")) : "",
    status: status === "TODOS" || RESULT_STATUS.includes(status) ? status : "ARREMATADO",
  };
}

// Monta o relatório. lots/entries vêm do banco (listLots/listEntries). filters de parseSalesFilters.
// Venda de refugo (valor e comprador) só para TI e Administrativo: os demais com a aba Vendas recebem o
// desembarque sem o destino, e o quadro de refugos vendidos à parte fica vazio.
export const salesEntriesFor = (entries, role) => (SALE_ROLES.includes(role) ? entries : entries.map(({ destino, ...e }) => e));

export function buildSales(lots, entries, filters, auctions = []) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const auctionsById = new Map(auctions.map((a) => [a.id, a]));
  // todos os lotes com resultado na pista (refugo não vai para a pista)
  const all = lots
    .filter((l) => l.kind !== "REFUGO" && l.pista && RESULT_STATUS.includes(l.pista.status))
    .map((l) => {
      const list = (l.entryIds ?? []).map((id) => byId.get(id)).filter(Boolean);
      const s = summarize(list);
      const p = l.pista;
      const at = p.updatedAt ?? null;
      const auction = auctionsById.get(l.auctionId) ?? null;
      return {
        id: l.id, lot: l.lot, farm: l.farm, date: auction?.date ?? (at ? dayKey(at) : null), at,
        auctionId: l.auctionId ?? null, auctionName: auction?.name ?? "",
        title: lotTitle(s), quantity: s.quantity, males: s.males, females: s.females,
        categories: s.categories.map(label), breeds: s.breeds, qualities: s.qualities.map(label),
        ageMin: s.ageMin, ageMax: s.ageMax,
        status: p.status, value: p.value ?? null, buyer: p.buyer || "", term: p.term || "",
        proposal: p.proposal ?? null, ownerAsk: p.ownerAsk ?? null,
        perHead: p.status === "ARREMATADO" && p.value && s.quantity ? Math.round(p.value / s.quantity) : null,
        seller: p.status === "ARREMATADO" ? p.seller?.name ?? "" : "", channel: p.status === "ARREMATADO" ? p.channel ?? null : null,
      };
    });

  const f = filters;
  const q = f.buyer.toLowerCase();
  const rows = all
    .filter((r) => f.status === "TODOS" || r.status === f.status)
    .filter((r) => !f.from || (r.date && r.date >= f.from))
    .filter((r) => !f.to || (r.date && r.date <= f.to))
    .filter((r) => !f.auction || r.auctionId === f.auction)
    .filter((r) => !f.farm || r.farm === f.farm)
    .filter((r) => !q || r.buyer.toLowerCase() === q) // comprador escolhido na lista: nome exato
    .filter((r) => !f.breed || r.breeds.includes(f.breed))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.lot - b.lot);

  // Refugos vendidos à parte (destino "Vendido à parte"): fora da pista, então NÃO entram no Total vendido.
  // Aparecem num quadro próprio, com os mesmos filtros (a data é a da venda).
  const refugoRows = f.status === "ARREMATADO" || f.status === "TODOS"
    ? entries
      .filter((e) => e.kind === "REFUGO" && e.destino?.status === "VENDIDO")
      .map((e) => {
        const auction = auctionsById.get(e.auctionId) ?? null;
        return {
          id: e.id, date: e.destino.at ? dayKey(e.destino.at) : null, auctionId: e.auctionId ?? null, auctionName: auction?.name ?? "",
          farm: e.farm, quantity: Number(e.quantity) || 0, title: lotTitle(summarize([e])), breed: e.breed, reason: e.reason,
          value: e.destino.value ?? 0, buyer: e.destino.buyer || "",
        };
      })
      .filter((r) => !f.from || (r.date && r.date >= f.from))
      .filter((r) => !f.to || (r.date && r.date <= f.to))
      .filter((r) => !f.auction || r.auctionId === f.auction)
      .filter((r) => !f.farm || r.farm === f.farm)
      .filter((r) => !q || r.buyer.toLowerCase() === q)
      .filter((r) => !f.breed || r.breed === f.breed)
      .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))
    : [];

  // todas as vendas de refugo (sem filtro), para as opções dos filtros
  const refugoAll = entries
    .filter((e) => e.kind === "REFUGO" && e.destino?.status === "VENDIDO")
    .map((e) => ({ farm: e.farm, buyer: e.destino.buyer || "", auctionId: e.auctionId ?? null, breed: e.breed, date: e.destino.at ? dayKey(e.destino.at) : null }));

  const sold = rows.filter((r) => r.status === "ARREMATADO");
  const revenue = sold.reduce((t, r) => t + (r.value ?? 0), 0);
  const soldHeads = sold.reduce((t, r) => t + r.quantity, 0);
  const count = (st) => rows.filter((r) => r.status === st).length;

  const group = (key, list) => [...list.reduce((m, r) => {
    const k = key(r);
    const g = m.get(k) ?? { key: k, lots: [], refs: [], heads: 0, total: 0 };
    g.lots.push(r.lot);
    // o mesmo número existe em leilões diferentes (até no mesmo dia): guarda o leilão de cada lote
    g.refs.push({ lot: r.lot, date: r.date ?? null, auctionId: r.auctionId ?? null, auctionName: r.auctionName ?? "" });
    g.heads += r.quantity;
    g.total += r.value ?? 0;
    return m.set(k, g);
  }, new Map()).values()];

  return {
    filters: f,
    rows,
    // leilões diferentes nas vendas do relatório (com mais de um, os lotes aparecem com o leilão)
    auctionsInReport: new Set(sold.map((r) => r.auctionId ?? r.date)).size,
    totals: {
      lots: rows.length, sold: count("ARREMATADO"), defended: count("DEFENDIDO"), unsold: count("NAO_ARREMATADO"),
      heads: rows.reduce((t, r) => t + r.quantity, 0), soldHeads, revenue,
      avgHead: soldHeads ? Math.round(revenue / soldHeads) : null,
      avgLot: sold.length ? Math.round(revenue / sold.length) : null,
      first: rows.find((r) => r.date)?.date ?? null, last: [...rows].reverse().find((r) => r.date)?.date ?? null,
    },
    refugos: {
      rows: refugoRows,
      total: refugoRows.reduce((t, r) => t + r.value, 0),
      heads: refugoRows.reduce((t, r) => t + r.quantity, 0),
    },
    byDay: group((r) => r.date ?? "—", sold).sort((a, b) => a.key.localeCompare(b.key)),
    byFarm: group((r) => r.farm, sold).sort((a, b) => b.total - a.total),
    byBuyer: group((r) => r.buyer, sold).sort((a, b) => b.total - a.total),
    // vendedor (usuário Pista) e canal registrados na fila do vendedor
    bySeller: group((r) => r.seller || "Sem vendedor", sold).sort((a, b) => b.total - a.total),
    byChannel: group((r) => channelLabel(r.channel) || "Sem canal", sold).sort((a, b) => b.total - a.total),
    // opções dos filtros (de todos os resultados, não só dos filtrados)
    options: {
      farms: [...new Set([...all, ...refugoAll].map((r) => r.farm))].sort((a, b) => a.localeCompare(b, "pt-BR")),
      buyers: [...new Set([...all, ...refugoAll].filter((r) => r.buyer).map((r) => r.buyer))].sort((a, b) => a.localeCompare(b, "pt-BR")),
      breeds: [...new Set([...all.flatMap((r) => r.breeds), ...refugoAll.map((r) => r.breed).filter(Boolean)])],
      auctions: auctions.filter((a) => all.some((r) => r.auctionId === a.id) || refugoAll.some((r) => r.auctionId === a.id)).map((a) => ({ id: a.id, name: a.name, date: a.date, status: a.status })),
      minDate: [...all, ...refugoAll].map((r) => r.date).filter(Boolean).sort()[0] ?? null,
      maxDate: [...all, ...refugoAll].map((r) => r.date).filter(Boolean).sort().at(-1) ?? null,
    },
  };
}

// Filtros → query string (para abrir a página do relatório / PDF com os mesmos filtros)
export function salesQuery(f) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v && !(k === "status" && v === "ARREMATADO")) p.set(k, v);
  return p.toString();
}

export const fmtDay = (d) => (d ? d.split("-").reverse().join("/") : "—");

// Lotes de um grupo (comprador, fazenda): "03, 04". Com mais de um dia no relatório, separa por dia
// ("28/11: 03, 04 · 30/11: 05"), porque cada leilão tem os seus lotes 1..N.
// multiAuction: o relatório tem vendas de mais de um leilão. Agrupa pelo leilão (não pela data): dois leilões
// no mesmo dia também numeram do 1. O rótulo é a data (28/11); se dois leilões do grupo caem no mesmo dia, o nome.
export function lotsLabel(group, multiAuction) {
  const pad = (n) => String(n).padStart(2, "0");
  const refs = [...(group.refs ?? group.lots.map((lot) => ({ lot, date: null, auctionId: null })))]
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || String(a.auctionId).localeCompare(String(b.auctionId)) || a.lot - b.lot);
  if (!multiAuction) return refs.map((r) => pad(r.lot)).join(", ");
  const byAuction = new Map();
  for (const r of refs) {
    const k = r.auctionId ?? r.date;
    const g = byAuction.get(k) ?? { date: r.date, name: r.auctionName, lots: [] };
    g.lots.push(pad(r.lot));
    byAuction.set(k, g);
  }
  const groups = [...byAuction.values()];
  const sameDay = (d) => groups.filter((g) => g.date === d).length > 1;
  return groups.map((g) => `${g.date && !sameDay(g.date) ? fmtDay(g.date).slice(0, 5) : g.name || (g.date ? fmtDay(g.date).slice(0, 5) : "—")}: ${g.lots.join(", ")}`).join(" · ");
}
