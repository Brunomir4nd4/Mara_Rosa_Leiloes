import { checkPickupOpen, clearPickupGtaFile, setPickupGtaFile } from "../../../../../../lib/db";
import { removeMediaFile } from "../../../../../../lib/files";
import { receiveGtaFile } from "../../../../../../lib/gta";
import { fail, json, requireUser, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { OFFICE } from "../../../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Anexo da GTA da retirada (opcional): envia ou troca (POST) e remove (DELETE). Só o escritório.
export async function POST(request, { params }) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;

  const { id } = await params;
  try {
    const pickup = await checkPickupOpen(id); // 404 ou leilão finalizado: recusa antes de receber o arquivo

    const r = await receiveGtaFile(request);
    if (r.error) return fail(r.error, r.status);

    let result;
    try {
      result = await setPickupGtaFile(id, r.gta);
    } catch (e) {
      await removeMediaFile(r.gta.file);
      throw e;
    }
    if (result.previous && result.previous !== r.gta.file) await removeMediaFile(result.previous); // troca: apaga o antigo

    const number = result.pickup.gta?.number ?? null;
    await logEvent({
      type: "media.upload", request, user,
      message: `${user.name} ${result.previous ? "trocou" : "anexou"} a GTA${number ? ` ${number}` : ""} da retirada do lote ${pickup.lot}`,
      meta: { gta: true, pickupId: id, number, file: r.gta.file, size: r.gta.size, replaced: result.previous || null },
    });
    return json(result.pickup, 201);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

export async function DELETE(request, { params }) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;

  const { id } = await params;
  try {
    const { pickup, removed } = await clearPickupGtaFile(id);
    await removeMediaFile(removed.file);
    const number = pickup.gta?.number ?? null;
    await logEvent({
      type: "media.delete", request, user,
      message: `${user.name} removeu o anexo da GTA${number ? ` ${number}` : ""} da retirada do lote ${pickup.lot}`,
      meta: { gta: true, pickupId: id, number, file: removed.file, size: removed.size },
    });
    return json(pickup);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
