import { removeEntryMedia } from "../../../../../../../lib/db";
import { removeMediaFile } from "../../../../../../../lib/files";
import { fail, json, requireUser, serverError } from "../../../../../../../lib/api";
import { logEvent } from "../../../../../../../lib/logs";
import { STAFF } from "../../../../../../../lib/roles";
import { entryForRole } from "../../../../../../../lib/refugo-destino";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Remove um anexo (foto ou vídeo) do registro do desembarque
export async function DELETE(request, { params }) {
  const { user, denied } = await requireUser(request, STAFF);
  if (denied) return denied;

  const { id, mediaId } = await params;
  try {
    const { entry, removed } = await removeEntryMedia(id, mediaId);
    await removeMediaFile(removed.file);
    await logEvent({
      type: "media.delete", request, user,
      message: `${user.name} removeu ${removed.kind === "photo" ? "uma foto" : "um vídeo"} do desembarque da fazenda ${entry.farm}`,
      meta: { entryId: id, farm: entry.farm, file: removed.file, name: removed.name, kind: removed.kind, size: removed.size },
    });
    return json(entryForRole(entry, user.role));
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
