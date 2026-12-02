import { fail, json, requireTab, serverError } from "../../../../../../lib/api";
import { canAccess, isGroupId, updateGroup } from "../../../../../../lib/chat";
import { logEvent } from "../../../../../../lib/logs";
import { sender } from "../../../access";

export const runtime = "nodejs";

// Sair do grupo (qualquer participante)
export async function POST(request, { params }) {
  const { user, denied } = await requireTab(request, ["chat"]);
  if (denied) return denied;
  const chatId = `g|${(await params).id}`;
  try {
    if (!isGroupId(chatId) || !(await canAccess(chatId, user.id))) return fail("Grupo não encontrado.", 404);
    await updateGroup(chatId, { remove: [user.id] }, sender(user), new Map());
    await logEvent({ type: "chat.group_leave", request, user, message: `${user.name} saiu de um grupo do chat`, meta: { chatId } });
    return json({ ok: true });
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
