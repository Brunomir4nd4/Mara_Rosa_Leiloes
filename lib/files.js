// Fotos e vídeos guardados no próprio MongoDB (GridFS, bucket "media").
// Não usa o disco do servidor: funciona em hospedagem sem disco persistente (ex.: Vercel).
// Atenção: na Vercel o corpo de cada requisição tem limite de ~4,5 MB. Por isso o vídeo do lote vai
// direto do navegador para o Vercel Blob (lib/blob.js); os demais envios ainda passam por aqui.
import { randomUUID } from "node:crypto";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { GridFSBucket } from "mongodb";
import { getDb } from "./mongodb";

// Tipos aceitos nos anexos do desembarque (refugo)
export const MEDIA_TYPES = {
  "image/jpeg": { ext: "jpg", kind: "photo" },
  "image/png": { ext: "png", kind: "photo" },
  "image/webp": { ext: "webp", kind: "photo" },
  "video/mp4": { ext: "mp4", kind: "video" },
  "video/webm": { ext: "webm", kind: "video" },
  "video/quicktime": { ext: "mov", kind: "video" },
};
export const MAX_PHOTO = 15 * 1024 * 1024; // 15 MB
export const MAX_VIDEO = 500 * 1024 * 1024; // 500 MB

// PDF só existe nos anexos de GTA ("gta-<uuid>.pdf"); os anexos do desembarque continuam só foto/vídeo (MEDIA_TYPES)
const MIME_BY_EXT = { ...Object.fromEntries(Object.entries(MEDIA_TYPES).map(([mime, t]) => [t.ext, mime])), pdf: "application/pdf" };
// nomes gerados pelo sistema (nunca vêm do usuário): "desembarque-photo-<uuid>.jpg", "lote-12-<uuid>.mp4", "gta-<uuid>.pdf"
export const FILE_RE = /^[a-z0-9-]+\.(jpg|png|webp|mp4|webm|mov|pdf)$/;

