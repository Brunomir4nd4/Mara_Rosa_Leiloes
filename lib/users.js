// Usuários do painel (coleção "users"). Só no servidor.
// As contas do ADMIN_ACCOUNTS (.env) continuam valendo como "contas do sistema" (função TI):
// garantem acesso mesmo com o banco vazio e não aparecem para edição.
import { ObjectId } from "mongodb";
import { createHash } from "node:crypto";
import { getDb } from "./mongodb";
import { hashPassword, loadAccounts } from "./password";
import { formatCpf } from "./cpf";
import { CLIENT_ROLE, ROLES } from "./roles";
import { avatarMap } from "./profiles";

// id estável das contas do .env, sem colisão e sem revelar o CPF
const envId = (cpf) => `env:${createHash("sha256").update(cpf).digest("hex").slice(0, 16)}`;

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

let setup;
async function users() {
  const col = (await getDb()).collection("users");
  setup ??= col.createIndex({ cpf: 1 }, { unique: true }).catch((e) => { setup = undefined; throw e; });
  await setup;
  return col;
}

// Usuário para a aba Admin: sem o hash da senha. O CPF vai COMPLETO (só formatado como 000.000.000-00,
// não mascarado) — por isso esta lista só sai para quem gerencia usuários.
const publicUser = ({ _id, passwordHash, ...u }) => ({ id: _id.toString(), ...u, cpf: formatCpf(u.cpf) });

// Só a equipe (clientes cadastrados pelo site ficam em "Cadastros e acessos", só para o TI)
export async function listUsers() {
  const col = await users();
  const raw = await col.find({ role: { $ne: CLIENT_ROLE } }).sort({ createdAt: 1 }).toArray();
  const envCpfs = [...loadAccounts().keys()].filter((cpf) => !raw.some((u) => u.cpf === cpf));
  const photos = await avatarMap([...envCpfs, ...raw.map((u) => u.cpf)]);
  const db = raw.map((u) => ({ ...publicUser(u), avatar: photos.get(u.cpf) ?? null }));
  const system = envCpfs.map((cpf) => ({
    id: envId(cpf), cpf: formatCpf(cpf), name: "Conta do sistema", role: "TI", active: true, system: true, avatar: photos.get(cpf) ?? null,
  }));
  return [...system, ...db];
}

// Usuário ativo pelo CPF (para login e sessão): { cpf, name, role, passwordHash, system }
export async function findLoginUser(cpf) {
  const col = await users();
  const u = await col.findOne({ cpf });
  if (u) return u.active ? { ...u, id: u._id.toString() } : null;
  const hash = loadAccounts().get(cpf);
  return hash ? { cpf, name: "Conta do sistema", role: "TI", passwordHash: hash, system: true, id: envId(cpf) } : null;
}

export async function createUser({ name, cpf, role, password }) {
  if (!ROLES.includes(role)) throw httpError("Função inválida.", 400);
  if (loadAccounts().has(cpf)) throw httpError("Este CPF já é uma conta do sistema (.env).", 409);
  const col = await users();
  const doc = { name, cpf, role, active: true, passwordHash: await hashPassword(password), createdAt: new Date() };
  try {
    const { insertedId } = await col.insertOne(doc);
    return publicUser({ _id: insertedId, ...doc });
  } catch (e) {
    if (e.code === 11000) throw httpError("Já existe um usuário com este CPF.", 409);
    throw e;
  }
}

export async function getUser(id) {
  const _id = typeof id === "string" && ObjectId.isValid(id) ? new ObjectId(id) : null;
  if (!_id) return null;
  return (await users()).findOne({ _id });
}

