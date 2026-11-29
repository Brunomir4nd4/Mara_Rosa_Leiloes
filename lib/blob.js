// Vídeos dos lotes no Vercel Blob: o navegador envia direto para o storage,
// sem passar pelo limite de ~4,5 MB por requisição das funções da Vercel.
// Vídeos enviados antes do Blob continuam no GridFS (campo `file`) e seguem funcionando.
import { del, head } from "@vercel/blob";
import { removeMediaFile } from "./files";

// Host público do store ligado ao projeto (o token tem o formato vercel_blob_rw_<storeId>_<segredo>)
function storeHost() {
  const id = (process.env.BLOB_READ_WRITE_TOKEN || "").split("_")[3];
  return id ? `${id}.public.blob.vercel-storage.com`.toLowerCase() : null;
}

// Confere se a URL é de um arquivo deste store, na pasta esperada, e devolve os dados reais dele (ou null)
export async function checkBlob(url, folder) {
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (u.protocol !== "https:" || u.hostname.toLowerCase() !== storeHost() || !u.pathname.startsWith(`/${folder}/`)) return null;
  try {
    return await head(u.href);
  } catch {
    return null;
  }
}

// Apaga o vídeo do lote (do Blob ou, nos antigos, do GridFS). Nunca lança erro.
export async function removeLotVideo(video) {
  if (!video) return;
  if (!video.url) return removeMediaFile(video.file);
  try {
    await del(video.url);
  } catch (e) {
    console.error("Não foi possível apagar o vídeo", video.url, "-", e.message);
  }
}
