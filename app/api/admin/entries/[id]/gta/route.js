import { checkEntryOpen, clearEntryGtaFile, getEntry, setEntryGtaFile } from "../../../../../../lib/db";
import { removeMediaFile } from "../../../../../../lib/files";
import { receiveGtaFile } from "../../../../../../lib/gta";
import { fail, json, requireUser, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { STAFF } from "../../../../../../lib/roles";
import { entryForRole } from "../../../../../../lib/refugo-destino";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Anexo da GTA do desembarque (opcional): envia ou troca (POST) e remove (DELETE). Equipe do recinto.
export async function POST(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;

  const { id } = await params;
  try {
    const entry = await getEntry(id);
    if (!entry) return fail("Registro do desembarque não encontrado.", 404);
    await checkEntryOpen(id); // leilão finalizado: recusa antes de receber o arquivo

    const r = await receiveGtaFile(request);
    if (r.error) return fail(r.error, r.status);

    let result;
    try {
      result = await setEntryGtaFile(id, r.gta);
    } catch (e) {
      await removeMediaFile(r.gta.file);
      throw e;
    }
    if (result.previous && result.previous !== r.gta.file) await removeMediaFile(result.previous); // troca: apaga o antigo

    const number = result.entry.gta?.number ?? null;
    await logEvent({
      type: "media.upload", request, user,
      message: `${user.name} ${result.previous ? "trocou" : "anexou"} a GTA${number ? ` ${number}` : ""} do desembarque da fazenda ${entry.farm}`,
      meta: { gta: true, entryId: id, number, file: r.gta.file, size: r.gta.size, replaced: result.previous || null },
    });
    return json(entryForRole(result.entry, user.role), 201);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

export async function DELETE(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;

  const { id } = await params;
  try {
    const { entry, removed } = await clearEntryGtaFile(id);
    await removeMediaFile(removed.file);
    const number = entry.gta?.number ?? null;
    await logEvent({
      type: "media.delete", request, user,
      message: `${user.name} removeu o anexo da GTA${number ? ` ${number}` : ""} do desembarque da fazenda ${entry.farm}`,
      meta: { gta: true, entryId: id, number, file: removed.file, size: removed.size },
    });
    return json(entryForRole(entry, user.role));
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
