import { checkLotOpen, getLot, setLotVideo } from "../../../../../../lib/db";
import { checkBlob, removeLotVideo } from "../../../../../../lib/blob";
import { fail, json, readJson, requireUser, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { OFFICE } from "../../../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// O arquivo é guardado como veio (sem recompressão), preservando a qualidade original.
const TYPES = ["video/mp4", "video/webm", "video/quicktime"];

const dim = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 20000 ? n : null;
};

// Registra no lote o vídeo que o navegador já enviou ao Vercel Blob (ver ./upload).
// Corpo: { url, width, height }. O tamanho e o tipo vêm do próprio Blob, não do navegador.
export async function POST(request, { params }) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;

  const { id } = await params;
  const body = await readJson(request);
  let uploaded;
  try {
    const lot = await getLot(id);
    if (!lot) return fail("Lote não encontrado.", 404);

    const blob = await checkBlob(body?.url, "lotes");
    if (!blob || !blob.pathname.startsWith(`lotes/lote-${lot.lot}-`)) return fail("Vídeo não encontrado no storage. Envie de novo.", 400);
    uploaded = { url: blob.url };
    if (!TYPES.includes(blob.contentType)) {
      await removeLotVideo(uploaded);
      return fail("Formato não suportado. Envie MP4 (recomendado), WEBM ou MOV.", 415);
    }
    await checkLotOpen(id);

    const video = {
      url: blob.url,
      type: blob.contentType,
      size: blob.size,
      width: dim(body.width),
      height: dim(body.height),
      uploadedAt: new Date().toISOString(),
    };
    // se o lote foi desvinculado durante o envio: 404 e o arquivo é apagado (não fica solto)
    const { lot: updated, previous } = await setLotVideo(id, video);
    if (previous?.url !== video.url) await removeLotVideo(previous);
    await logEvent({
      type: "media.upload", request, user,
      message: `${user.name} ${previous ? "trocou" : "enviou"} o vídeo do lote ${lot.lot}`,
      meta: { lotId: id, lot: lot.lot, file: blob.pathname, kind: "video", type: video.type, size: video.size, replaced: previous?.url ?? previous?.file ?? null },
    });
    return json(updated);
  } catch (e) {
    if (uploaded) await removeLotVideo(uploaded);
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

export async function DELETE(request, { params }) {
  const { user, denied } = await requireUser(request, OFFICE);
  if (denied) return denied;

  const { id } = await params;
  try {
    const { lot, previous } = await setLotVideo(id, null);
    await removeLotVideo(previous);
    if (previous) {
      await logEvent({
        type: "media.delete", request, user,
        message: `${user.name} removeu o vídeo do lote ${lot.lot}`,
        meta: { lotId: id, lot: lot.lot, file: previous.url ?? previous.file, kind: "video", size: previous.size },
      });
    }
    return json(lot);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
