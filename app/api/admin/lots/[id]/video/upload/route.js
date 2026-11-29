import { handleUpload } from "@vercel/blob/client";
import { checkLotOpen, getLot } from "../../../../../../../lib/db";
import { fail, json, readJson, requireUser, serverError } from "../../../../../../../lib/api";
import { OFFICE } from "../../../../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 1024 * 1024 * 1024; // 1 GB
const TYPES = ["video/mp4", "video/webm", "video/quicktime"];

// Lote existe e o leilão está aberto? Devolve a resposta de erro (com o motivo real) ou null.
async function checkLot(id) {
  if (!(await getLot(id))) return fail("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
  await checkLotOpen(id);
  return null;
}

// Antes do envio: confere o lote e diz ao painel por onde enviar
// (blob: true = direto ao Vercel Blob; false = pelo servidor, gravando no MongoDB, como no localhost sem token).
export async function GET(request, { params }) {
  const { denied } = await requireUser(request, OFFICE);
  if (denied) return denied;
  const { id } = await params;
  try {
    return (await checkLot(id)) ?? json({ blob: Boolean(process.env.BLOB_READ_WRITE_TOKEN) });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}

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
    const refused = await checkLot(id); // leilão finalizado: recusa antes de receber o arquivo
    if (refused) return refused;

    const result = await handleUpload({
      body,
      request,
      // caminho pelo id do lote (não pelo número, que muda ao reordenar e se repete entre leilões)
      onBeforeGenerateToken: async (pathname) => {
        if (pathname !== `lotes/${id}.mp4` && pathname !== `lotes/${id}.webm` && pathname !== `lotes/${id}.mov`) throw new Error("Nome de arquivo inválido.");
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
