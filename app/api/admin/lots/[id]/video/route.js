import { checkLotOpen, getLot, setLotVideo } from "../../../../../../lib/db";
import { checkBlob, removeLotVideo } from "../../../../../../lib/blob";
import { BAD_FORMAT, headBytes, matchesFormat, saveUpload } from "../../../../../../lib/files";
import { fail, json, readJson, requireTab, serverError } from "../../../../../../lib/api";
import { logEvent } from "../../../../../../lib/logs";
import { lotViewForUser } from "../../../../../../lib/visibility";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// O arquivo é guardado como veio (sem recompressão), preservando a qualidade original.
const MAX_BYTES = 1024 * 1024 * 1024; // 1 GB
const TYPES = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };

// Primeiros bytes de um arquivo do Blob (store público). Falha de rede: erro 502, e o envio é desfeito.
async function readStart(url, bytes) {
  try {
    const res = await fetch(url, { headers: { range: `bytes=0-${bytes - 1}` }, signal: AbortSignal.timeout(15000) });
    if (!res.ok || !res.body) throw new Error(`status ${res.status}`);
    // lê só o começo, mesmo que o storage ignore o Range e mande o arquivo inteiro
    const reader = res.body.getReader();
    let head = new Uint8Array(0);
    while (head.length < bytes) {
      const { done, value } = await reader.read();
      if (done) break;
      head = new Uint8Array([...head, ...value.subarray(0, bytes - head.length)]);
    }
    reader.cancel().catch(() => {});
    return head;
  } catch (e) {
    console.error("Não foi possível conferir o vídeo no storage:", e.message);
    throw Object.assign(new Error("Não foi possível conferir o vídeo enviado. Tente de novo."), { status: 502 });
  }
}

const dim = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 20000 ? n : null;
};

// Dois jeitos de enviar:
// - JSON { url, width, height }: o vídeo já foi enviado pelo navegador ao Vercel Blob (ver ./upload);
//   o tamanho e o tipo vêm do próprio Blob, não do navegador.
// - corpo = arquivo bruto (Content-Type: video/*): gravado no GridFS. Só sem Blob configurado
//   (localhost): na Vercel cada requisição aceita ~4,5 MB.
export async function POST(request, { params }) {
  const { user, denied } = await requireTab(request, ["admin"]);
  if (denied) return denied;

  const { id } = await params;
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  let uploaded; // vídeo recebido neste envio: apagado se o registro falhar
  try {
    let video;
    if (type === "application/json") {
      const body = await readJson(request);
      const blob = await checkBlob(body?.url, "lotes");
      if (!blob || !blob.pathname.startsWith(`lotes/${id}-`)) return fail("Vídeo não encontrado no storage. Envie de novo.", 400);
      // reenvio do vídeo que já é do lote: não apaga no storage se o registro falhar
      if (blob.url !== (await getLot(id))?.video?.url) uploaded = { url: blob.url };
      const ext = TYPES[blob.contentType];
      if (!ext) throw Object.assign(new Error("Formato não suportado. Envie MP4 (recomendado), WEBM ou MOV."), { status: 415 });
      // o tipo do Blob vem do navegador: confere os primeiros bytes do arquivo, como no envio pelo GridFS
      if (!matchesFormat(ext, await readStart(blob.url, headBytes(ext)))) throw Object.assign(new Error(BAD_FORMAT), { status: 415 });
      video = { url: blob.url, type: blob.contentType, size: blob.size, width: dim(body.width), height: dim(body.height) };
    } else {
      if (process.env.BLOB_READ_WRITE_TOKEN) return fail("Envie o vídeo pelo storage de arquivos (atualize a página).", 400);
      const ext = TYPES[type];
      if (!ext) return fail("Formato não suportado. Envie MP4 (recomendado), WEBM ou MOV.", 415);
      const lot = await getLot(id);
      if (!lot) return fail("Lote não encontrado.", 404);
      await checkLotOpen(id); // leilão finalizado: recusa antes de receber o arquivo
      const saved = await saveUpload(request, { prefix: `lote-${lot.lot}`, ext, maxBytes: MAX_BYTES, tooLarge: "Vídeo acima de 1 GB." });
      if (saved.error) return fail(saved.error, saved.status);
      uploaded = { file: saved.file };
      video = { file: saved.file, type, size: saved.size, width: dim(request.headers.get("x-video-width")), height: dim(request.headers.get("x-video-height")) };
    }

    // lote desvinculado ou leilão finalizado durante o envio: erro e o arquivo é apagado (não fica solto)
    await checkLotOpen(id);
    const { lot: updated, previous } = await setLotVideo(id, { ...video, uploadedAt: new Date().toISOString() });
    uploaded = null;
    if ((previous?.url ?? previous?.file) !== (video.url ?? video.file)) await removeLotVideo(previous);
    await logEvent({
      type: "media.upload", request, user,
      message: `${user.name} ${previous ? "trocou" : "enviou"} o vídeo do lote ${updated.lot}`,
      meta: { lotId: id, lot: updated.lot, file: video.url ?? video.file, kind: "video", type: video.type, size: video.size, replaced: previous?.url ?? previous?.file ?? null },
    });
    return json(lotViewForUser(updated, user));
  } catch (e) {
    if (uploaded) await removeLotVideo(uploaded);
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

export async function DELETE(request, { params }) {
  const { user, denied } = await requireTab(request, ["admin"]);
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
    return json(lotViewForUser(lot, user));
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
