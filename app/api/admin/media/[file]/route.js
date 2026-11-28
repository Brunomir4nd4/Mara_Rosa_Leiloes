import { inlineDisposition, serveFile } from "../../../../../lib/files";
import { fail, requireUser, serverError } from "../../../../../lib/api";
import { gtaFileOwner, ownerHasMedia } from "../../../../../lib/db";
import { OFFICE, STAFF } from "../../../../../lib/roles";

export const runtime = "nodejs";

// Fotos e vídeos do desembarque são privados: só com login.
// - Fotos de perfil: visíveis para todos os usuários logados (aparecem no chat).
// - Arquivos do chat: nunca por aqui (só por /api/chat/file, que confere quem participa da conversa).
// - O Criador abre apenas os anexos dos refugos dele.
// - Anexos da GTA ("gta-*"): só a equipe. GTA do desembarque: TI, Administrativo e Curral;
//   GTA da retirada: só o escritório (TI e Administrativo). Arquivo sem registro dono: 404.
// no-cache: o navegador sempre confere o login antes de reaproveitar a cópia.
export async function GET(request, { params }) {
  const { user, denied } = await requireUser(request);
  if (denied) return denied;

  const { file } = await params;
  try {
    if (file.startsWith("chat-")) return fail("Arquivo não encontrado.", 404);
    if (file.startsWith("gta-")) {
      if (!STAFF.includes(user.role)) return fail("Arquivo não encontrado.", 404);
      const owner = await gtaFileOwner(file);
      if (!owner || (owner.kind === "pickup" && !OFFICE.includes(user.role))) return fail("Arquivo não encontrado.", 404);
      // PDF abre no navegador, com o nome original
      return await serveFile(request, file, "private, no-cache", { "Content-Disposition": inlineDisposition(owner.name) });
    }
    if (user.role === "CRIADOR" && !file.startsWith("avatar-") && !(await ownerHasMedia(user.id, file))) {
      return fail("Arquivo não encontrado.", 404);
    }
    return await serveFile(request, file, "private, no-cache");
  } catch (e) {
    return serverError(e);
  }
}
