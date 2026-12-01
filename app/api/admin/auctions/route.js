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

// Novo leilão (TI e Administrativo): { name, date, totalLots, place? }
export async function POST(request) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  const { data, error } = auctionInput(await readJson(request));
  if (error) return fail(error, 400);
  try {
    const a = await createAuction(data);
    await logEvent({ type: "lot.auction_create", request, user, message: `${user.name} criou o leilão "${a.name}" (${a.date})`, meta: { auctionId: a.id, date: a.date, totalLots: a.totalLots } });
    return json(a, 201);
  } catch (e) {
    return serverError(e);
  }
}
