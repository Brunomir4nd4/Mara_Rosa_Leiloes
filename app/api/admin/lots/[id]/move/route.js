import { fail, json, readJson, requireUser, serverError } from "../../../../../../lib/api";
import { moveLot } from "../../../../../../lib/db";
import { logEvent } from "../../../../../../lib/logs";
import { STAFF } from "../../../../../../lib/roles";
import { lotForRole } from "../../../../../../lib/visibility";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Muda o número do lote no quadro: { to: número }. Destino ocupado = os dois lotes trocam de número.
export async function POST(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;
  const b = await readJson(request);
  const to = Number(b?.to);
  try {
    const r = await moveLot((await params).id, to);
    const [a, other] = r.moved;
    if (r.swapped || other || a) {
      await logEvent({
        type: "lot.move", request, user,
        message: r.swapped
          ? `${user.name} trocou os lotes ${r.swapped.from} e ${r.swapped.to} de lugar`
          : `${user.name} mudou o lote ${r.from} para o número ${to}`,
        meta: { auctionId: a.auctionId, lotId: a.id, from: r.from ?? r.swapped?.from ?? null, to, swapped: Boolean(r.swapped) },
      });
    }
    return json({ lots: r.moved.map((l) => lotForRole(l, user.role)), swapped: r.swapped });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
