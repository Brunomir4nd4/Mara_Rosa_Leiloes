import { fail, json, readJson, requireUser, serverError } from "../../../../../lib/api";
import { destroyUserSessions } from "../../../../../lib/auth";
import { logEvent } from "../../../../../lib/logs";
import { CLIENT_ROLE, TI_ONLY } from "../../../../../lib/roles";
import { deleteClient, getUser, setClientActive } from "../../../../../lib/users";
import { deleteProfile } from "../../../../../lib/profiles";
import { removeMediaFile } from "../../../../../lib/files";

export const runtime = "nodejs";

const ACTIONS = ["deactivate", "activate", "end_sessions", "delete"];

// Ações do TI sobre um cliente: desativar (também encerra as sessões), reativar e encerrar sessões.
// Só vale para clientes; a equipe continua sendo gerida em Admin → Usuários.
export async function POST(request, { params }) {
  const { user: actor, denied } = await requireUser(request, TI_ONLY);
  if (denied) return denied;
  const { id } = await params;
  const b = await readJson(request);
  const action = b?.action;
  if (!ACTIONS.includes(action)) return fail("Ação inválida.", 400);

  try {
    const target = await getUser(id);
    if (!target || target.role !== CLIENT_ROLE) return fail("Cliente não encontrado.", 404);
    const meta = { targetId: target._id.toString(), target: target.name, role: CLIENT_ROLE };

    // excluir: libera o CPF (ex.: alguém cadastrou o CPF de outra pessoa). Encerra as sessões antes.
    if (action === "delete") {
      // ordem: 1) apaga o cadastro (login deixa de funcionar); 2) encerra as sessões; 3) apaga o perfil e a foto (ligados ao CPF).
      // Assim nenhuma sessão criada no meio do caminho sobrevive para uma conta nova com o mesmo CPF.
      const removed = await deleteClient(id);
      if (!removed) return fail("Cliente não encontrado.", 404);
      await destroyUserSessions(target.cpf);
      const oldAvatar = await deleteProfile(target.cpf).catch(() => null);
      if (oldAvatar?.file) await removeMediaFile(oldAvatar.file);
      await logEvent({ type: "user.delete", level: "warn", request, user: actor, message: `${actor.name} excluiu o cliente ${target.name}`, meta });
      return json({ ok: true, id: meta.targetId, deleted: true });
    }

    if (action === "end_sessions") {
      await destroyUserSessions(target.cpf);
      await logEvent({ type: "auth.sessions_ended", level: "warn", request, user: actor, message: `${actor.name} encerrou as sessões do cliente ${target.name}`, meta });
      return json({ ok: true, id: meta.targetId, active: Boolean(target.active), sessions: 0 });
    }

    const active = action === "activate";
    const res = await setClientActive(id, active);
    if (!res) return fail("Cliente não encontrado.", 404);
    if (!active) await destroyUserSessions(target.cpf); // desativado sai na hora
    if (res.before.active !== active) {
      await logEvent({
        type: active ? "user.activate" : "user.deactivate", level: active ? "info" : "warn", request, user: actor,
        message: `${actor.name} ${active ? "reativou" : "desativou"} o cliente ${target.name}`,
        meta: { ...meta, active: { from: Boolean(res.before.active), to: active } },
      });
    }
    return json({ ok: true, id: meta.targetId, active, ...(active ? {} : { sessions: 0 }) });
  } catch (e) {
    return serverError(e);
  }
}
