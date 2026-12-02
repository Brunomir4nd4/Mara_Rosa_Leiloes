// Acesso aos dados no MongoDB (conexão em lib/mongodb.js). Arquivos (fotos/vídeos) ficam no GridFS (lib/files.js).
//
// Coleções:
//   farms    → fazendas (com dados do titular — nunca vão para o público). Nome único (sem diferenciar maiúsculas/acentos).
//   entries  → registros do desembarque (gado que chegou de cada fazenda).
//              kind NORMAL ou REFUGO (com motivo, observação e anexos). `lotId` marca em qual lote o registro está.
//   lots     → lote do quadro (1..totalLots) vinculado a uma fazenda e a registros dela (+ resultado da pista)
//   auctions → leilões (nome, data, situação ANDAMENTO/FINALIZADO e quantidade de lotes). Cada leilão tem seus
//              próprios lotes 1..totalLots: lotes, desembarques e retiradas guardam o `auctionId`.
//   settings → marcas de migração (o antigo { _id: "leilao", totalLots } virou o primeiro leilão)
//   pickups  → retiradas do gado pelo comprador (lote arrematado). `lots.heads` = cabeças do lote (do desembarque)
//              e `lots.pickedUp` = já retiradas; saldo = heads − pickedUp (nunca negativo)
//
// Os documentos vão para o front com `id` (texto) no lugar de `_id`, como já fazia a API de fazendas.
import { ObjectId } from "mongodb";
import { getClient, getDb } from "./mongodb";
import { withId } from "./api";
import { DEFAULT_TOTAL_LOTS, MAX_LOTS, refugoCodes } from "./catalog";
import { publicStatus } from "./pista";

function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

const toObjectId = (id) => (typeof id === "string" && ObjectId.isValid(id) ? new ObjectId(id) : null);

// Comparação de nome de fazenda sem diferenciar maiúsculas/acentos
const SAME_NAME = { locale: "pt", strength: 1 };

// Índices e ajustes feitos uma vez por processo
let setup;
async function collections() {
  const db = await getDb();
  const c = {
    farms: db.collection("farms"),
    entries: db.collection("entries"),
    lots: db.collection("lots"),
    settings: db.collection("settings"),
    pickups: db.collection("pickups"),
    auctions: db.collection("auctions"),
  };
  setup ??= (async () => {
    await Promise.all([
      c.entries.createIndex({ farm: 1 }),
      c.entries.createIndex({ auctionId: 1, createdAt: 1 }),
      c.pickups.createIndex({ auctionId: 1 }),
      c.auctions.createIndex({ date: -1 }),
      c.entries.createIndex({ lotId: 1 }),
      c.pickups.createIndex({ lotId: 1 }),
      // nome de fazenda único; se já existirem duplicados antigos, segue sem o índice (a checagem no código continua)
      c.farms.createIndex({ farmName: 1 }, { unique: true, collation: SAME_NAME, name: "farmName_unico" })
        .catch((err) => console.error("Índice de nome de fazenda não criado (há nomes repetidos?):", err.message)),
    ]);
    await migrateAuctions(c);
    // número do lote é único DENTRO de cada leilão (cada leilão recomeça do lote 1)
    await c.lots.createIndex({ auctionId: 1, lot: 1 }, { unique: true, name: "lote_unico_por_leilao" });
    await migrateFarmIds(c);
    await lockFinishedAuctions(c);
    // dados de antes do `lotId`/saldo: migra uma vez só (marca gravada em settings)
    const MIGRATION = "migracao-lotid-heads-v1";
    if (await c.settings.findOne({ _id: MIGRATION })) return;
    for (const lot of await c.lots.find({}, { projection: { entryIds: 1, heads: 1 } }).toArray()) {
      const ids = (lot.entryIds ?? []).map(toObjectId).filter(Boolean);
      if (ids.length) await c.entries.updateMany({ _id: { $in: ids }, lotId: { $exists: false } }, { $set: { lotId: lot._id } });
      // lotes de antes do saldo: grava a quantidade de cabeças (soma do desembarque)
      if (lot.heads == null) {
        const heads = (await c.entries.find({ _id: { $in: ids } }, { projection: { quantity: 1 } }).toArray())
          .reduce((s, e) => s + Number(e.quantity || 0), 0);
        await c.lots.updateOne({ _id: lot._id, heads: { $exists: false } }, { $set: { heads } });
      }
    }
    await c.settings.updateOne({ _id: MIGRATION }, { $set: { doneAt: new Date() } }, { upsert: true });
  })().catch((err) => { setup = undefined; throw err; });
  await setup;
  return c;
}

// Leilões: dados de antes (um leilão só) viram o primeiro leilão. Roda uma vez (marca em settings).
// Seguro com vários servidores subindo juntos (Vercel): o primeiro leilão tem _id FIXO e é criado com upsert,
// então dois servidores convergem para o mesmo documento; os updates seguintes são idempotentes.
const FIRST_AUCTION_ID = new ObjectId("000000000000000000000001");
async function migrateAuctions(c) {
  const MARK = "migracao-leiloes-v1";
  if (await c.settings.findOne({ _id: MARK })) return;
  let first = await c.auctions.find().sort({ date: 1 }).limit(1).next();
  if (!first) {
    const oldest = await c.entries.find({}, { projection: { arrivedAt: 1, createdAt: 1 } }).sort({ createdAt: 1 }).limit(1).next();
    const when = oldest ? new Date(oldest.arrivedAt ?? oldest.createdAt) : new Date();
    const total = (await c.settings.findOne({ _id: "leilao" }))?.totalLots ?? DEFAULT_TOTAL_LOTS;
    await c.auctions.updateOne(
      { _id: FIRST_AUCTION_ID },
      { $setOnInsert: { name: "Leilão Mara Rosa", date: dayOf(when), status: "ANDAMENTO", totalLots: total, createdAt: new Date() } },
      { upsert: true },
    );
    first = await c.auctions.findOne({ _id: FIRST_AUCTION_ID });
  }
  const none = { auctionId: { $exists: false } };
  await Promise.all([
    c.lots.updateMany(none, { $set: { auctionId: first._id } }),
    c.entries.updateMany(none, { $set: { auctionId: first._id } }),
    c.pickups.updateMany(none, { $set: { auctionId: first._id } }),
  ]);
  // o número do lote deixa de ser único no sistema todo (passa a ser por leilão)
  await c.lots.dropIndex("lot_1").catch(() => {});
  await c.settings.updateOne({ _id: MARK }, { $set: { doneAt: new Date(), auctionId: first._id } }, { upsert: true });
}

// Registros ligados à fazenda pelo id (farmId), não só pelo nome; registros de leilões finalizados
// ganham a trava "locked". Roda uma vez; idempotente.
async function migrateFarmIds(c) {
  // Seguro ligar pelo nome aqui: antes desta versão não existia "editar fazenda" (nomes nunca mudaram e são únicos).
  // Roda uma vez só (marca), antes de qualquer renomeação acontecer.
  const MARK = "migracao-farmid-v1";
  if (await c.settings.findOne({ _id: MARK })) return;
  for (const farm of await c.farms.find({}, { projection: { farmName: 1 } }).toArray()) {
    const q = { farm: farm.farmName, farmId: null };
    await Promise.all([
      c.entries.updateMany(q, { $set: { farmId: farm._id } }),
      c.lots.updateMany(q, { $set: { farmId: farm._id } }),
      c.pickups.updateMany(q, { $set: { farmId: farm._id } }),
    ]);
  }
  await c.settings.updateOne({ _id: MARK }, { $set: { doneAt: new Date() } }, { upsert: true });
}

// Toda subida do servidor garante a trava "locked" nos registros de leilões finalizados (idempotente).
// Assim, mesmo que uma versão antiga tenha finalizado um leilão sem travar, o registro fica travado.
async function lockFinishedAuctions(c) {
  const finished = (await c.auctions.find({ status: "FINALIZADO" }, { projection: { _id: 1 } }).toArray()).map((a) => a._id);
  if (!finished.length) return;
  const q = { auctionId: { $in: finished }, locked: { $ne: true } };
  await Promise.all([c.entries, c.lots, c.pickups].map((col) => col.updateMany(q, { $set: { locked: true } })));
}


// Registros de leilão finalizado têm "locked: true" (gravado ANTES de o leilão virar finalizado).
// Toda escrita em desembarque, lote ou retirada usa este filtro: uma gravação que chega no exato
// momento da finalização é recusada pelo próprio banco, sem janela entre "conferir" e "gravar".
const OPEN_DOC = { locked: { $ne: true } };