// Altera nome, função, abas, situação (ativo) e/ou senha
export async function updateUser(id, changes) {
  const target = await getUser(id);
  if (!target) throw httpError("Usuário não encontrado.", 404);
  const set = {};
  if (changes.name != null) set.name = changes.name;
  const unset = {};
  if (changes.role != null) {
    if (!ROLES.includes(changes.role)) throw httpError("Função inválida.", 400);
    set.role = changes.role;
    // mudou de função sem escolher as abas: volta ao padrão da nova função
    if (changes.role !== target.role && changes.tabs === undefined) unset.tabs = "";
  }
  // abas personalizadas (lista) ou null = padrão da função
  if (changes.tabs !== undefined) {
    if (changes.tabs === null) unset.tabs = "";
    else set.tabs = changes.tabs;
  }
  if (changes.active != null) set.active = Boolean(changes.active);
  if (changes.password) set.passwordHash = await hashPassword(changes.password);
  set.updatedAt = new Date();
  const col = await users();
  const updated = await col.findOneAndUpdate({ _id: target._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { returnDocument: "after" });
  // nome do Criador também aparece nos refugos vinculados a ele
  if (set.name && updated.role === "CRIADOR") {
    const db = await getDb();
    // refugos de leilões finalizados ficam com o nome da época (registros travados)
    await db.collection("entries").updateMany({ ownerId: target._id.toString(), locked: { $ne: true } }, { $set: { ownerName: set.name } });
    await db.collection("farms").updateMany({ criadorId: target._id.toString() }, { $set: { criadorName: set.name } });
  }
  return { user: publicUser(updated), before: target };
}

// Desfaz um updateUser: volta ao valor de `before` (documento lido antes) só os campos que `changes` mexeu,
// para não apagar o que outra pessoa salvou no mesmo instante em outros campos.
// Campo que não existia antes é removido (ex.: updatedAt de um usuário nunca alterado).
function touchedFields(changes) {
  const f = ["updatedAt"];
  if (changes.name != null) f.push("name");
  if (changes.role != null) f.push("role", "tabs");
  if (changes.tabs !== undefined && !f.includes("tabs")) f.push("tabs");
  if (changes.active != null) f.push("active");
  if (changes.password) f.push("passwordHash");
  return f;
}
export async function restoreUser(before, changes) {
  const set = {};
  const unset = {};
  for (const k of touchedFields(changes)) {
    if (k in before) set[k] = before[k];
    else unset[k] = "";
  }
  const col = await users();
  await col.updateOne({ _id: before._id }, { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) });
  // o nome também foi copiado para refugos e fazendas se a pessoa virou Criador nesta alteração
  if (changes.name != null && before.name != null) {
    const db = await getDb();
    const id = before._id.toString();
    await db.collection("entries").updateMany({ ownerId: id, locked: { $ne: true } }, { $set: { ownerName: before.name } });
    await db.collection("farms").updateMany({ criadorId: id }, { $set: { criadorName: before.name } });
  }
}

// Quantos TI ativos existem (banco + contas do sistema) — para nunca ficar sem acesso total
export async function countActiveTI(excludeId) {
  const col = await users();
  const filter = { role: "TI", active: true };
  if (excludeId) filter._id = { $ne: new ObjectId(excludeId) };
  // contas do .env que também existem no banco valem pelo cadastro do banco (não contam duas vezes)
  const envCpfs = [...loadAccounts().keys()];
  const inDb = new Set((await col.find({ cpf: { $in: envCpfs } }, { projection: { cpf: 1 } }).toArray()).map((u) => u.cpf));
  return (await col.countDocuments(filter)) + envCpfs.filter((c) => !inDb.has(c)).length;
}

// Criadores ativos, para vincular refugos (só id e nome)
export async function listCriadores() {
  const col = await users();
  return (await col.find({ role: "CRIADOR", active: true }, { projection: { name: 1 } }).sort({ name: 1 }).toArray())
    .map((u) => ({ id: u._id.toString(), name: u.name }));
}

// Vendedores (usuários Pista ativos), para o escritório escolher/corrigir o vendedor do lote
export async function listSellers() {
  const col = await users();
  return (await col.find({ role: "PISTA", active: true }, { projection: { name: 1 } }).sort({ name: 1 }).toArray())
    .map((u) => ({ id: u._id.toString(), name: u.name }));
}

// ---------- Chat ----------
// Todos os usuários ativos da equipe (banco + contas do .env), para a lista de contatos do chat.
// Clientes nunca aparecem no chat interno.
export async function listContacts() {
  const col = await users();
  const raw = await col.find({ active: true, role: { $ne: CLIENT_ROLE } }, { projection: { name: 1, role: 1, cpf: 1 } }).sort({ name: 1 }).toArray();
  const envCpfs = [...loadAccounts().keys()].filter((cpf) => !raw.some((u) => u.cpf === cpf));
  const photos = await avatarMap([...envCpfs, ...raw.map((u) => u.cpf)]);
  return [
    ...envCpfs.map((cpf) => ({ id: envId(cpf), name: "Conta do sistema", role: "TI", avatar: photos.get(cpf) ?? null })),
    ...raw.map((u) => ({ id: u._id.toString(), name: u.name, role: u.role, avatar: photos.get(u.cpf) ?? null })),
  ];
}

