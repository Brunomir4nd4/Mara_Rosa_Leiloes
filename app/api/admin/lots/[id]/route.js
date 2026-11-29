import { unlinkLot } from "../../../../../lib/db";
import { removeLotVideo } from "../../../../../lib/blob";
import { fail, json, requireUser, serverError } from "../../../../../lib/api";
import { logEvent } from "../../../../../lib/logs";
import { STAFF } from "../../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Desvincula o lote: os registros do desembarque voltam a ficar sem lote
export async function DELETE(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;

  const { id } = await params;
  try {
    const removed = await unlinkLot(id);
    await removeLotVideo(removed.video);
    await logEvent({
      type: "lot.unlink", request, user,
      message: `${user.name} desvinculou o lote ${removed.lot} da fazenda ${removed.farm}`,
      meta: { lotId: id, lot: removed.lot, farm: removed.farm, heads: removed.heads, videoRemoved: removed.video?.url ?? removed.video?.file ?? null },
    });
    return json({ ok: true, lot: removed.lot });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