// ---------- Transações ----------
// Operações que mexem em vários documentos de um leilão rodam numa transação (o Atlas é replica set e suporta).
// Num MongoDB sem suporte (standalone de desenvolvimento), rodam em sequência e avisam uma vez no log.
let txSupported;
async function supportsTx() {
  if (txSupported !== undefined) return txSupported;
  const client = await getClient();
  const h = await client.db("admin").command({ hello: 1 });
  // replica set (setName) ou cluster com mongos (isdbgrid) suportam transação; standalone não
  txSupported = Boolean(h.setName) || h.msg === "isdbgrid";
  if (!txSupported) console.warn("MongoDB standalone (sem replica set): operações de leilão rodam sem transação. Em produção use replica set (o Atlas já é).");
  return txSupported;
}
async function withTx(fn) {
  if (!(await supportsTx())) return fn(undefined);
  const client = await getClient();
  const session = client.startSession();
  try {
    let out;
    await session.withTransaction(async () => { out = await fn(session); });
    return out;
  } finally {
    await session.endSession();
  }
}

// Toca (na transação) todos os leilões em andamento: renomear a fazenda ou trocar o Criador dela
// conflita com qualquer desembarque/vínculo que aconteça no mesmo instante, e um dos dois é repetido.
async function touchOpenAuctions(session) {
  const { auctions } = await collections();
  const open = (await auctions.find({ status: "ANDAMENTO" }, { session, projection: { _id: 1 } }).toArray()).map((a) => a._id);
  for (const aid of open) await auctions.updateOne({ _id: aid, status: "ANDAMENTO" }, { $inc: { rev: 1 } }, { session });
  return open;
}

// Dentro da transação: confere que o leilão está EM ANDAMENTO e marca o leilão como alterado (rev).
// Duas transações no mesmo leilão (trocar lotes, mudar a quantidade, finalizar…) entram em conflito
// e o MongoDB repete uma delas — nunca rodam "cruzadas". Devolve o leilão.
async function touchAuction(aid, session) {
  const { auctions } = await collections();
  const a = await auctions.findOneAndUpdate({ _id: aid, status: "ANDAMENTO" }, { $inc: { rev: 1 } }, { session, returnDocument: "after" });
  if (!a) await openAuction(aid.toString()); // finalizado: 409; não existe: 404
  return a;
}

/* ---------- Leilões ---------- */

const TZ = "America/Sao_Paulo";
export const dayOf = (d) => new Date(d).toLocaleDateString("sv-SE", { timeZone: TZ }); // 2026-11-28
export const AUCTION_STATUS = ["ANDAMENTO", "FINALIZADO"];
const auctionOut = (a) => ({ id: a._id.toString(), name: a.name, date: a.date, status: a.status, totalLots: a.totalLots, place: a.place ?? "", finishedAt: a.finishedAt ?? null, createdAt: a.createdAt });

// Todos os leilões (mais recentes primeiro) com contagens de lotes, cabeças, desembarques e vendidos
export async function listAuctions() {
  const { auctions, lots, entries } = await collections();
  const [list, lotStats, entryStats] = await Promise.all([
    auctions.find().sort({ date: -1, createdAt: -1 }).toArray(),
    lots.aggregate([{ $group: {
      _id: "$auctionId", linked: { $sum: 1 }, heads: { $sum: { $ifNull: ["$heads", 0] } },
      sold: { $sum: { $cond: [{ $eq: ["$pista.status", "ARREMATADO"] }, 1, 0] } },
    } }]).toArray(),
    entries.aggregate([{ $group: {
      _id: "$auctionId", n: { $sum: 1 },
      refugosSemDestino: { $sum: { $cond: [{ $and: [{ $eq: ["$kind", "REFUGO"] }, { $not: ["$destino"] }] }, 1, 0] } },
    } }]).toArray(),
  ]);
  const ls = new Map(lotStats.map((x) => [String(x._id), x]));
  const es = new Map(entryStats.map((x) => [String(x._id), x]));
  return list.map((a) => {
    const st = ls.get(String(a._id));
    const et = es.get(String(a._id));
    return { ...auctionOut(a), linked: st?.linked ?? 0, heads: st?.heads ?? 0, sold: st?.sold ?? 0, entries: et?.n ?? 0, refugosSemDestino: et?.refugosSemDestino ?? 0 };
  });
}

// Leilão padrão quando a tela não escolheu: o em andamento com a data mais próxima de hoje; senão o mais recente
export async function defaultAuctionId() {
  const { auctions } = await collections();
  const today = dayOf(new Date());
  const open = await auctions.find({ status: "ANDAMENTO" }).sort({ date: 1 }).toArray();
  const pick = open.find((a) => a.date >= today) ?? open.at(-1) ?? (await auctions.find().sort({ date: -1 }).limit(1).next());
  return pick?._id ?? null;
}

// Resolve o id vindo da tela (ou o padrão). Devolve o documento do leilão.
export async function resolveAuction(id) {
  const { auctions } = await collections();
  const _id = id ? toObjectId(id) : await defaultAuctionId();
  const a = _id && (await auctions.findOne({ _id }));
  if (!a) throw httpError(id ? "Leilão não encontrado." : "Nenhum leilão cadastrado. Crie um leilão primeiro.", 404);
  return a;
}

// Leilão finalizado é só para consulta (catálogo, vídeos e relatórios): nada mais pode ser alterado nele
export async function openAuction(id) {
  const a = await resolveAuction(id);
  if (a.status === "FINALIZADO") throw httpError(`O leilão "${a.name}" (${a.date.split("-").reverse().join("/")}) foi finalizado e fica só para consulta. Nada pode ser alterado nele.`, 409);
  return a;
}

// Travas por registro/lote: o leilão dele precisa estar em andamento
async function assertEntryOpen(_id) {
  const { entries } = await collections();
  const e = _id && (await entries.findOne({ _id }, { projection: { auctionId: 1 } }));
  if (e?.auctionId) await openAuction(e.auctionId.toString());
}
async function assertLotOpen(_id) {
  const { lots } = await collections();
  const l = _id && (await lots.findOne({ _id }, { projection: { auctionId: 1 } }));
  if (l?.auctionId) await openAuction(l.auctionId.toString());
}

export async function getAuction(id) {
  return auctionOut(await resolveAuction(id));
}

// Finaliza um leilão dentro da transação: trava os registros, guarda a cópia do cadastro das fazendas e muda a
// situação — tudo junto. Uma gravação concorrente (pista, retirada, troca de lote…) entra em conflito e é repetida/recusada.
async function finalizeInTx(_id, session) {
  const { auctions, entries, lots, pickups } = await collections();
  await touchAuction(_id, session);
  // em transação as operações precisam rodar uma depois da outra (Promise.all não é suportado pelo driver)
  for (const col of [entries, lots, pickups]) await col.updateMany({ auctionId: _id }, { $set: { locked: true } }, { session });
  const snapshot = await farmsSnapshotOf(_id, session);
  return auctions.findOneAndUpdate(
    { _id, status: "ANDAMENTO" },
    { $set: { status: "FINALIZADO", finishedAt: new Date(), farmsSnapshot: snapshot } },
    { session, returnDocument: "after" },
  );
}

// Novo leilão. O leilão só é finalizado assim: criar o próximo finaliza o(s) que estiver(em) em andamento,
// na mesma transação (ou tudo acontece, ou nada). Devolve { auction, finished: [leilões finalizados] }.
// confirmed: ids dos leilões em andamento que a pessoa viu na confirmação. Se os abertos agora forem outros
// (ex.: alguém do escritório acabou de criar um leilão), recusa com 409 — nunca finaliza o que ela não viu.
export async function createAuction({ name, date, totalLots, place }, confirmed = []) {
  const { auctions } = await collections();
  return withTx(async (session) => {
    const open = await auctions.find({ status: "ANDAMENTO" }, { session, projection: { _id: 1 } }).toArray();
    const seen = new Set(confirmed.map(String));
    if (open.length !== seen.size || open.some((a) => !seen.has(String(a._id)))) {
      throw httpError("A lista de leilões em andamento mudou (alguém do escritório acabou de criar ou finalizar um leilão). Atualize a página e confira antes de criar.", 409);
    }
    const finished = [];
    for (const { _id } of open) {
      const done = await finalizeInTx(_id, session);
      if (done) finished.push(auctionOut(done));
    }
    const doc = { _id: new ObjectId(), name, date, place: place ?? "", status: "ANDAMENTO", totalLots, createdAt: new Date() };
    await auctions.insertOne(doc, { session });
    return { auction: auctionOut(doc), finished };
  });
}

