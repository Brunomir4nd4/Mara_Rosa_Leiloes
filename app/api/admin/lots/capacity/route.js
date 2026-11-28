import { changeTotalLots, getTotalLots } from "../../../../../lib/db";

import { MAX_LOTS } from "../../../../../lib/catalog";
import { fail, json, readJson, requireAdmin, requireUser, serverError } from "../../../../../lib/api";
import { logEvent } from "../../../../../lib/logs";
import { STAFF } from "../../../../../lib/roles";

export const dynamic = "force-dynamic";

const auctionParam = (request) => new URL(request.url).searchParams.get("auction") || null;

// Quantidade de lotes do leilão
export async function GET(request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    return json({ total: await getTotalLots(auctionParam(request)), max: MAX_LOTS });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

// { add: n } cria n lotes no final; { remove: n } remove n lotes disponíveis do final
export async function POST(request) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;

  const b = await readJson(request);
  const add = Number(b?.add ?? 0);
  const remove = Number(b?.remove ?? 0);
  const delta = add ? add : -remove;
  if (!Number.isInteger(delta) || delta === 0 || (add && remove) || add < 0 || remove < 0) {
    return fail("Informe quantos lotes adicionar ou remover.", 400);
  }

  try {
    const { total } = await changeTotalLots(typeof b?.auctionId === "string" ? b.auctionId : auctionParam(request), delta);
    await logEvent({
      type: "lot.capacity", request, user,
      message: `${user.name} ${delta > 0 ? `adicionou ${delta}` : `removeu ${-delta}`} lote(s): agora são ${total}`,
      meta: { auctionId: typeof b?.auctionId === "string" ? b.auctionId : auctionParam(request), from: total - delta, to: total, delta },
    });
    return json({ total, max: MAX_LOTS });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
