import { fail, json, readJson, requireTab, serverError, text } from "../../../../../lib/api";
import { destroyUserSessions } from "../../../../../lib/auth";
import { logEvent } from "../../../../../lib/logs";
import { ALL_TABS, OFFICE, ROLE_INFO, allowedTabs, canManageRole, canManageTabs } from "../../../../../lib/roles";
import { SESSION_COOKIE } from "../../../../../lib/session";
import { countActiveTI, getUser, restoreUser, updateUser } from "../../../../../lib/users";
import { farmsOfCriador } from "../../../../../lib/db";
import { nameError, passwordError, roleError } from "../validate";

export const runtime = "nodejs";

// Toda fazenda tem um Criador: quem é Criador de alguma fazenda não pode ser desativado nem mudar de função
function criadorComFazendas(name, farms, deactivating) {
  const list = farms.length > 3 ? `${farms.slice(0, 3).join(", ")} e mais ${farms.length - 3}` : farms.join(", ");
  return `${name} é o Criador de ${farms.length === 1 ? "1 fazenda" : `${farms.length} fazendas`} (${list}). Troque o Criador ${farms.length === 1 ? "dela" : "delas"} na aba Fazenda antes de ${deactivating ? "desativar" : "mudar a função"}.`;
}

// Log da alteração: só nomes de campos (função e situação com de→para); senha vira um registro à parte, sem valor
async function logUserChanges(request, actor, before, changes) {
  const target = { targetId: before._id.toString(), target: before.name };
  const changed = {};
  if (changes.name !== undefined && changes.name !== before.name) changed.name = true;
  if (changes.role !== undefined && changes.role !== before.role) changed.role = { from: before.role, to: changes.role };
  if (changes.tabs !== undefined && JSON.stringify(changes.tabs) !== JSON.stringify(before.tabs ?? null)) changed.tabs = { from: before.tabs ?? null, to: changes.tabs };
  const fields = Object.keys(changed);
  if (fields.length) {
    await logEvent({ type: "user.update", request, user: actor, message: `${actor.name} alterou ${fields.join(", ")} de ${before.name}`, meta: { ...target, fields, ...(changed.role && { role: changed.role }), ...(changed.tabs && { tabs: changed.tabs }) } });
  }
  if (changes.active !== undefined && changes.active !== before.active) {
    const type = changes.active ? "user.activate" : "user.deactivate";
    await logEvent({ type, level: changes.active ? "info" : "warn", request, user: actor, message: `${actor.name} ${changes.active ? "reativou" : "desativou"} ${before.name}`, meta: { ...target, active: { from: before.active, to: changes.active } } });
  }
  if (changes.password) {
    const self = actor.id === target.targetId;
    await logEvent({ type: "user.password_change", level: self ? "info" : "warn", request, user: actor, message: self ? `${actor.name} trocou a própria senha` : `${actor.name} trocou a senha de ${before.name}`, meta: { ...target, self } });
  }
}