export async function updateAuction(id, changes) {
  const { auctions } = await collections();
  const _id = toObjectId(id);
  if (!_id) throw httpError("Leilão não encontrado.", 404);
  // finalizado não volta atrás e não é mais editado
  await openAuction(id);
  if (changes.status) throw httpError("O leilão é finalizado sozinho quando o próximo é criado (aba Desembarque → Novo leilão).", 400);
  const set = {};
  if (changes.name) set.name = changes.name;
  if (changes.date) set.date = changes.date;
  if (changes.place !== undefined) set.place = changes.place;

  const a = await auctions.findOneAndUpdate({ _id, status: "ANDAMENTO" }, { $set: set }, { returnDocument: "after" });
  if (!a) await openAuction(id);
  return auctionOut(a);
}

// Para o catálogo público: leilões que têm lotes (só nome, data e situação)
export async function listPublicAuctions() {
  const { auctions, lots } = await collections();
  // inclui o leilão só com lotes de refugo (eles também aparecem no catálogo)
  const withLots = await lots.distinct("auctionId");
  return (await auctions.find({ _id: { $in: withLots } }).sort({ date: -1 }).toArray())
    .map((a) => ({ id: a._id.toString(), name: a.name, date: a.date, status: a.status, place: a.place ?? "" }));
}

/* ---------- Fazendas ---------- */

export async function listFarms() {
  const { farms } = await collections();
  return (await farms.find().sort({ createdAt: 1 }).toArray()).map(withId);
}

// Toda fazenda tem um Criador. Confere, NA TRANSAÇÃO, que o usuário ainda é Criador ativo e devolve { id, name }.
// A escrita (criadorRev) conflita com uma desativação/troca de função feita no mesmo instante; a rota de
// usuários também confere de novo depois de salvar (ver farmsOfCriador).
async function lockCriador(criadorId, session) {
  const _id = toObjectId(criadorId);
  const users = (await getDb()).collection("users");
  const u = _id && (await users.findOneAndUpdate(
    { _id, role: "CRIADOR", active: true },
    { $inc: { criadorRev: 1 } },
    { session, returnDocument: "after", projection: { name: 1 } },
  ));
  if (!u) throw httpError("Criador não encontrado ou inativo.", 400);
  return { id: u._id.toString(), name: u.name };
}

// Nomes das fazendas vinculadas a um Criador (para não desativar nem mudar a função dele com fazendas)
export async function farmsOfCriador(criadorId) {
  const { farms } = await collections();
  return (await farms.find({ criadorId }, { projection: { farmName: 1 } }).sort({ farmName: 1 }).toArray()).map((f) => f.farmName);
}

export async function addFarm(data, criadorId) {
  const { farms } = await collections();
  return withTx(async (session) => {
    const criador = await lockCriador(criadorId, session);
    const exists = await farms.findOne({ farmName: data.farmName }, { collation: SAME_NAME, session });
    if (exists) throw httpError("Já existe uma fazenda com esse nome.", 409);
    const doc = { ...data, criadorId: criador.id, criadorName: criador.name, createdAt: new Date() };
    try {
      const { insertedId } = await farms.insertOne(doc, { session });
      return withId({ _id: insertedId, ...doc });
    } catch (err) {
      // índice único: outra pessoa cadastrou o mesmo nome no mesmo instante
      if (err.code === 11000) throw httpError("Já existe uma fazenda com esse nome.", 409);
      throw err;
    }
  });
}

// Edita o cadastro da fazenda. Leilões FINALIZADOS ficam com o cadastro de quando foram finalizados:
// - o nome antigo continua nos desembarques, lotes e retiradas deles (não são tocados);
// - o leilão guarda uma cópia do cadastro das fazendas no momento da finalização (farmsSnapshot).
// Nos leilões EM ANDAMENTO, se o nome mudou, desembarque, lotes e retiradas passam a usar o nome novo.
export async function updateFarm(id, data) {
  const _id = toObjectId(id);
  const { farms, entries, lots, pickups } = await collections();
  const before = _id && (await farms.findOne({ _id }));
  if (!before) throw httpError("Fazenda não encontrada.", 404);
  const renamed = data.farmName !== before.farmName;
  if (renamed && (await farms.findOne({ _id: { $ne: _id }, farmName: data.farmName }, { collation: SAME_NAME }))) {
    throw httpError("Já existe uma fazenda com esse nome.", 409);
  }
  return withTx(async (session) => {
    const open = renamed ? await touchOpenAuctions(session) : [];
    let farm;
    try {
      farm = await farms.findOneAndUpdate({ _id }, { $set: { ...data, updatedAt: new Date() } }, { session, returnDocument: "after" });
    } catch (err) {
      if (err.code === 11000) throw httpError("Já existe uma fazenda com esse nome.", 409);
      throw err;
    }
    let moved = 0;
    let keptFinished = 0;
    if (renamed) {
      // pelo id da fazenda (registros antigos sem farmId: pelo nome)
      const mine = { $or: [{ farmId: _id }, { farmId: null, farm: before.farmName }] };
      const q = { ...mine, auctionId: { $in: open }, ...OPEN_DOC };
      const e = await entries.updateMany(q, { $set: { farm: data.farmName } }, { session });
      await lots.updateMany(q, { $set: { farm: data.farmName } }, { session });
      await pickups.updateMany(q, { $set: { farm: data.farmName } }, { session });
      moved = e.modifiedCount;
      keptFinished = (await entries.distinct("auctionId", { ...mine, auctionId: { $nin: open } }, { session })).length;
    }
    return { farm: withId(farm), previous: withId(before), renamed, moved, keptFinished };
  });
}

// Cópia do cadastro das fazendas de um leilão (guardada ao finalizar)
async function farmsSnapshotOf(auctionId, session) {
  const { farms, entries } = await collections();
  const ids = (await entries.distinct("farmId", { auctionId }, { session })).filter(Boolean);
  const legacyNames = await entries.distinct("farm", { auctionId, farmId: null }, { session });
  const docs = await farms.find({ $or: [{ _id: { $in: ids } }, { farmName: { $in: legacyNames } }] }, { session }).toArray();
  const out = docs.map((d) => ({ farmName: d.farmName, tradeName: d.tradeName ?? "", ownerName: d.ownerName, cpf: d.cpf, phone: d.phone ?? "", cnpj: d.cnpj ?? "", criadorName: d.criadorName ?? null }));
  // nome que não tem mais cadastro (fazenda apagada): fica só o nome
  for (const n of legacyNames) if (!docs.some((d) => d.farmName === n)) out.push({ farmName: n });
  return out;
}

// Troca o Criador da fazenda (não dá para deixar sem). Os refugos dessa fazenda em leilões EM ANDAMENTO passam
// a ser do novo Criador — assim um Criador errado é corrigido pela aba Fazenda.
// Refugos de leilões FINALIZADOS nunca mudam (travados). Tudo numa transação.
export async function setFarmCriador(id, criadorId) {
  const _id = toObjectId(id);
  const { farms, entries } = await collections();
  if (!_id) throw httpError("Fazenda não encontrada.", 404);
  return withTx(async (session) => {
    const criador = await lockCriador(criadorId, session);
    const open = await touchOpenAuctions(session);
    const farm = await farms.findOneAndUpdate(
      { _id },
      { $set: { criadorId: criador.id, criadorName: criador.name } },
      { session, returnDocument: "after" },
    );
    if (!farm) throw httpError("Fazenda não encontrada.", 404);
    const r = await entries.updateMany(
      {
        $or: [{ farmId: _id }, { farmId: null, farm: farm.farmName }],
        kind: "REFUGO", auctionId: { $in: open }, ...OPEN_DOC,
        ownerId: { $ne: criador.id },
      },
      { $set: { ownerId: criador.id, ownerName: criador.name } },
      { session },
    );
    return { farm: withId(farm), changed: r.modifiedCount };
  });
}

/* ---------- Desembarque ---------- */

// auctionId: só o desembarque daquele leilão (sem: todos)
export async function listEntries(auctionId) {
  const { entries } = await collections();
  const q = auctionId ? { auctionId: toObjectId(String(auctionId)) } : {};
  return (await entries.find(q).sort({ createdAt: 1 }).toArray()).map((e) => ({ ...withId(e), auctionId: e.auctionId ? e.auctionId.toString() : null }));
}

