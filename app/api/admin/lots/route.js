import { linkLot, listLots, resolveAuction } from "../../../../lib/db";
import { fail, json, readJson, requireTab, serverError } from "../../../../lib/api";
import { logEvent } from "../../../../lib/logs";
import { DATA_TABS } from "../../../../lib/roles";
import { lotsForUser } from "../../../../lib/visibility";

export const dynamic = "force-dynamic";

const auctionParam = (request) => new URL(request.url).searchParams.get("auction") || null;

export async function GET(request) {
  const { user, denied } = await requireTab(request, DATA_TABS);
  if (denied) return denied;
  try {
    // sem a aba Pista: sem valores, propostas e pedido do dono; só Pista e/ou Admin: sem os lotes de refugo
    // lotes do leilão escolhido na tela (?auction=id; sem: o leilão em andamento)
    const auction = await resolveAuction(auctionParam(request));
    return json(lotsForUser(await listLots(auction._id.toString()), user));
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

// Vincula um lote do mapa a uma fazenda e a registros do desembarque dela
export async function POST(request) {
  const { user, denied } = await requireTab(request, ["lots"]);
  if (denied) return denied;

  const b = await readJson(request);
  const lot = Number(b?.lot);
  const farm = String(b?.farm ?? "").trim();
  const entryIds = Array.isArray(b?.entryIds) ? b.entryIds.filter((id) => typeof id === "string") : [];
  if (!farm) return fail("Selecione a fazenda.", 400);

  try {
    const linked = await linkLot({ auctionId: typeof b?.auctionId === "string" ? b.auctionId : null, lot, farm, entryIds });
    await logEvent({
      type: "lot.link", request, user,
      message: `${user.name} vinculou o lote ${linked.lot} à fazenda ${farm}`,
      meta: { auctionId: linked.auctionId, lotId: linked.id, lot: linked.lot, farm, kind: linked.kind, heads: linked.heads, entries: entryIds.length },
    });
    return json(linked, 201);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
