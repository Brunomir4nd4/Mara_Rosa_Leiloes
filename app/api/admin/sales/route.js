import { json, requireTab, serverError } from "../../../../lib/api";
import { listAuctions, listEntries, listLots } from "../../../../lib/db";
import { buildSales, parseSalesFilters, salesEntriesFor } from "../../../../lib/sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Relatório de vendas (resultado da Pista) com filtros: ?from=&to=&farm=&buyer=&breed=&status=
// Quem tem a aba Vendas; venda de refugo (valor e comprador) só para TI e Administrativo.
export async function GET(request) {
  const { user, denied } = await requireTab(request, ["vendas"]);
  if (denied) return denied;
  try {
    const [lots, entries, auctions] = await Promise.all([listLots(), listEntries(), listAuctions()]);
    return json(buildSales(lots, salesEntriesFor(entries, user.role), parseSalesFilters(new URL(request.url).searchParams), auctions));
  } catch (e) {
    return serverError(e);
  }
}
