import { removePickup } from "../../../../../lib/db";
import { removeMediaFile } from "../../../../../lib/files";
import { fail, json, requireUser, serverError } from "../../../../../lib/api";
import { logEvent } from "../../../../../lib/logs";
import { OFFICE } from "../../../../../lib/roles";
import { lotForRole } from "../../../../../lib/visibility";

export const dynamic = "force-dynamic";

// Desfaz uma retirada registrada por engano (o saldo volta para o lote). Só o escritório.
export async function DELETE(request, { params }) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  const { id } = await params;
  try {
    const r = await removePickup(id);
    await removeMediaFile(r.pickup.gta?.file); // anexo da GTA vai junto (removeMediaFile nunca lança erro)
    await logEvent({
      type: "pickup.delete", level: "warn", request, user,
      message: `${user.name} desfez a retirada de ${r.pickup.quantity} cabeça(s) do lote ${r.pickup.lot}`,
      meta: { pickupId: id, lotId: r.pickup.lotId, lot: r.pickup.lot, quantity: r.pickup.quantity },
    });
    return json({ ...r, lot: lotForRole(r.lot, user.role) });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}