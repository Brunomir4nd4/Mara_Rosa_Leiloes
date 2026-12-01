import { NextResponse } from "next/server";
import { listPublicLotStatus, resolveAuction } from "../../../../lib/db";
import { fail, serverError } from "../../../../lib/api";

export const dynamic = "force-dynamic";

// Catálogo ao vivo (público, sem login): status de cada lote do leilão na pista.
// ?leilao=<id> (sem: o leilão padrão). Só número e status — nada de valores, comprador ou canal.
export async function GET(request) {
  try {
    const id = new URL(request.url).searchParams.get("leilao") || null;
    const auction = await resolveAuction(id);
    const lots = await listPublicLotStatus(auction._id);
    return NextResponse.json(
      { auction: { id: auction._id.toString(), status: auction.status }, lots },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