// Assinatura do conteúdo (primeiros bytes) de cada formato: o Content-Type vem do navegador e pode mentir
const at = (buf, off, bytes) => buf.length >= off + bytes.length && bytes.every((b, i) => buf[off + i] === b);
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const MOV_BOXES = ["ftyp", "moov", "mdat", "wide", "free", "skip", "pnot"].map(ascii);
const SIGNATURE = {
  jpg: (h) => at(h, 0, [0xff, 0xd8, 0xff]),
  png: (h) => at(h, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  webp: (h) => at(h, 0, ascii("RIFF")) && at(h, 8, ascii("WEBP")),
  mp4: (h) => at(h, 4, ascii("ftyp")),
  mov: (h) => MOV_BOXES.some((box) => at(h, 4, box)),
  webm: (h) => at(h, 0, [0x1a, 0x45, 0xdf, 0xa3]),
  pdf: (h) => h.subarray(0, 1024).includes("%PDF-"), // o cabeçalho pode vir depois de alguns bytes
};
const HEAD = { pdf: 1024 }; // bytes necessários para conferir (os demais: 12)
export const BAD_FORMAT = "O arquivo está corrompido ou não é do formato informado. Envie o arquivo original.";
export const headBytes = (ext) => HEAD[ext] ?? 12;
// Os primeiros bytes batem com o formato? (usado também no vídeo que vai direto para o Vercel Blob)
export const matchesFormat = (ext, head) => !SIGNATURE[ext] || SIGNATURE[ext](Buffer.from(head));

async function bucket() {
  return new GridFSBucket(await getDb(), { bucketName: "media" });
}

// Grava o corpo da requisição no GridFS, em streaming, respeitando o limite.
// Devolve { file, size } ou { error, status }.
export async function saveUpload(request, { prefix, ext, maxBytes, tooLarge }) {
  if (!request.body) return { error: "Nenhum arquivo enviado.", status: 400 };
  if (Number(request.headers.get("content-length")) > maxBytes) return { error: tooLarge, status: 413 };

  const file = `${prefix}-${randomUUID()}.${ext}`;
  const upload = (await bucket()).openUploadStream(file, { metadata: { contentType: MIME_BY_EXT[ext] } });
  let bytes = 0;
  // confere o conteúdo assim que chegam bytes suficientes (ou no fim, se o arquivo for menor).
  // Conteúdo errado: segue lendo e descarta o resto (interromper a leitura no meio derruba a conexão).
  const check = SIGNATURE[ext];
  const need = headBytes(ext);
  let head = Buffer.alloc(0);
  let checked = !check;
  let bad = false;
  const limit = new Transform({
    transform(chunk, _enc, cb) {
      bytes += chunk.length;
      if (bytes > maxBytes) return cb(new Error("TOO_LARGE"));
      if (!checked) {
        head = Buffer.concat([head, chunk.subarray(0, need - head.length)]);
        if (head.length >= need) { checked = true; bad = !check(head); }
      }
      cb(null, bad ? undefined : chunk);
    },
    flush(cb) {
      if (!checked) bad = !check(head);
      cb();
    },
  });

  try {
    await pipeline(Readable.fromWeb(request.body), limit, upload);
  } catch (e) {
    await upload.abort().catch(() => {});
    await removeMediaFile(file);
    if (e.message === "TOO_LARGE") return { error: tooLarge, status: 413 };
    console.error("Falha no envio do arquivo:", e.message);
    return { error: "O envio foi interrompido. Tente de novo.", status: 500 };
  }
  if (!bytes) {
    await removeMediaFile(file);
    return { error: "Arquivo vazio.", status: 400 };
  }
  if (bad) {
    await removeMediaFile(file);
    return { error: BAD_FORMAT, status: 415 };
  }
  return { file, size: bytes };
}

// Nunca lança erro: a limpeza de um arquivo antigo não pode desfazer uma operação que já deu certo
export async function removeMediaFile(file) {
  if (!file || !FILE_RE.test(file)) return;
  try {
    const b = await bucket();
    for (const f of await b.find({ filename: file }).toArray()) await b.delete(f._id).catch(() => {});
  } catch (e) {
    console.error("Não foi possível apagar o arquivo", file, "-", e.message);
  }
}

// Content-Disposition "inline" com o nome original (o PDF abre no navegador; acentos vão no filename*)
export function inlineDisposition(name) {
  const clean = String(name || "").replace(/[\u0000-\u001f"\\]/g, "").slice(0, 120);
  if (!clean) return "inline";
  const ascii = clean.normalize("NFD").replace(/[^\x20-\x7e]/g, "") || "arquivo";
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}

// Entrega o arquivo com suporte a Range (vídeo pode avançar/voltar sem baixar tudo)
// extra: cabeçalhos a mais (ex.: Content-Disposition do anexo da GTA)
export async function serveFile(request, file, cache, extra = {}) {
  if (!FILE_RE.test(file)) return new Response("Not found", { status: 404 });
  const b = await bucket();
  const doc = (await b.find({ filename: file }).sort({ uploadDate: -1 }).limit(1).toArray())[0];
  if (!doc) return new Response("Not found", { status: 404 });

  const size = doc.length;
  const headers = {
    "Content-Type": doc.metadata?.contentType ?? MIME_BY_EXT[file.split(".").pop()] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": cache,
    // o navegador respeita o Content-Type (não "adivinha" HTML/script dentro de um anexo)
    "X-Content-Type-Options": "nosniff",
    ...extra,
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") || "");
  if (range) {
    let start = range[1] === "" ? size - Number(range[2]) : Number(range[1]);
    let end = range[1] !== "" && range[2] !== "" ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(end, size - 1);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const stream = b.openDownloadStream(doc._id, { start, end: end + 1 }); // `end` do GridFS é exclusivo
    return new Response(Readable.toWeb(stream), {
      status: 206,
      headers: { ...headers, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` },
    });
  }
  return new Response(Readable.toWeb(b.openDownloadStream(doc._id)), { headers: { ...headers, "Content-Length": String(size) } });
}