export async function addEntry(data) {
  const { farms, entries } = await collections();
  // o gado chega para um leilão em andamento
  const auction = await openAuction(data.auctionId);
  const out = await withTx(async (session) => {
    await touchAuction(auction._id, session);
    // dentro da transação: uma renomeação ou troca de Criador ao mesmo tempo conflita e uma das duas é repetida
    const farm = await farms.findOne({ farmName: data.farm }, { session });
    if (!farm) throw httpError("Fazenda não encontrada. Cadastre a fazenda primeiro.", 400);
    const doc = { ...data, auctionId: auction._id, farmId: farm._id, createdAt: new Date() };
    // refugo: o dono é sempre o Criador cadastrado na fazenda (amarração Fazenda → Desembarque)
    if (doc.kind === "REFUGO") {
      doc.ownerId = farm.criadorId ?? null;
      doc.ownerName = farm.criadorName ?? null;
    }
    const { insertedId } = await entries.insertOne(doc, { session });
    return { _id: insertedId, ...doc };
  });
  return { ...withId(out), auctionId: out.auctionId.toString() };
}

// Separa refugo de um registro de gado normal (ex.: no curral ou nos lotes alguém percebe 1 animal mancando).
// - Todas as cabeças: o próprio registro vira refugo e sai do lote.
// - Parte delas: nasce um registro de refugo com N cabeças (mesma fazenda, viagem e GTA) e o original fica com o resto.
// O refugo fica com o Criador da fazenda; o lote perde as cabeças (e é desvinculado se ficar vazio).
// Só com o leilão em andamento e antes da pista (lote "Aguardando"). Tudo numa transação.
// sexType/ageMonths (opcionais): o animal separado pode ser diferente do registro (ex.: 1 novilha num lote misto).
// calfOnly: num registro de vacas paridas, separa só a CRIA (bezerro/bezerra ao pé) — a vaca continua no
// registro e no lote, então nem o registro nem o lote perdem cabeças (a cria não conta como cabeça à parte).
export async function splitRefugo(id, { quantity, reason, notes, sexType = null, ageMonths = null, calfOnly = false }, by) {
  const _id = toObjectId(id);
  const { farms, entries, lots } = await collections();
  const current = _id && (await entries.findOne({ _id }, { projection: { auctionId: 1 } }));
  if (!current) throw httpError("Registro do desembarque não encontrado.", 404);
  if (current.auctionId) await openAuction(current.auctionId.toString());

  return withTx(async (session) => {
    if (current.auctionId) await touchAuction(current.auctionId, session);
    const e = await entries.findOne({ _id, ...OPEN_DOC }, { session });
    if (!e) throw httpError("Registro do desembarque não encontrado.", 404);
    if (e.kind === "REFUGO") throw httpError("Este registro já é refugo.", 400);
    const total = Number(e.quantity) || 0;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > total) {
      throw httpError(total === 1 ? "Este registro tem 1 cabeça." : `Informe de 1 a ${total} cabeças.`, 400);
    }

    const lot = e.lotId ? await lots.findOne({ _id: e.lotId }, { session }) : null;
    if (lot?.pista?.status && lot.pista.status !== "AGUARDANDO") {
      throw httpError(`O lote ${lot.lot} já passou pela pista. Separe o refugo antes do leilão do lote (situação “Aguardando pista”).`, 409);
    }

    // o dono do refugo é o Criador da fazenda (lido na transação)
    const farm = e.farmId ? await farms.findOne({ _id: e.farmId }, { session }) : await farms.findOne({ farmName: e.farm }, { session });
    const now = new Date();
    const entryId = String(_id); // id normalizado (a rota pode trazer o hex em maiúsculas)
    // lotId: o catálogo segue o lote mesmo se ele mudar de número no quadro (refugo "12A")
    const origin = { entryId, lot: lot?.lot ?? null, lotId: lot?._id ?? null, at: now.toISOString(), byId: by?.id ?? null, byName: by?.name ?? null };
    const refugoFields = {
      kind: "REFUGO", reason, notes,
      ownerId: farm?.criadorId ?? null, ownerName: farm?.criadorName ?? null,
      separatedFrom: origin,
    };

    if (calfOnly && e.sexType !== "FEMEA / PARIDA") throw httpError("Só dá para separar a cria de um registro de vacas paridas.", 400);
    // como o animal separado é classificado (padrão: igual ao registro)
    const animal = { ...(sexType ? { sexType } : {}), ...(ageMonths ? { ageMonths } : {}) };
    Object.assign(refugoFields, animal);
    if (calfOnly) refugoFields.separatedFrom = { ...origin, calf: true };

    const all = !calfOnly && quantity === total;
    // registro inteiro: a observação feita no desembarque fica junto com a do refugo (não se perde)
    if (all && e.notes?.trim()) {
      refugoFields.notes = [notes, `Desembarque: ${e.notes.trim()}`].filter(Boolean).join(" · ").slice(0, 500);
      refugoFields.separatedFrom = { ...origin, previousNotes: e.notes };
    }
    let refugo;
    let entry = null;
    if (all) {
      refugo = await entries.findOneAndUpdate(
        { _id, kind: { $ne: "REFUGO" }, ...OPEN_DOC },
        { $set: refugoFields, $unset: { lotId: "" } },
        { session, returnDocument: "after" },
      );
      if (!refugo) throw httpError("Este registro acabou de ser alterado. Atualize a página.", 409);
    } else if (calfOnly) {
      // só a cria: as vacas continuam no registro, que só conta quantas crias já saíram (calvesSeparated).
      // A guarda vai no próprio update: nunca mais crias que vacas, somando os pedidos anteriores, e o registro
      // precisa continuar sendo gado normal (se alguém passou as vacas para refugo ao mesmo tempo, dá 409).
      const already = Number(e.calvesSeparated) || 0;
      if (already + quantity > total) {
        throw httpError(already ? `Este registro tem ${total} vacas e ${already} ${already === 1 ? "cria já foi separada" : "crias já foram separadas"}: dá para separar no máximo ${total - already}.` : `Informe de 1 a ${total} crias (uma por vaca).`, 400);
      }
      entry = await entries.findOneAndUpdate(
        {
          _id, kind: { $ne: "REFUGO" }, quantity: total, ...OPEN_DOC,
          $expr: { $lte: [{ $add: [{ $ifNull: ["$calvesSeparated", 0] }, quantity] }, "$quantity"] },
        },
        { $inc: { calvesSeparated: quantity } },
        { session, returnDocument: "after" },
      );
      if (!entry) throw httpError("Este registro acabou de ser alterado. Atualize a página.", 409);
      const { _id: _x, lotId: _l, media: _m, gta, quantity: _q, reason: _r, notes: _n, ownerId: _o, ownerName: _on, createdAt: _c, locked: _k, calvesSeparated: _cs, ...base } = e;
      const doc = { ...base, ...(gta?.number ? { gta: { number: gta.number } } : {}), quantity, media: [], ...refugoFields, createdAt: e.createdAt ?? now };
      const { insertedId } = await entries.insertOne(doc, { session });
      refugo = { _id: insertedId, ...doc };
    } else {
      // copia fazenda, viagem e dados do gado; a GTA vai só com o número (o anexo continua no registro original)
      const { _id: _x, lotId: _l, media: _m, gta, quantity: _q, reason: _r, notes: _n, ownerId: _o, ownerName: _on, createdAt: _c, locked: _k, calvesSeparated: _cs, ...base } = e;
      // createdAt do original: o refugo fica junto da viagem dele (e não vira o "último caminhão" do Desembarque)
      const doc = { ...base, ...(gta?.number ? { gta: { number: gta.number } } : {}), quantity, media: [], ...refugoFields, createdAt: e.createdAt ?? now };
      // o contador de crias acompanha as vacas que sobram — calculado no próprio update (com o valor do banco,
      // não com a leitura de antes): mesmo sem transação, crias separadas ao mesmo tempo entram na conta
      const left = { $subtract: ["$quantity", quantity] };
      entry = await entries.findOneAndUpdate(
        { _id, kind: { $ne: "REFUGO" }, quantity: total, ...OPEN_DOC },
        [{ $set: {
          quantity: left,
          calvesSeparated: { $cond: [{ $gt: [{ $ifNull: ["$calvesSeparated", 0] }, left] }, left, "$calvesSeparated"] },
        } }],
        { session, returnDocument: "after" },
      );
      if (!entry) throw httpError("Este registro acabou de ser alterado. Atualize a página.", 409);
      const { insertedId } = await entries.insertOne(doc, { session });
      refugo = { _id: insertedId, ...doc };
    }

    // o lote perde as cabeças; sem registros, é desvinculado (o número fica livre)
    let lotAfter = null;
    let removedLot = null;
    if (lot && !calfOnly) {
      const remaining = all ? (lot.entryIds ?? []).filter((x) => String(x) !== entryId) : lot.entryIds ?? [];
      // a situação da pista vai no próprio filtro (como no unlinkLot): um resultado salvo no mesmo instante nunca é apagado
      const beforeRing = { $or: [{ "pista.status": { $exists: false } }, { "pista.status": "AGUARDANDO" }] };
      if (!remaining.length) {
        removedLot = await lots.findOneAndDelete({ _id: lot._id, ...OPEN_DOC, ...beforeRing }, { session });
      } else {
        // "valor que o dono quer" foi digitado por cabeça e gravado como total: com menos cabeças, o total é refeito
        // mantendo o valor por cabeça (a guarda `heads` garante que o cálculo usa o número de cabeças do banco)
        const heads = Number(lot.heads) || 0;
        const ask = lot.pista?.ownerAsk;
        const newAsk = ask && heads > quantity ? Math.round(ask / heads) * (heads - quantity) : null;
        lotAfter = await lots.findOneAndUpdate(
          { _id: lot._id, heads: lot.heads, ...OPEN_DOC, ...beforeRing },
          { $set: { entryIds: remaining, ...(newAsk ? { "pista.ownerAsk": newAsk } : {}) }, $inc: { heads: -quantity } },
          { session, returnDocument: "after" },
        );
      }
      if (!removedLot && !lotAfter) throw httpError("O lote acabou de ser alterado. Atualize a página.", 409);
    }

    const out = (x) => (x ? { ...withId(x), auctionId: x.auctionId ? x.auctionId.toString() : null } : null);
    return { refugo: out(refugo), entry: out(entry), lot: lotAfter ? lotOut(lotAfter) : null, removedLot: removedLot ? lotOut(removedLot) : null, all };
  });
}

