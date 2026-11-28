import { json, requireUser, serverError } from "../../../../lib/api";
import { listAuctions, listEntries, listLots } from "../../../../lib/db";
import { OFFICE } from "../../../../lib/roles";
import { buildSales, parseSalesFilters } from "../../../../lib/sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Relatório de vendas (resultado da Pista) com filtros: ?from=&to=&farm=&buyer=&breed=&status=
// Só TI e Administrativo (tem valores e compradores).
export async function GET(request) {
  const { denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  try {
    const [lots, entries, auctions] = await Promise.all([listLots(), listEntries(), listAuctions()]);
    return json(buildSales(lots, entries, parseSalesFilters(new URL(request.url).searchParams), auctions));
  } catch (e) {
    return serverError(e);
  }
}
