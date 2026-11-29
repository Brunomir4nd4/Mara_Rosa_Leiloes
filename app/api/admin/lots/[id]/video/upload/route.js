import { handleUpload } from "@vercel/blob/client";
import { checkLotOpen, getLot } from "../../../../../../../lib/db";
import { fail, json, readJson, requireUser, serverError } from "../../../../../../../lib/api";
import { OFFICE } from "../../../../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 1024 * 1024 * 1024; // 1 GB
const TYPES = ["video/mp4", "video/webm", "video/quicktime"];

// Autoriza o navegador a enviar o vídeo do lote direto para o Vercel Blob (devolve um token de envio curto).
// Depois do envio, o painel registra o vídeo no lote com POST /api/admin/lots/[id]/video.
export async function POST(request, { params }) {
  const { denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return fail("Envio de vídeos indisponível: storage de arquivos não configurado.", 500);

  const { id } = await params;
  const body = await readJson(request);
  if (body?.type !== "blob.generate-client-token") return fail("Requisição inválida.", 400);
  try {
    const lot = await getLot(id);
    if (!lot) return fail("Lote não encontrado.", 404);
    await checkLotOpen(id); // leilão finalizado: recusa antes de receber o arquivo

    const result = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!new RegExp(`^lotes/lote-${lot.lot}\\.(mp4|webm|mov)$`).test(pathname)) throw new Error("Nome de arquivo inválido.");
        return { allowedContentTypes: TYPES, maximumSizeInBytes: MAX_BYTES, addRandomSuffix: true };
      },
    });
    return json(result);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    if (e.message === "Nome de arquivo inválido.") return fail(e.message, 400);
    return serverError(e);
  }
}