// Um registro do desembarque (com anexos)
export async function getEntry(id) {
  const _id = toObjectId(id);
  if (!_id) return null;
  const { entries } = await collections();
  const entry = await entries.findOne({ _id });
  return entry ? withId(entry) : null;
}

export async function addEntryMedia(id, media) {
  const _id = toObjectId(id);
  const { entries } = await collections();
  await assertEntryOpen(_id);
  // limite de 20 anexos garantido no próprio update (envios em paralelo não passam do limite)
  const updated = _id && (await entries.findOneAndUpdate({ _id, "media.19": { $exists: false }, ...OPEN_DOC }, { $push: { media } }, { returnDocument: "after" }));
  if (!updated) {
    await assertEntryOpen(_id);
    const exists = _id && (await entries.findOne({ _id }, { projection: { _id: 1 } }));
    throw exists ? httpError("Limite de 20 anexos por registro.", 400) : httpError("Registro do desembarque não encontrado.", 404);
  }
  return withId(updated);
}

export async function removeEntryMedia(id, mediaId) {
  const _id = toObjectId(id);
  const { entries } = await collections();
  await assertEntryOpen(_id);
  // remove e devolve o anexo numa operação só
  const before = _id && (await entries.findOneAndUpdate(
    { _id, "media.id": mediaId, ...OPEN_DOC },
    { $pull: { media: { id: mediaId } } },
    { returnDocument: "before" }
  ));
  const removed = before?.media?.find((m) => m.id === mediaId);
  if (!removed) { await assertEntryOpen(_id); throw httpError("Anexo não encontrado.", 404); }
  return { entry: withId({ ...before, media: before.media.filter((m) => m.id !== mediaId) }), removed };
}

// Vídeo é de um lote do catálogo (não refugo)? Só esses são servidos publicamente:
// arquivo solto, de lote apagado ou de refugo fica 404.
export async function isPublicVideo(file) {
  const { lots } = await collections();
  return Boolean(await lots.findOne({ kind: { $ne: "REFUGO" }, "video.file": file }, { projection: { _id: 1 } }));
}


// Refugos: todos (equipe) ou só os de um Criador. Inclui o número do lote, se houver, e o número do refugo
// igual ao do catálogo (`code`: { lot, suffix } → "12A"; ver refugoCodes).
export async function listRefugos(ownerId) {
  const { entries, lots } = await collections();
  const filter = { kind: "REFUGO", ...(ownerId ? { ownerId } : {}) };
  const list = (await entries.find(filter).sort({ arrivedAt: -1, createdAt: -1 }).toArray()).map(withId);
  const aids = [...new Map(list.filter((e) => e.auctionId).map((e) => [String(e.auctionId), e.auctionId])).values()];
  const lotIds = [...new Set(list.map((e) => e.lotId).filter(Boolean))];
  // a letra conta os refugos de todos os donos no mesmo lote: para o Criador, lê os dos leilões dele (só os campos da conta)
  const [all, lotDocs] = await Promise.all([
    ownerId && aids.length
      ? entries.find({ kind: "REFUGO", auctionId: { $in: aids } }, { projection: { kind: 1, auctionId: 1, lotId: 1, separatedFrom: 1 } }).toArray().then((l) => l.map(withId))
      : list,
    lots.find({ $or: [{ auctionId: { $in: aids } }, { _id: { $in: lotIds } }] }, { projection: { lot: 1 } }).toArray(),
  ]);
  const lotNo = new Map(lotDocs.map((l) => [String(l._id), l.lot]));
  // refugo antigo (sem o id do lote na separação): o lote do registro de onde foi separado
  const legacy = all.filter((e) => e.separatedFrom?.entryId && !e.separatedFrom.lotId).map((e) => toObjectId(e.separatedFrom.entryId)).filter(Boolean);
  const origins = legacy.length ? await entries.find({ _id: { $in: legacy } }, { projection: { lotId: 1 } }).toArray() : [];
  const originLot = new Map(origins.map((o) => [String(o._id), o.lotId]));
  const codes = refugoCodes(all, (id) => lotNo.get(id), (id) => originLot.get(id));
  return list.map((e) => ({ ...e, lot: e.lotId ? lotNo.get(String(e.lotId)) ?? null : null, code: codes.get(e.id) ?? null }));
}

// Destino do refugo (devolvido, vendido à parte, abate/morte) ou null (volta para "no recinto").
// Só refugo, com o leilão em andamento (registro travado não muda). destino já validado e normalizado pela API.
// keepSale: quem não pode mexer em venda (Curral) — o filtro do próprio update não deixa trocar nem apagar
// uma venda, mesmo que ela tenha sido registrada entre a leitura da rota e esta gravação.
export async function setRefugoDestino(id, destino, { keepSale = false } = {}) {
  const _id = toObjectId(id);
  const { entries } = await collections();
  await assertEntryOpen(_id);
  const update = destino ? { $set: { destino } } : { $unset: { destino: "" } };
  const filter = { _id, kind: "REFUGO", ...OPEN_DOC, ...(keepSale ? { "destino.status": { $ne: "VENDIDO" } } : {}) };
  const updated = _id && (await entries.findOneAndUpdate(filter, update, { returnDocument: "after" }));
  if (!updated) {
    await assertEntryOpen(_id);
    const e = _id && (await entries.findOne({ _id }, { projection: { kind: 1, "destino.status": 1 } }));
    if (!e) throw httpError("Refugo não encontrado.", 404);
    if (e.kind !== "REFUGO") throw httpError("Só refugos têm destino.", 400);
    if (keepSale && e.destino?.status === "VENDIDO") throw httpError("Este refugo foi vendido à parte. Só TI e Administrativo alteram uma venda.", 403);
    throw httpError("Refugo não encontrado.", 404);
  }
  return { ...withId(updated), auctionId: updated.auctionId ? updated.auctionId.toString() : null };
}

// O arquivo pertence a algum refugo deste Criador?
export async function ownerHasMedia(ownerId, file) {
  const { entries } = await collections();
  return Boolean(await entries.findOne({ kind: "REFUGO", ownerId, "media.file": file }, { projection: { _id: 1 } }));
}

/* ---------- Lotes ---------- */

export async function getTotalLots(auctionId) {
  return (await resolveAuction(auctionId)).totalLots ?? DEFAULT_TOTAL_LOTS;
}

const lotOut = (l) => ({ ...withId(l), auctionId: l.auctionId ? l.auctionId.toString() : null });

// auctionId: só os lotes daquele leilão (sem: todos, de todos os leilões)
export async function listLots(auctionId) {
  const { lots } = await collections();
  const q = auctionId ? { auctionId: toObjectId(String(auctionId)) } : {};
  return (await lots.find(q).sort({ lot: 1 }).toArray()).map(lotOut);
}

// Para o catálogo público: sem o resultado da pista (comprador e valores ficam só no painel)
export async function listPublicLots(auctionId) {
  const { lots } = await collections();
  // inclui os lotes de refugo: a página do catálogo tira o que é sigiloso (motivo, fotos, destino)
  const q = { lot: { $gte: 1 }, ...(auctionId ? { auctionId: toObjectId(String(auctionId)) } : {}) };
  return (await lots.find(q, { projection: { pista: 0 } }).sort({ lot: 1 }).toArray()).map(lotOut);
}