// Altera nome, função, situação (ativo/inativo) ou senha de um usuário
export async function PATCH(request, { params }) {
  const { user: actor, denied } = await requireTab(request, ["admin"], OFFICE);
  if (denied) return denied;
  const { id } = await params;
  if (String(id).startsWith("env:")) return fail("Contas do sistema são definidas no servidor (.env) e não podem ser alteradas aqui.", 400);

  const b = await readJson(request);
  if (!b || typeof b !== "object") return fail("Dados inválidos.", 400);
  const changes = {};
  if (b.name !== undefined) {
    changes.name = text(b.name).replace(/\s+/g, " ");
    const err = nameError(changes.name);
    if (err) return json({ error: err, fields: { name: err } }, 400);
  }
  if (b.role !== undefined) {
    changes.role = text(b.role);
    const err = roleError(changes.role);
    if (err) return json({ error: err, fields: { role: err } }, 400);
  }
  // abas: lista personalizada ou null (padrão da função). Conferidas depois de saber a função final.
  if (b.tabs !== undefined) {
    if (b.tabs !== null && (!Array.isArray(b.tabs) || b.tabs.some((t) => !ALL_TABS.includes(t)))) return fail("Abas inválidas.", 400);
    changes.tabs = b.tabs === null ? null : ALL_TABS.filter((t) => b.tabs.includes(t));
  }
  if (b.active !== undefined) {
    if (typeof b.active !== "boolean") return fail("Situação inválida.", 400);
    changes.active = b.active;
  }
  if (b.password !== undefined && b.password !== "") {
    if (typeof b.password !== "string") return fail("Senha inválida.", 400);
    const err = passwordError(b.password);
    if (err) return json({ error: err, fields: { password: err } }, 400);
    changes.password = b.password;
  }
  if (!Object.keys(changes).length) return fail("Nada para alterar.", 400);

  try {
    const target = await getUser(id);
    if (!target) return fail("Usuário não encontrado.", 404);
    const self = actor.id === target._id.toString();

    // clientes do site são administrados em Admin › Cadastros e acessos (só TI)
    if (target.role === "CLIENTE") return fail("Clientes do site são administrados em Admin › Cadastros e acessos.", 403);
    // Administrativo não mexe em TI nem promove alguém a TI
    if (!canManageRole(actor.role, target.role) || (changes.role && !canManageRole(actor.role, changes.role))) {
      return fail("Só a TI pode alterar usuários de TI.", 403);
    }
    if (changes.tabs !== undefined) {
      const role = changes.role ?? target.role;
      // TI e Administrativo veem sempre todas as abas: ninguém muda as abas deles
      if (!canManageTabs(actor.role, target.role) || !canManageTabs(actor.role, role)) return fail("TI e Administrativo veem sempre todas as abas.", 400);
      if (changes.tabs) {
        if (!changes.tabs.length) return json({ error: "Deixe pelo menos uma aba.", fields: { tabs: "Deixe pelo menos uma aba." } }, 400);
        const ok = allowedTabs(role);
        if (changes.tabs.some((t) => !ok.includes(t))) return fail("Aba não permitida para esta função.", 400);
        // igual ao padrão da função: guarda como padrão (acompanha a função se ela mudar)
        if (changes.tabs.join() === ROLE_INFO[role].tabs.join()) changes.tabs = null;
      }
    }
    if (self && changes.active === false) return fail("Você não pode desativar o próprio usuário.", 400);
    if (self && changes.role && changes.role !== target.role) return fail("Você não pode mudar a própria função.", 400);

    // nunca deixar o sistema sem nenhum TI ativo
    const losesTI = target.role === "TI" && target.active && (changes.active === false || (changes.role && changes.role !== "TI"));
    if (losesTI && (await countActiveTI(id)) < 1) return fail("É preciso manter pelo menos um usuário de TI ativo.", 409);

    const leavesCriador = target.role === "CRIADOR" && ((target.active && changes.active === false) || (changes.role && changes.role !== "CRIADOR"));
    if (leavesCriador) {
      const farms = await farmsOfCriador(id);
      if (farms.length) return fail(criadorComFazendas(target.name, farms, changes.active === false), 409);
    }

    const { user, before } = await updateUser(id, changes);
    // duas pessoas tirando o TI uma da outra ao mesmo tempo: confere de novo e desfaz se ficou sem TI
    // (desfaz tudo o que esta alteração mexeu — nome, senha etc. —, não só função e situação)
    if (losesTI && (await countActiveTI()) < 1) {
      await restoreUser(before, changes);
      return fail("É preciso manter pelo menos um usuário de TI ativo.", 409);
    }
    // vinculado a uma fazenda no mesmo instante: confere de novo e desfaz (o cadastro da fazenda trava o usuário na transação)
    if (leavesCriador) {
      const farms = await farmsOfCriador(id);
      if (farms.length) {
        await restoreUser(before, changes);
        return fail(criadorComFazendas(target.name, farms, changes.active === false), 409);
      }
    }
    // desativado ou senha trocada por outra pessoa: derruba todas as sessões abertas dele.
    // Trocou a própria senha: derruba as outras sessões e mantém só esta.
    if (changes.active === false || (changes.password && !self)) await destroyUserSessions(target.cpf);
    else if (changes.password && self) await destroyUserSessions(target.cpf, request.cookies.get(SESSION_COOKIE)?.value);
    await logUserChanges(request, actor, before, changes);
    return json(user);
  } catch (e) {
    if (e.status) return fail(e.message, e.status);
    return serverError(e);
  }
}
