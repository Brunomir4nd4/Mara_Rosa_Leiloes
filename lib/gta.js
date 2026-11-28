// Envio do anexo da GTA (Guia de Trânsito Animal) — usado no desembarque e na retirada.
// Corpo da requisição = arquivo bruto; Content-Type = tipo do arquivo; X-File-Name = nome original (URI-encoded).
// Grava no GridFS com prefixo "gta" (ex.: gta-<uuid>.pdf). A rota confere a trava do leilão ANTES de chamar.
import { saveUpload } from "./files";
import { GTA_FILE_TYPES, GTA_MAX_BYTES } from "./transport";

// Devolve { gta: { file, type, size, name, uploadedAt } } ou { error, status }
export async function receiveGtaFile(request) {
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = GTA_FILE_TYPES[type];
  if (!ext) return { error: "Formato não suportado. Envie a GTA em PDF, JPG, PNG ou WEBP.", status: 415 };

  // nome original (só para exibir); malformado vira vazio em vez de erro
  let name = "";
  try { name = decodeURIComponent(request.headers.get("x-file-name") || "").slice(0, 120); } catch { name = ""; }

  const saved = await saveUpload(request, { prefix: "gta", ext, maxBytes: GTA_MAX_BYTES, tooLarge: "Arquivo da GTA acima de 10 MB." });
  if (saved.error) return saved;
  return { gta: { file: saved.file, type, size: saved.size, name, uploadedAt: new Date().toISOString() } };
}
