import { inlineDisposition, serveFile } from "../../../../../lib/files";
import { fail, requireUser, serverError } from "../../../../../lib/api";
import { gtaFileOwner, ownerHasMedia } from "../../../../../lib/db";
import { STAFF, seesFullData } from "../../../../../lib/roles";

export const runtime = "nodejs";

// Fotos e vídeos do desembarque são privados: só com login.
// - Fotos de perfil: visíveis para todos os usuários logados (aparecem no chat).
// - Arquivos do chat: nunca por aqui (só por /api/chat/file, que confere quem participa da conversa).
// - Quem não recebe os registros completos (ex.: Criador) abre apenas os anexos dos refugos dele.
// - Anexos da GTA ("gta-*"): GTA do desembarque: quem tem a aba Desembarque;
//   GTA da retirada: quem tem a aba Retirada. Arquivo sem registro dono: 404.
// no-cache: o navegador sempre confere o login antes de reaproveitar a cópia.
export async function GET(request, { params }) {
  const { user, denied } = await requireUser(request);
  if (denied) return denied;

  const { file } = await params;
  try {
    if (file.startsWith("chat-")) return fail("Arquivo não encontrado.", 404);
    if (file.startsWith("gta-")) {
      // GTA do desembarque: quem tem a aba Desembarque; GTA da retirada: quem tem a aba Retirada
      const owner = await gtaFileOwner(file);
      if (!owner || !user.tabs.includes(owner.kind === "pickup" ? "pickup" : "cattle")) return fail("Arquivo não encontrado.", 404);
      // PDF abre no navegador, com o nome original
      return await serveFile(request, file, "private, no-cache", { "Content-Disposition": inlineDisposition(owner.name) });
    }
    // vê todos os anexos quem recebe os registros completos (Fazenda, Desembarque, Lotes, Retirada ou escritório)
    // ou a equipe na aba Refugos; os demais (ex.: Criador) só os dos refugos dele
    const seesAll = seesFullData(user) || (STAFF.includes(user.role) && user.tabs.includes("refugos"));
    if (!seesAll && !file.startsWith("avatar-") && !(await ownerHasMedia(user.id, file))) {
      return fail("Arquivo não encontrado.", 404);
    }
    return await serveFile(request, file, "private, no-cache");
  } catch (e) {
    return serverError(e);
  }
}
