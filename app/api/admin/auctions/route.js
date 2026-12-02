import { fail, json, readJson, requireTab, requireUser, serverError } from "../../../../lib/api";
import { createAuction, defaultAuctionId, listAuctions } from "../../../../lib/db";
import { logEvent } from "../../../../lib/logs";
import { DATA_TABS, OFFICE } from "../../../../lib/roles";
import { auctionInput } from "./shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Leilões (em andamento e finalizados) + qual é o padrão (em andamento mais próximo)
export async function GET(request) {
  const { denied } = await requireTab(request, DATA_TABS);
  if (denied) return denied;
  try {
    const [list, def] = await Promise.all([listAuctions(), defaultAuctionId()]);
    return json({ auctions: list, defaultId: def ? def.toString() : null });
  } catch (e) {
    return serverError(e);
  }
}

// Novo leilão (TI e Administrativo): { name, date, totalLots, place?, finish: [ids] }.
// Finaliza na mesma transação o(s) leilão(ões) em andamento — é o único jeito de finalizar. `finish` são os
// leilões em andamento que a pessoa confirmou; se os abertos no servidor forem outros, responde 409.
export async function POST(request) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  const body = await readJson(request);
  const { data, error } = auctionInput(body);
  if (error) return fail(error, 400);
  const finish = body?.finish ?? [];
  if (!Array.isArray(finish) || finish.some((x) => typeof x !== "string")) return fail("Dados inválidos: finish deve ser a lista de leilões confirmados.", 400);
  try {
    const { auction: a, finished } = await createAuction(data, finish);
    for (const f of finished) {
      await logEvent({ type: "lot.auction_update", request, user, message: `${user.name} finalizou o leilão "${f.name}" (${f.date}) ao criar "${a.name}"`, meta: { auctionId: f.id, status: "FINALIZADO", by: "novo-leilao", next: a.id } });
    }
    await logEvent({ type: "lot.auction_create", request, user, message: `${user.name} criou o leilão "${a.name}" (${a.date})`, meta: { auctionId: a.id, date: a.date, totalLots: a.totalLots, finished: finished.map((f) => f.id) } });
    return json({ ...a, finished }, 201);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
