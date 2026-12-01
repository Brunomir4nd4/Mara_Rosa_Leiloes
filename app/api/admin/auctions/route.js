import { fail, json, readJson, requireUser, serverError } from "../../../../lib/api";
import { createAuction, defaultAuctionId, listAuctions } from "../../../../lib/db";
import { logEvent } from "../../../../lib/logs";
import { OFFICE, STAFF } from "../../../../lib/roles";
import { auctionInput } from "./shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Leilões (em andamento e finalizados) + qual é o padrão (em andamento mais próximo)
export async function GET(request) {
  const { denied } = await requireUser(request, STAFF);
  if (denied) return denied;
  try {
    const [list, def] = await Promise.all([listAuctions(), defaultAuctionId()]);
    return json({ auctions: list, defaultId: def ? def.toString() : null });
  } catch (e) {
    return serverError(e);
  }
}

// Novo leilão (TI e Administrativo): { name, date, totalLots, place? }.
// Finaliza na mesma transação o(s) leilão(ões) em andamento — é o único jeito de finalizar.
export async function POST(request) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  const { data, error } = auctionInput(await readJson(request));
  if (error) return fail(error, 400);
  try {
    const { auction: a, finished } = await createAuction(data);
    for (const f of finished) {
      await logEvent({ type: "lot.auction_update", request, user, message: `${user.name} finalizou o leilão "${f.name}" (${f.date}) ao criar "${a.name}"`, meta: { auctionId: f.id, status: "FINALIZADO", by: "novo-leilao", next: a.id } });
    }
    await logEvent({ type: "lot.auction_create", request, user, message: `${user.name} criou o leilão "${a.name}" (${a.date})`, meta: { auctionId: a.id, date: a.date, totalLots: a.totalLots, finished: finished.map((f) => f.id) } });
    return json({ ...a, finished }, 201);
  } catch (e) {
    return serverError(e);
  }
}