// Catálogo ao vivo: só o número e o status público de cada lote (sem valores, comprador nem canal)
export async function listPublicLotStatus(auctionId) {
  const { lots } = await collections();
  const q = { kind: { $ne: "REFUGO" }, lot: { $gte: 1 }, auctionId: toObjectId(String(auctionId)) };
  const list = await lots.find(q, { projection: { lot: 1, "pista.status": 1, "pista.updatedAt": 1 } }).sort({ lot: 1 }).toArray();
  return list.map((l) => ({ id: l._id.toString(), lot: l.lot, status: publicStatus(l.pista?.status), at: l.pista?.status && l.pista.status !== "AGUARDANDO" ? l.pista.updatedAt ?? null : null }));
}

export async function getLot(id) {
  const _id = toObjectId(id);
  if (!_id) return null;
  const { lots } = await collections();
  const lot = await lots.findOne({ _id });
  return lot ? lotOut(lot) : null;
}

const highestLot = async (lots, auctionId) => (await lots.find({ auctionId }).sort({ lot: -1 }).limit(1).toArray())[0]?.lot ?? 0;

// Adiciona (delta > 0) ou remove (delta < 0) lotes do final do quadro.
// Só remove lotes disponíveis: um lote vinculado no final bloqueia a remoção.
export async function changeTotalLots(auctionId, delta) {
  const { lots, auctions } = await collections();
  const auction = await openAuction(auctionId);
  const aid = auction._id;
  if (!Number.isInteger(delta) || delta === 0) throw httpError("Informe uma quantidade válida.", 400);
  // numa transação com o leilão "tocado": uma troca de lotes ou um vínculo ao mesmo tempo entram em conflito
  return withTx(async (session) => {
    const a = await touchAuction(aid, session);
    const total = a.totalLots ?? DEFAULT_TOTAL_LOTS;
    const next = total + delta;
    if (next > MAX_LOTS) throw httpError(`O leilão pode ter no máximo ${MAX_LOTS} lotes (hoje são ${total}).`, 400);
    if (next < 1) throw httpError("O leilão precisa ter pelo menos 1 lote.", 400);
    const top = (await lots.find({ auctionId: aid }, { session }).sort({ lot: -1 }).limit(1).toArray())[0]?.lot ?? 0;
    if (delta < 0 && top > next) throw httpError(`O lote ${top} está vinculado. Desvincule antes de remover.`, 409);
    await auctions.updateOne({ _id: aid }, { $set: { totalLots: next } }, { session });
    return { total: next, auctionId: aid.toString() };
  });
}

// Vincula um lote disponível a uma fazenda e a registros do desembarque dessa fazenda.
// Cada registro é "reservado" com um update condicional (lotId vazio): se outra pessoa reservar
// algum ao mesmo tempo, a operação é desfeita e ninguém conta o mesmo gado em dois lotes.
export async function linkLot({ auctionId, lot, farm, entryIds }) {
  const { farms, entries, lots } = await collections();
  const auction = await openAuction(auctionId);
  const aid = auction._id;
  const ids = [...new Set(entryIds)];
  if (!ids.length) throw httpError("Selecione ao menos um registro do desembarque.", 400);
  const objectIds = ids.map(toObjectId);
  if (objectIds.some((x) => !x)) throw httpError("Um dos registros selecionados é inválido. Atualize a página.", 400);

  // tudo numa transação: confere o total e o leilão, reserva os registros e grava o lote — ou nada acontece
  return withTx(async (session) => {
    const a = await touchAuction(aid, session);
    const farmDoc = await farms.findOne({ farmName: farm }, { session });
    if (!farmDoc) throw httpError("Fazenda não encontrada.", 400);
    const total = a.totalLots ?? DEFAULT_TOTAL_LOTS;
    if (!Number.isInteger(lot) || lot < 1 || lot > total) throw httpError(`Lote inválido. Use de 1 a ${total}.`, 400);
    const taken = await lots.findOne({ auctionId: aid, lot }, { session });
    if (taken) throw httpError(`O lote ${lot} já está vinculado à ${taken.farm}.`, 409);

    const found = await entries.find({ _id: { $in: objectIds } }, { session }).toArray();
    if (found.length !== ids.length) throw httpError("Um dos registros selecionados não existe mais. Atualize a página.", 400);
    // pela fazenda de verdade (id); registros antigos sem farmId: pelo nome
    if (found.some((e) => (e.farmId ? String(e.farmId) !== String(farmDoc._id) : e.farm !== farm))) throw httpError("Todos os registros precisam ser da fazenda escolhida.", 400);
    if (found.some((e) => String(e.auctionId) !== String(aid))) throw httpError("Todos os registros precisam ser do desembarque deste leilão.", 400);
    // lote de refugo só com refugo; lote normal só com gado normal
    const kinds = new Set(found.map((e) => (e.kind === "REFUGO" ? "REFUGO" : "NORMAL")));
    if (kinds.size > 1) throw httpError("Não misture refugo com gado normal no mesmo lote.", 400);
    const used = found.find((e) => e.lotId);
    if (used) {
      const other = await lots.findOne({ _id: used.lotId }, { session });
      throw httpError(`Um dos registros já está no lote ${other?.lot ?? "outro"}.`, 409);
    }

    const lotId = new ObjectId();
    const claim = await entries.updateMany({ _id: { $in: objectIds }, lotId: { $exists: false }, ...OPEN_DOC }, { $set: { lotId } }, { session });
    if (claim.modifiedCount !== ids.length) throw httpError("Um dos registros acabou de ser vinculado em outro lote. Atualize a página.", 409);
    const heads = found.reduce((t, e) => t + Number(e.quantity || 0), 0);
    const doc = { _id: lotId, auctionId: aid, lot, farm, farmId: farmDoc._id, kind: [...kinds][0], entryIds: ids, heads, pickedUp: 0, video: null, createdAt: new Date() };
    try {
      await lots.insertOne(doc, { session });
    } catch (err) {
      if (err.code === 11000) throw httpError(`O lote ${lot} acabou de ser vinculado por outra pessoa. Atualize a página.`, 409);
      throw err;
    }
    return lotOut(doc);
  });
}

// Desvincula (apaga) o lote. Os registros do desembarque voltam a ficar sem lote.
// A condição de status vai no próprio delete: um resultado gravado no mesmo instante nunca é apagado.
export async function unlinkLot(id) {
  const _id = toObjectId(id);
  const { lots, entries } = await collections();
  if (!_id) throw httpError("Lote não encontrado.", 404);
  const current = await lots.findOne({ _id }, { projection: { auctionId: 1 } });
  if (!current) throw httpError("Lote não encontrado.", 404);
  return withTx(async (session) => {
    await touchAuction(current.auctionId, session);
    const removed = await lots.findOneAndDelete({
      _id, ...OPEN_DOC,
      $or: [{ "pista.status": { $exists: false } }, { "pista.status": "AGUARDANDO" }],
    }, { session });
    if (!removed) {
      if (await lots.findOne({ _id }, { session, projection: { _id: 1 } })) {
        throw httpError("Este lote já tem resultado na pista. Volte a situação para “Aguardando pista” antes de desvincular.", 409);
      }
      throw httpError("Lote não encontrado.", 404);
    }
    await entries.updateMany({ lotId: _id }, { $unset: { lotId: "" } }, { session });
    return lotOut(removed);
  });
}

