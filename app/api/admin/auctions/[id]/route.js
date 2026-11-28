import { fail, json, readJson, requireUser, serverError } from "../../../../../lib/api";
import { updateAuction } from "../../../../../lib/db";
import { logEvent } from "../../../../../lib/logs";
import { OFFICE } from "../../../../../lib/roles";
import { auctionInput } from "../shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Editar leilão, finalizar ou reabrir (TI e Administrativo): { name?, date?, place?, status? }
export async function PATCH(request, { params }) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  const { data, error } = auctionInput(await readJson(request), true);
  if (error) return fail(error, 400);
  if (!Object.keys(data).length) return fail("Nada para alterar.", 400);
  try {
    const a = await updateAuction((await params).id, data);
    const what = data.status === "FINALIZADO" ? "finalizou" : data.status === "ANDAMENTO" ? "reabriu" : "editou";
    await logEvent({ type: "lot.auction_update", request, user, message: `${user.name} ${what} o leilão "${a.name}" (${a.date})`, meta: { auctionId: a.id, ...data } });
    return json(a);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