// Um usuário ativo pelo id (banco ou conta do .env) — para validar conversas
export async function getChatUser(id) {
  if (typeof id !== "string") return null;
  if (id.startsWith("env:")) {
    const cpf = [...loadAccounts().keys()].find((c) => envId(c) === id);
    return cpf ? { id, name: "Conta do sistema", role: "TI" } : null;
  }
  const u = await getUser(id);
  return u && u.active && u.role !== CLIENT_ROLE ? { id: u._id.toString(), name: u.name, role: u.role } : null;
}

// ---------- Clientes (cadastro pelo site) ----------
const isEnvCpf = (cpf) => loadAccounts().has(cpf);

// Cria o cliente. Lança 409 se o CPF já tem cadastro (ou é conta do sistema).
export async function createClient({ name, cpf, phone, email, password }) {
  const col = await users();
  if (isEnvCpf(cpf)) {
    // mesmo trabalho de um CPF comum (consulta ao banco + hash da senha): o tempo não revela as contas do sistema
    await col.findOne({ cpf }, { projection: { _id: 1 } });
    await hashPassword(password);
    throw httpError("CPF_TAKEN", 409);
  }
  const now = new Date();
  const doc = {
    name, cpf, role: CLIENT_ROLE, active: true, source: "cadastro",
    phone, email: email || null, passwordHash: await hashPassword(password),
    consentAt: now, createdAt: now, loginCount: 0,
  };
  try {
    const { insertedId } = await col.insertOne(doc);
    return { ...doc, _id: insertedId, id: insertedId.toString() };
  } catch (e) {
    if (e.code === 11000) throw httpError("CPF_TAKEN", 409);
    throw e;
  }
}

// Registra o acesso (último login, IP e contagem) numa única operação atômica.
// Contas do sistema (.env) não têm documento no banco: não registram nada aqui.
export async function recordLogin(user, ip) {
  if (!user || user.system || !user._id) return;
  const col = await users();
  await col.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date(), lastLoginIp: ip || null }, $inc: { loginCount: 1 } });
}

// Clientes para o painel "Cadastros e acessos" (sem hash da senha), mais recentes primeiro
export async function listClients(limit = 2000) {
  const col = await users();
  const raw = await col.find({ role: CLIENT_ROLE }, { projection: { passwordHash: 0 } }).sort({ createdAt: -1 }).limit(limit).toArray();
  return raw.map(({ _id, ...u }) => ({ id: _id.toString(), ...u }));
}

// Nomes e funções dos usuários do banco por CPF (para a lista "quem está acessando agora")
export async function usersByCpf(cpfs) {
  const col = await users();
  const raw = await col.find({ cpf: { $in: cpfs } }, { projection: { name: 1, role: 1, cpf: 1 } }).toArray();
  const map = new Map(raw.map((u) => [u.cpf, { id: u._id.toString(), name: u.name, role: u.role }]));
  for (const cpf of cpfs) {
    if (!map.has(cpf) && isEnvCpf(cpf)) map.set(cpf, { id: envId(cpf), name: "Conta do sistema", role: "TI", system: true });
  }
  return map;
}

// Ativa/desativa um cliente. Devolve { before, after } ou null se não é cliente.
// Exclui um cliente (cadastro feito pelo site) — libera o CPF para o dono verdadeiro ou para a equipe.
// Só apaga usuários com função CLIENTE. Devolve o documento apagado (ou null).
export async function deleteClient(id) {
  const col = await users();
  const _id = ObjectId.isValid(id) ? new ObjectId(id) : null;
  if (!_id) return null;
  return col.findOneAndDelete({ _id, role: "CLIENTE" });
}

export async function setClientActive(id, active) {
  const target = await getUser(id);
  if (!target || target.role !== CLIENT_ROLE) return null;
  const col = await users();
  const after = await col.findOneAndUpdate({ _id: target._id }, { $set: { active: Boolean(active), updatedAt: new Date() } }, { returnDocument: "after", projection: { passwordHash: 0 } });
  return { before: target, after };
}