// Grava o resultado da pista do lote (já validado e normalizado pela API).
// keep.seller / keep.channel: o escritório não mexeu nesses campos, então ficam os do banco
// (o vendedor pode ter registrado o lote enquanto a tela do escritório estava aberta).
export async function setLotPista(id, pista, keep = {}) {
  const _id = toObjectId(id);
  const { lots, pickups } = await collections();
  const current = _id && (await lots.findOne({ _id }, { projection: { auctionId: 1 } }));
  if (!current) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
  // resultado + comprador nas retiradas, juntos (numa transação)
  return withTx(async (session) => {
    await touchAuction(current.auctionId, session);
    // refugo não vai para a pista; lote com retirada de gado não pode deixar de ser "arrematado"
    const filter = { _id, kind: { $ne: "REFUGO" }, ...OPEN_DOC };
    if (pista.status !== "ARREMATADO") filter.$or = [{ pickedUp: { $exists: false } }, { pickedUp: 0 }];
    if (pista.status === "ARREMATADO" && (keep.seller || keep.channel)) {
      const before = (await lots.findOne({ _id }, { session, projection: { pista: 1 } }))?.pista;
      if (before?.status === "ARREMATADO") {
        if (keep.seller) { pista.seller = before.seller ?? null; if (before.sellerAt) pista.sellerAt = before.sellerAt; }
        if (keep.channel) pista.channel = before.channel ?? null;
      }
    }
    const updated = await lots.findOneAndUpdate(filter, { $set: { pista: { ...pista, updatedAt: new Date().toISOString() } } }, { session, returnDocument: "after" });
    if (!updated) {
      const lot = await lots.findOne({ _id }, { session });
      if (!lot) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
      if (lot.kind === "REFUGO") throw httpError("Lotes de refugo não vão para a pista.", 400);
      throw httpError("Este lote já teve gado retirado pelo comprador. Ele precisa continuar como “Arrematado”.", 409);
    }
    // comprador corrigido na Pista: as retiradas do lote passam a mostrar o nome certo
    if (updated.pista?.status === "ARREMATADO" && typeof updated.pista.buyer === "string") {
      await pickups.updateMany({ lotId: updated._id, buyer: { $ne: updated.pista.buyer }, ...OPEN_DOC }, { $set: { buyer: updated.pista.buyer } }, { session });
    }
    return lotOut(updated);
  });
}

// Escritório (Fila dos vendedores): define ou corrige o vendedor ({ id, name } ou null) e o canal de um lote arrematado
// expected (opcional): id do vendedor que a tela mostrava (null = sem vendedor); se mudou, recusa com 409.
export async function setLotSale(id, seller, channel, expected) {
  const _id = toObjectId(id);
  const { lots } = await collections();
  const current = _id && (await lots.findOne({ _id }, { projection: { auctionId: 1 } }));
  if (!current) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
  return withTx(async (session) => {
    await touchAuction(current.auctionId, session);
    const update = seller
      ? { $set: { "pista.seller": seller, "pista.channel": channel, "pista.sellerAt": new Date().toISOString() } }
      : { $set: { "pista.seller": null, "pista.channel": channel }, $unset: { "pista.sellerAt": "" } };
    const same = expected === undefined ? {} : expected ? { "pista.seller.id": expected } : { "pista.seller": null };
    const updated = await lots.findOneAndUpdate({ _id, kind: { $ne: "REFUGO" }, "pista.status": "ARREMATADO", ...OPEN_DOC, ...same }, update, { session, returnDocument: "after" });
    if (!updated) {
      const lot = await lots.findOne({ _id }, { session, projection: { lot: 1, pista: 1 } });
      if (lot?.pista?.status === "ARREMATADO" && expected !== undefined) {
        throw httpError(`O vendedor do lote ${lot.lot} mudou nesse meio-tempo (agora: ${lot.pista.seller?.name ?? "sem vendedor"}). Confira e salve de novo.`, 409);
      }
      throw httpError("Vendedor e canal só valem para lote arrematado. A situação do lote pode ter mudado.", 409);
    }
    return lotOut(updated);
  });
}

// O vendedor (usuário Pista) registra o lote arrematado no próprio nome, com o canal da venda.
// Vale o primeiro: lote já registrado por outro vendedor é recusado. O próprio vendedor pode trocar o canal.
export async function claimLotSale(id, seller, channel) {
  const _id = toObjectId(id);
  const { lots } = await collections();
  const current = _id && (await lots.findOne({ _id }, { projection: { auctionId: 1 } }));
  if (!current) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
  return withTx(async (session) => {
    await touchAuction(current.auctionId, session);
    const updated = await lots.findOneAndUpdate(
      { _id, kind: { $ne: "REFUGO" }, "pista.status": "ARREMATADO", ...OPEN_DOC, $or: [{ "pista.seller": null }, { "pista.seller.id": seller.id }] },
      { $set: { "pista.seller": seller, "pista.channel": channel, "pista.sellerAt": new Date().toISOString() } },
      { session, returnDocument: "after" }
    );
    if (!updated) {
      const lot = await lots.findOne({ _id }, { session, projection: { lot: 1, pista: 1 } });
      if (!lot) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
      if (lot.pista?.status !== "ARREMATADO") throw httpError(`O lote ${lot.lot} não está mais como arrematado. A tela foi atualizada.`, 409);
      throw httpError(`O lote ${lot.lot} já foi registrado por ${lot.pista.seller?.name ?? "outro vendedor"}.`, 409);
    }
    return lotOut(updated);
  });
}

// Troca (ou remove, com video = null) o vídeo do lote. Devolve o vídeo anterior para apagar o arquivo.
// (Usado pelo futuro admin de vídeos; a rota continua disponível.)
export async function setLotVideo(id, video) {
  const _id = toObjectId(id);
  const { lots } = await collections();
  await assertLotOpen(_id);
  const before = _id && (await lots.findOneAndUpdate({ _id, ...OPEN_DOC }, { $set: { video } }, { returnDocument: "before" }));
  if (!before) { await assertLotOpen(_id); throw httpError("Lote não encontrado.", 404); }
  return { lot: lotOut({ ...before, video }), previous: before.video ?? null };
}

/* ---------- Caminhões já usados (sugestões ao digitar placa, motorista e modelo) ---------- */

// Placas já registradas, cada uma com o último motorista e modelo usados com ela (mais recentes primeiro).
// withPickups: inclui os caminhões dos compradores (Retirada) — só para o escritório, que vê a Retirada.
export async function listTrucks({ withPickups = false, limit = 300 } = {}) {
  const { entries, pickups } = await collections();
  const pipe = (dateField) => [
    { $match: { plate: { $type: "string", $ne: "" } } },
    { $sort: { [dateField]: -1 } },
    // "$createdAt": caminho do campo (sem o "$" seria só o texto "createdAt" e a data se perderia)
    { $group: { _id: "$plate", driver: { $first: "$driver" }, truckModel: { $first: "$truckModel" }, at: { $first: `$${dateField}` } } },
  ];
  const lists = [await entries.aggregate(pipe("createdAt")).toArray()];
  if (withPickups) lists.push(await pickups.aggregate(pipe("createdAt")).toArray());
  const byPlate = new Map();
  for (const t of lists.flat()) {
    const old = byPlate.get(t._id);
    if (!old || new Date(t.at) > new Date(old.at)) byPlate.set(t._id, t);
  }
  return [...byPlate.values()]
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, limit)
    .map((t) => ({ plate: t._id, driver: t.driver ?? "", truckModel: t.truckModel ?? "" }));
}

/* ---------- Retirada (comprador busca o gado arrematado) ---------- */

const pickupOut = (p) => ({ ...withId(p), lotId: p.lotId.toString(), auctionId: p.auctionId ? p.auctionId.toString() : null });

export async function listPickups(auctionId) {
  const { pickups } = await collections();
  const q = auctionId ? { auctionId: toObjectId(String(auctionId)) } : {};
  return (await pickups.find(q).sort({ pickedAt: -1, createdAt: -1 }).toArray()).map(pickupOut);
}

// Registra uma retirada. A soma das retiradas nunca passa das cabeças do lote:
// o saldo é conferido e atualizado numa operação só (seguro com duas pessoas ao mesmo tempo).
export async function addPickup({ lotId, quantity, pickedAt, driver, truckModel, plate, gta, notes }) {
  const _id = toObjectId(lotId);
  const { lots, pickups } = await collections();
  if (!_id) throw httpError("Lote não encontrado.", 404);
  const current = await lots.findOne({ _id }, { projection: { auctionId: 1 } });
  if (!current) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
  // saldo + retirada juntos (numa transação): a soma das retiradas nunca passa das cabeças do lote
  return withTx(async (session) => {
    await touchAuction(current.auctionId, session);
    const lot = await lots.findOneAndUpdate(
      {
        _id,
        kind: { $ne: "REFUGO" },
        "pista.status": "ARREMATADO",
        ...OPEN_DOC,
        $expr: { $lte: [{ $add: [{ $ifNull: ["$pickedUp", 0] }, quantity] }, { $ifNull: ["$heads", 0] }] },
      },
      { $inc: { pickedUp: quantity } },
      { session, returnDocument: "after" }
    );
    if (!lot) {
      const now = await lots.findOne({ _id }, { session });
      if (!now) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
      if (now.pista?.status !== "ARREMATADO") throw httpError("Só dá para registrar retirada de lote arrematado.", 400);
      const saldo = Math.max(0, (now.heads ?? 0) - (now.pickedUp ?? 0));
      throw httpError(saldo ? `Quantidade maior que o saldo do lote (${saldo} cabeças a retirar).` : "Todo o gado deste lote já foi retirado.", 409);
    }
    const doc = {
      lotId: _id, auctionId: lot.auctionId ?? null, lot: lot.lot, farm: lot.farm,
      ...(lot.farmId ? { farmId: lot.farmId } : {}),
      buyer: lot.pista?.buyer ?? "",
      quantity, pickedAt, driver, truckModel, plate, gta: { number: gta }, notes, createdAt: new Date(),
    };
    const { insertedId } = await pickups.insertOne(doc, { session });
    return { pickup: pickupOut({ _id: insertedId, ...doc }), lot: lotOut(lot) };
  });
}

// Desfaz uma retirada registrada por engano (o saldo volta para o lote)
export async function removePickup(id) {
  const _id = toObjectId(id);
  const { lots, pickups } = await collections();
  const p = _id && (await pickups.findOne({ _id }, { projection: { lotId: 1, auctionId: 1 } }));
  if (!p) throw httpError("Retirada não encontrada.", 404);
  const aid = p.auctionId ?? (await lots.findOne({ _id: p.lotId }, { projection: { auctionId: 1 } }))?.auctionId;
  // apaga a retirada e devolve o saldo juntos (numa transação)
  return withTx(async (session) => {
    if (aid) await touchAuction(aid, session);
    const removed = await pickups.findOneAndDelete({ _id, ...OPEN_DOC }, { session });
    if (!removed) throw httpError("Retirada não encontrada.", 404);
    const lot = await lots.findOneAndUpdate({ _id: removed.lotId }, { $inc: { pickedUp: -removed.quantity } }, { session, returnDocument: "after" });
    return { pickup: pickupOut(removed), lot: lot ? lotOut(lot) : null };
  });
}

// Para as rotas de envio de arquivo: confere ANTES de receber o arquivo se o leilão ainda aceita alterações
export const checkEntryOpen = (id) => assertEntryOpen(toObjectId(id));
export const checkLotOpen = (id) => assertLotOpen(toObjectId(id));

/* ---------- GTA (Guia de Trânsito Animal) ---------- */
// O número fica em `gta.number` desde o cadastro (desembarque e retirada). O anexo (opcional) é enviado
// depois e completa o mesmo objeto: gta: { number, file, type, size, name, uploadedAt }.
const GTA_FILE_FIELDS = { "gta.file": "", "gta.type": "", "gta.size": "", "gta.name": "", "gta.uploadedAt": "" };

// Retirada: o leilão do lote dela precisa estar em andamento. 404 se a retirada não existe.
export async function checkPickupOpen(id) {
  const _id = toObjectId(id);
  const { pickups } = await collections();
  const p = _id && (await pickups.findOne({ _id }, { projection: { lotId: 1, lot: 1, gta: 1 } }));
  if (!p) throw httpError("Retirada não encontrada.", 404);
  await assertLotOpen(p.lotId);
  return { ...withId(p), lotId: p.lotId.toString() };
}

// Grava (ou troca) o anexo. Devolve o documento atualizado e o arquivo anterior (para apagar).
async function setGtaFile(col, _id, file, notFound, out) {
  const before = _id && (await col.findOneAndUpdate(
    { _id, ...OPEN_DOC },
    // pipeline: cria o objeto `gta` em registros antigos (sem número) sem apagar o número dos novos
    [{ $set: { gta: { $mergeObjects: [{ $ifNull: ["$gta", {}] }, { $literal: file }] } } }],
    { returnDocument: "before" }
  ));
  if (!before) throw httpError(notFound, 404);
  return { doc: out({ ...before, gta: { ...(before.gta ?? {}), ...file } }), previous: before.gta?.file ?? null };
}

async function clearGtaFile(col, _id, notFound, out) {
  const before = _id && (await col.findOneAndUpdate({ _id, "gta.file": { $exists: true }, ...OPEN_DOC }, { $unset: GTA_FILE_FIELDS }, { returnDocument: "before" }));
  if (!before) {
    const exists = _id && (await col.findOne({ _id }, { projection: { _id: 1 } }));
    throw httpError(exists ? "Este registro não tem anexo de GTA." : notFound, 404);
  }
  const { file, type, size, name, uploadedAt, ...rest } = before.gta;
  return { doc: out({ ...before, gta: rest }), removed: { file, type, size, name, uploadedAt } };
}

const entryOut = (e) => ({ ...withId(e), auctionId: e.auctionId ? e.auctionId.toString() : null });

export async function setEntryGtaFile(id, file) {
  const _id = toObjectId(id);
  const { entries } = await collections();
  await assertEntryOpen(_id);
  const r = await setGtaFile(entries, _id, file, "Registro do desembarque não encontrado.", entryOut);
  return { entry: r.doc, previous: r.previous };
}

export async function clearEntryGtaFile(id) {
  const _id = toObjectId(id);
  const { entries } = await collections();
  await assertEntryOpen(_id);
  const r = await clearGtaFile(entries, _id, "Registro do desembarque não encontrado.", entryOut);
  return { entry: r.doc, removed: r.removed };
}

export async function setPickupGtaFile(id, file) {
  await checkPickupOpen(id);
  const { pickups } = await collections();
  const r = await setGtaFile(pickups, toObjectId(id), file, "Retirada não encontrada.", pickupOut);
  return { pickup: r.doc, previous: r.previous };
}

export async function clearPickupGtaFile(id) {
  await checkPickupOpen(id);
  const { pickups } = await collections();
  const r = await clearGtaFile(pickups, toObjectId(id), "Retirada não encontrada.", pickupOut);
  return { pickup: r.doc, removed: r.removed };
}

// De quem é o anexo de GTA? { kind: "entry" | "pickup", name } ou null (arquivo solto)
export async function gtaFileOwner(file) {
  const { entries, pickups } = await collections();
  const e = await entries.findOne({ "gta.file": file }, { projection: { "gta.name": 1 } });
  if (e) return { kind: "entry", name: e.gta?.name ?? "" };
  const p = await pickups.findOne({ "gta.file": file }, { projection: { "gta.name": 1 } });
  if (p) return { kind: "pickup", name: p.gta?.name ?? "" };
  return null;
}

// Muda o número de um lote (arrastar no quadro). Só o número muda: fazenda, gado, pista, vídeo e retiradas continuam iguais.
// Destino livre: o lote vai para o novo número. Destino ocupado: os dois lotes trocam de número.
// Tudo numa transação (com o leilão "tocado"): a troca usa um número temporário que ninguém de fora chega a ver;
// se qualquer passo falhar, nada é gravado. A quantidade de lotes e a situação do leilão são lidas dentro da transação.
export async function moveLot(id, to) {
  const _id = toObjectId(id);
  const { lots, pickups } = await collections();
  const first = _id && (await lots.findOne({ _id }, { projection: { auctionId: 1 } }));
  if (!first) throw httpError("Lote não encontrado.", 404);
  const busy = () => httpError("O quadro mudou enquanto você arrastava. Atualize a página e tente de novo.", 409);
  return withTx(async (session) => {
    const a = await touchAuction(first.auctionId, session);
    const total = a.totalLots ?? DEFAULT_TOTAL_LOTS;
    if (!Number.isInteger(to) || to < 1 || to > total) throw httpError(`Número inválido. Use de 1 a ${total}.`, 400);
    const lot = await lots.findOne({ _id }, { session });
    if (!lot) throw httpError("Lote não encontrado.", 404);
    const from = lot.lot;
    if (to === from) return { moved: [lotOut(lot)], swapped: null, from };
    const aid = lot.auctionId;
    const set = async (docId, cur, n) => {
      try {
        const r = await lots.updateOne({ _id: docId, lot: cur, ...OPEN_DOC }, { $set: { lot: n } }, { session });
        if (!r.modifiedCount) throw busy();
      } catch (err) {
        if (err.code === 11000) throw busy();
        throw err;
      }
    };
    const other = await lots.findOne({ auctionId: aid, lot: to }, { session });
    if (!other) {
      await set(_id, from, to);
    } else {
      const tmp = -(1 + parseInt(new ObjectId().toHexString().slice(-7), 16));
      await set(_id, from, tmp);
      await set(other._id, to, from);
      await set(_id, tmp, to);
      await pickups.updateMany({ lotId: other._id }, { $set: { lot: from } }, { session });
    }
    await pickups.updateMany({ lotId: _id }, { $set: { lot: to } }, { session });
    const moved = [lotOut({ ...lot, lot: to })];
    if (other) moved.push(lotOut({ ...other, lot: from }));
    return { moved, swapped: other ? { from, to } : null, from, auctionId: aid.toString() };
  });
}


