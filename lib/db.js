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
import { getDb } from "./mongodb";
import { withId } from "./api";
import { DEFAULT_TOTAL_LOTS, MAX_LOTS } from "./catalog";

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
    lotLocks: db.collection("lot_locks"),
  };
  setup ??= (async () => {
    await Promise.all([
      c.entries.createIndex({ farm: 1 }),
      c.entries.createIndex({ auctionId: 1, createdAt: 1 }),
      c.pickups.createIndex({ auctionId: 1 }),
      c.auctions.createIndex({ date: -1 }),
      // travas de número de lote (troca/vínculo ao mesmo tempo); somem sozinhas se o servidor cair no meio
      c.lotLocks.createIndex({ at: 1 }, { expireAfterSeconds: 120 }),
      c.entries.createIndex({ lotId: 1 }),
      c.pickups.createIndex({ lotId: 1 }),
      // nome de fazenda único; se já existirem duplicados antigos, segue sem o índice (a checagem no código continua)
      c.farms.createIndex({ farmName: 1 }, { unique: true, collation: SAME_NAME, name: "farmName_unico" })
        .catch((err) => console.error("Índice de nome de fazenda não criado (há nomes repetidos?):", err.message)),
    ]);
    await migrateAuctions(c);
    // número do lote é único DENTRO de cada leilão (cada leilão recomeça do lote 1)
    await c.lots.createIndex({ auctionId: 1, lot: 1 }, { unique: true, name: "lote_unico_por_leilao" });
    await migrateFarmIdsAndLocks(c);
    await healLotNumbers(c);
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
async function migrateFarmIdsAndLocks(c) {
  const MARK = "migracao-farmid-travas-v1";
  if (await c.settings.findOne({ _id: MARK })) return;
  for (const farm of await c.farms.find({}, { projection: { farmName: 1 } }).toArray()) {
    const q = { farm: farm.farmName, farmId: { $exists: false } };
    await Promise.all([
      c.entries.updateMany(q, { $set: { farmId: farm._id } }),
      c.lots.updateMany(q, { $set: { farmId: farm._id } }),
      c.pickups.updateMany(q, { $set: { farmId: farm._id } }),
    ]);
  }
  const finished = (await c.auctions.find({ status: "FINALIZADO" }, { projection: { _id: 1 } }).toArray()).map((a) => a._id);
  if (finished.length) {
    const q = { auctionId: { $in: finished } };
    await Promise.all([c.entries, c.lots, c.pickups].map((col) => col.updateMany(q, { $set: { locked: true } })));
  }
  await c.settings.updateOne({ _id: MARK }, { $set: { doneAt: new Date() } }, { upsert: true });
}

// Garantia: nenhum lote fica com número inválido (ex.: queda do servidor no meio de uma troca).
// Lote com número < 1 vai para o primeiro número livre do leilão.
async function healLotNumbers(c) {
  for (const bad of await c.lots.find({ lot: { $lt: 1 } }).toArray()) {
    const used = new Set((await c.lots.find({ auctionId: bad.auctionId, lot: { $gte: 1 } }, { projection: { lot: 1 } }).toArray()).map((l) => l.lot));
    let n = 1;
    while (used.has(n)) n++;
    await c.lots.updateOne({ _id: bad._id, lot: bad.lot }, { $set: { lot: n } }).catch(() => {});
    await c.auctions.updateOne({ _id: bad.auctionId }, { $max: { totalLots: n } });
    await c.pickups.updateMany({ lotId: bad._id }, { $set: { lot: n } });
    console.error(`Lote ${bad._id} estava com número ${bad.lot} e foi para o ${n}.`);
  }
}

// Registros de leilão finalizado têm "locked: true" (gravado ANTES de o leilão virar finalizado).
// Toda escrita em desembarque, lote ou retirada usa este filtro: uma gravação que chega no exato
// momento da finalização é recusada pelo próprio banco, sem janela entre "conferir" e "gravar".
const OPEN_DOC = { locked: { $ne: true } };

// Trava de número de lote (vincular e trocar ao mesmo tempo nunca pegam o mesmo número)
async function lockNumbers(aid, numbers) {
  const { lotLocks } = await collections();
  const ids = [...new Set(numbers)].map((n) => `${aid}:${n}`);
  const got = [];
  try {
    for (const _id of ids) { await lotLocks.insertOne({ _id, at: new Date() }); got.push(_id); }
  } catch (err) {
    if (got.length) await lotLocks.deleteMany({ _id: { $in: got } });
    if (err.code === 11000) throw httpError("Outra pessoa está mexendo neste lote agora. Tente de novo em alguns segundos.", 409);
    throw err;
  }
  return () => lotLocks.deleteMany({ _id: { $in: ids } }).catch(() => {});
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
    entries.aggregate([{ $group: { _id: "$auctionId", n: { $sum: 1 } } }]).toArray(),
  ]);
  const ls = new Map(lotStats.map((x) => [String(x._id), x]));
  const es = new Map(entryStats.map((x) => [String(x._id), x.n]));
  return list.map((a) => {
    const st = ls.get(String(a._id));
    return { ...auctionOut(a), linked: st?.linked ?? 0, heads: st?.heads ?? 0, sold: st?.sold ?? 0, entries: es.get(String(a._id)) ?? 0 };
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

export async function createAuction({ name, date, totalLots, place }) {
  const { auctions } = await collections();
  const doc = { _id: new ObjectId(), name, date, place: place ?? "", status: "ANDAMENTO", totalLots, createdAt: new Date() };
  await auctions.insertOne(doc);
  return auctionOut(doc);
}

export async function updateAuction(id, changes) {
  const { auctions, entries, lots, pickups } = await collections();
  const _id = toObjectId(id);
  // finalizado não volta atrás e não é mais editado
  if (_id) await openAuction(id);
  if (changes.status && changes.status !== "FINALIZADO") throw httpError("Um leilão em andamento só pode ser finalizado.", 400);
  const set = {};
  if (changes.name) set.name = changes.name;
  if (changes.date) set.date = changes.date;
  if (changes.place !== undefined) set.place = changes.place;
  if (changes.status) {
    set.status = changes.status;
    set.finishedAt = changes.status === "FINALIZADO" ? new Date() : null;
    // finalizou: guarda o cadastro das fazendas como está agora (edições futuras não mudam este leilão)
    if (changes.status === "FINALIZADO" && _id) set.farmsSnapshot = await farmsSnapshotOf(_id);
  }
  const finishing = changes.status === "FINALIZADO";
  const lockAll = () => Promise.all([entries, lots, pickups].map((col) => col.updateMany({ auctionId: _id }, { $set: { locked: true } })));
  // 1) trava os registros ANTES (gravações a partir daqui são recusadas pelo banco)
  if (finishing && _id) await lockAll();
  // 2) muda o leilão só se ele ainda estiver em andamento (no próprio update)
  const a = _id && (await auctions.findOneAndUpdate({ _id, status: "ANDAMENTO" }, { $set: set }, { returnDocument: "after" }));
  if (!a) {
    if (_id && (await auctions.findOne({ _id }, { projection: { _id: 1 } }))) await openAuction(id); // finalizado: 409
    throw httpError("Leilão não encontrado.", 404);
  }
  // 3) trava de novo o que foi criado entre o passo 1 e o 2
  if (finishing) await lockAll();
  return auctionOut(a);
}

// Para o catálogo público: leilões que têm lotes (só nome, data e situação)
export async function listPublicAuctions() {
  const { auctions, lots } = await collections();
  const withLots = await lots.distinct("auctionId", { kind: { $ne: "REFUGO" } });
  return (await auctions.find({ _id: { $in: withLots } }).sort({ date: -1 }).toArray())
    .map((a) => ({ id: a._id.toString(), name: a.name, date: a.date, status: a.status, place: a.place ?? "" }));
}

/* ---------- Fazendas ---------- */

export async function listFarms() {
  const { farms } = await collections();
  return (await farms.find().sort({ createdAt: 1 }).toArray()).map(withId);
}

export async function addFarm(data) {
  const { farms } = await collections();
  const exists = await farms.findOne({ farmName: data.farmName }, { collation: SAME_NAME });
  if (exists) throw httpError("Já existe uma fazenda com esse nome.", 409);
  const doc = { ...data, createdAt: new Date() };
  try {
    const { insertedId } = await farms.insertOne(doc);
    return withId({ _id: insertedId, ...doc });
  } catch (err) {
    // índice único: outra pessoa cadastrou o mesmo nome no mesmo instante
    if (err.code === 11000) throw httpError("Já existe uma fazenda com esse nome.", 409);
    throw err;
  }
}

// Define (ou remove) o Criador de uma fazenda.
// Edita o cadastro da fazenda. Leilões FINALIZADOS ficam com o cadastro de quando foram finalizados:
// - o nome antigo continua nos desembarques, lotes e retiradas deles (não são tocados);
// - o leilão guarda uma cópia do cadastro das fazendas no momento da finalização (farmsSnapshot).
// Nos leilões EM ANDAMENTO, se o nome mudou, desembarque, lotes e retiradas passam a usar o nome novo.
export async function updateFarm(id, data) {
  const _id = toObjectId(id);
  const { farms, entries, lots, pickups, auctions } = await collections();
  const before = _id && (await farms.findOne({ _id }));
  if (!before) throw httpError("Fazenda não encontrada.", 404);
  const renamed = data.farmName !== before.farmName;
  if (renamed && (await farms.findOne({ _id: { $ne: _id }, farmName: data.farmName }, { collation: SAME_NAME }))) {
    throw httpError("Já existe uma fazenda com esse nome.", 409);
  }
  let farm;
  try {
    farm = await farms.findOneAndUpdate({ _id }, { $set: { ...data, updatedAt: new Date() } }, { returnDocument: "after" });
  } catch (err) {
    if (err.code === 11000) throw httpError("Já existe uma fazenda com esse nome.", 409);
    throw err;
  }
  let moved = 0;
  let keptFinished = 0;
  if (renamed) {
    const open = (await auctions.find({ status: { $ne: "FINALIZADO" } }, { projection: { _id: 1 } }).toArray()).map((a) => a._id);
    // pelo id da fazenda (registros antigos sem farmId: pelo nome)
    const q = { $or: [{ farmId: _id }, { farmId: { $exists: false }, farm: before.farmName }], auctionId: { $in: open }, ...OPEN_DOC };
    const [e] = await Promise.all([
      entries.updateMany(q, { $set: { farm: data.farmName } }),
      lots.updateMany(q, { $set: { farm: data.farmName } }),
      pickups.updateMany(q, { $set: { farm: data.farmName } }),
    ]);
    moved = e.modifiedCount;
    keptFinished = (await entries.distinct("auctionId", { $or: [{ farmId: _id }, { farm: before.farmName }], auctionId: { $nin: open } })).length;
  }
  return { farm: withId(farm), previous: withId(before), renamed, moved, keptFinished };
}

// Cópia do cadastro das fazendas de um leilão (guardada ao finalizar)
async function farmsSnapshotOf(auctionId) {
  const { farms, entries } = await collections();
  const names = await entries.distinct("farm", { auctionId });
  const docs = await farms.find({ farmName: { $in: names } }).toArray();
  return names.map((name) => {
    const d = docs.find((x) => x.farmName === name);
    return d
      ? { farmName: d.farmName, tradeName: d.tradeName ?? "", ownerName: d.ownerName, cpf: d.cpf, phone: d.phone ?? "", cnpj: d.cnpj ?? "", criadorName: d.criadorName ?? null }
      : { farmName: name };
  });
}

// Os refugos ainda SEM dono passam para o novo Criador; os que já são de outro Criador continuam dele
// (um refugo nunca passa a ser visto por outro criador). Remover o Criador não mexe nos refugos.
export async function setFarmCriador(id, criador) {
  const _id = toObjectId(id);
  const { farms, entries, auctions } = await collections();
  const farm = _id && (await farms.findOneAndUpdate(
    { _id },
    { $set: { criadorId: criador?.id ?? null, criadorName: criador?.name ?? null } },
    { returnDocument: "after" },
  ));
  if (!farm) throw httpError("Fazenda não encontrada.", 404);
  let linked = 0;
  if (criador) {
    // só refugos de leilões EM ANDAMENTO: os de leilões finalizados nunca passam a outro Criador
    const open = (await auctions.find({ status: { $ne: "FINALIZADO" } }, { projection: { _id: 1 } }).toArray()).map((a) => a._id);
    const r = await entries.updateMany(
      {
        $and: [
          { $or: [{ farmId: _id }, { farmId: { $exists: false }, farm: farm.farmName }] },
          { $or: [{ ownerId: null }, { ownerId: { $exists: false } }] },
        ],
        kind: "REFUGO", auctionId: { $in: open }, ...OPEN_DOC,
      },
      { $set: { ownerId: criador.id, ownerName: criador.name } },
    );
    linked = r.modifiedCount;
  }
  return { farm: withId(farm), linked };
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
  data.auctionId = auction._id;
  const farm = await farms.findOne({ farmName: data.farm });
  if (!farm) throw httpError("Fazenda não encontrada. Cadastre a fazenda primeiro.", 400);
  // refugo: o dono é sempre o Criador cadastrado na fazenda (amarração Fazenda → Desembarque)
  if (data.kind === "REFUGO") {
    data.ownerId = farm.criadorId ?? null;
    data.ownerName = farm.criadorName ?? null;
  }
  const doc = { ...data, farmId: farm._id, createdAt: new Date() };
  const { insertedId } = await entries.insertOne(doc);
  // o leilão pode ter sido finalizado entre a conferência e a gravação: desfaz
  const { auctions } = await collections();
  if (!(await auctions.findOne({ _id: auction._id, status: "ANDAMENTO" }, { projection: { _id: 1 } }))) {
    await entries.deleteOne({ _id: insertedId });
    await openAuction(auction._id.toString());
  }
  // o Criador da fazenda pode ter mudado entre a leitura e a gravação: confere de novo
  if (doc.kind === "REFUGO") {
    const now = await farms.findOne({ _id: farm._id }, { projection: { criadorId: 1, criadorName: 1 } });
    if ((now?.criadorId ?? null) !== doc.ownerId) {
      doc.ownerId = now?.criadorId ?? null;
      doc.ownerName = now?.criadorName ?? null;
      await entries.updateOne({ _id: insertedId }, { $set: { ownerId: doc.ownerId, ownerName: doc.ownerName } });
    }
  }
  return { ...withId({ _id: insertedId, ...doc }), auctionId: doc.auctionId.toString() };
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

// Vincula (ou desvincula, com null) um refugo a um Criador — select da aba Refugos
// (PUT /api/admin/entries/[id]/owner). Só registros REFUGO; os outros dão 404.
export async function setEntryOwner(id, owner) {
  const _id = toObjectId(id);
  const { entries } = await collections();
  await assertEntryOpen(_id);
  const updated = _id && (await entries.findOneAndUpdate(
    { _id, kind: "REFUGO", ...OPEN_DOC },
    { $set: { ownerId: owner?.id ?? null, ownerName: owner?.name ?? null } },
    { returnDocument: "after" },
  ));
  if (!updated) { await assertEntryOpen(_id); throw httpError("Refugo não encontrado.", 404); }
  return withId(updated);
}

// Refugos: todos (equipe) ou só os de um Criador. Inclui o número do lote, se houver.
export async function listRefugos(ownerId) {
  const { entries, lots } = await collections();
  const filter = { kind: "REFUGO", ...(ownerId ? { ownerId } : {}) };
  const list = (await entries.find(filter).sort({ arrivedAt: -1, createdAt: -1 }).toArray()).map(withId);
  const lotIds = [...new Set(list.map((e) => e.lotId).filter(Boolean))];
  const lotDocs = lotIds.length ? await lots.find({ _id: { $in: lotIds } }, { projection: { lot: 1 } }).toArray() : [];
  const lotNo = new Map(lotDocs.map((l) => [String(l._id), l.lot]));
  return list.map((e) => ({ ...e, lot: e.lotId ? lotNo.get(String(e.lotId)) ?? null : null }));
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
  // refugo é sigiloso: nunca vai para o catálogo público
  const q = { kind: { $ne: "REFUGO" }, lot: { $gte: 1 }, ...(auctionId ? { auctionId: toObjectId(String(auctionId)) } : {}) };
  return (await lots.find(q, { projection: { pista: 0 } }).sort({ lot: 1 }).toArray()).map(lotOut);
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
  const total = auction.totalLots ?? DEFAULT_TOTAL_LOTS;
  if (!Number.isInteger(delta) || delta === 0) throw httpError("Informe uma quantidade válida.", 400);
  const next = total + delta;
  if (next > MAX_LOTS) throw httpError(`O leilão pode ter no máximo ${MAX_LOTS} lotes (hoje são ${total}).`, 400);
  if (next < 1) throw httpError("O leilão precisa ter pelo menos 1 lote.", 400);
  if (delta < 0 && (await highestLot(lots, aid)) > next) {
    throw httpError(`O lote ${await highestLot(lots, aid)} está vinculado. Desvincule antes de remover.`, 409);
  }
  const upd = await auctions.updateOne({ _id: aid, status: "ANDAMENTO" }, { $set: { totalLots: next } });
  if (!upd.matchedCount) await openAuction(aid.toString()); // finalizado no mesmo instante: 409
  // se alguém vinculou um lote do final no mesmo instante, volta o total para não esconder esse lote
  if (delta < 0) {
    const top = await highestLot(lots, aid);
    if (top > next) {
      await auctions.updateOne({ _id: aid }, { $max: { totalLots: top } });
      throw httpError(`O lote ${top} acabou de ser vinculado. A quantidade foi mantida em ${top}.`, 409);
    }
  }
  return { total: next };
}

// Vincula um lote disponível a uma fazenda e a registros do desembarque dessa fazenda.
// Cada registro é "reservado" com um update condicional (lotId vazio): se outra pessoa reservar
// algum ao mesmo tempo, a operação é desfeita e ninguém conta o mesmo gado em dois lotes.
export async function linkLot({ auctionId, lot, farm, entryIds }) {
  const { farms, entries, lots } = await collections();
  const auction = await openAuction(auctionId);
  const aid = auction._id;
  const total = auction.totalLots ?? DEFAULT_TOTAL_LOTS;
  if (!Number.isInteger(lot) || lot < 1 || lot > total) throw httpError(`Lote inválido. Use de 1 a ${total}.`, 400);
  const taken = await lots.findOne({ auctionId: aid, lot });
  if (taken) throw httpError(`O lote ${lot} já está vinculado à ${taken.farm}.`, 409);
  const farmDoc = await farms.findOne({ farmName: farm });
  if (!farmDoc) throw httpError("Fazenda não encontrada.", 400);

  const ids = [...new Set(entryIds)];
  if (!ids.length) throw httpError("Selecione ao menos um registro do desembarque.", 400);
  const objectIds = ids.map(toObjectId);
  if (objectIds.some((x) => !x)) throw httpError("Um dos registros selecionados é inválido. Atualize a página.", 400);

  const found = await entries.find({ _id: { $in: objectIds } }).toArray();
  if (found.length !== ids.length) throw httpError("Um dos registros selecionados não existe mais. Atualize a página.", 400);
  if (found.some((e) => e.farm !== farm)) throw httpError("Todos os registros precisam ser da fazenda escolhida.", 400);
  if (found.some((e) => String(e.auctionId) !== String(aid))) throw httpError("Todos os registros precisam ser do desembarque deste leilão.", 400);
  // lote de refugo só com refugo; lote normal só com gado normal
  const kinds = new Set(found.map((e) => (e.kind === "REFUGO" ? "REFUGO" : "NORMAL")));
  if (kinds.size > 1) throw httpError("Não misture refugo com gado normal no mesmo lote.", 400);
  const kind = [...kinds][0];
  const used = found.find((e) => e.lotId);
  if (used) {
    const other = await lots.findOne({ _id: used.lotId });
    throw httpError(`Um dos registros já está no lote ${other?.lot ?? "outro"}.`, 409);
  }

  const lotId = new ObjectId();
  const unlockNumber = await lockNumbers(aid, [lot]); // uma troca de números não pega este número agora
  const release = () => entries.updateMany({ lotId }, { $unset: { lotId: "" } });
  try {

  // 1) reserva os registros (só os que ainda estão sem lote e com o leilão em andamento)
  const claim = await entries.updateMany({ _id: { $in: objectIds }, lotId: { $exists: false }, ...OPEN_DOC }, { $set: { lotId } });
  if (claim.modifiedCount !== ids.length) {
    await release();
    await openAuction(aid.toString());
    throw httpError("Um dos registros acabou de ser vinculado em outro lote. Atualize a página.", 409);
  }

  // 2) grava o lote (o índice único do número impede dois vínculos no mesmo lote)
  const heads = found.reduce((s, e) => s + Number(e.quantity || 0), 0);
  const doc = { _id: lotId, auctionId: aid, lot, farm, farmId: farmDoc._id, kind, entryIds: ids, heads, pickedUp: 0, video: null, createdAt: new Date() };
  try {
    await lots.insertOne(doc);
  } catch (err) {
    await release();
    if (err.code === 11000) throw httpError(`O lote ${lot} acabou de ser vinculado por outra pessoa. Atualize a página.`, 409);
    throw err;
  }

  // 3) se a quantidade de lotes foi reduzida no mesmo instante, desfaz para o lote não sumir do quadro
  const after = await resolveAuction(aid.toString());
  if (lot > (after.totalLots ?? DEFAULT_TOTAL_LOTS) || after.status !== "ANDAMENTO") {
    await lots.deleteOne({ _id: lotId });
    await release();
    if (after.status !== "ANDAMENTO") await openAuction(aid.toString());
    throw httpError(`A quantidade de lotes acabou de mudar e o lote ${lot} não existe mais. Atualize a página.`, 409);
  }
  return lotOut(doc);
  } finally {
    await unlockNumber();
  }
}

// Desvincula (apaga) o lote. Os registros do desembarque voltam a ficar sem lote.
// A condição de status vai no próprio delete: um resultado gravado no mesmo instante nunca é apagado.
export async function unlinkLot(id) {
  const _id = toObjectId(id);
  const { lots, entries } = await collections();
  if (!_id) throw httpError("Lote não encontrado.", 404);
  const current = await lots.findOne({ _id }, { projection: { auctionId: 1 } });
  if (current?.auctionId) await openAuction(current.auctionId.toString());
  const removed = await lots.findOneAndDelete({
    _id, ...OPEN_DOC,
    $or: [{ "pista.status": { $exists: false } }, { "pista.status": "AGUARDANDO" }],
  });
  if (!removed) {
    await assertLotOpen(_id);
    if (await lots.findOne({ _id }, { projection: { _id: 1 } })) {
      throw httpError("Este lote já tem resultado na pista. Volte a situação para “Aguardando pista” antes de desvincular.", 409);
    }
    throw httpError("Lote não encontrado.", 404);
  }
  await entries.updateMany({ lotId: _id }, { $unset: { lotId: "" } });
  return lotOut(removed);
}

// Grava o resultado da pista do lote (já validado e normalizado pela API)
export async function setLotPista(id, pista) {
  const _id = toObjectId(id);
  const { lots } = await collections();
  await assertLotOpen(_id);
  // refugo não vai para a pista; lote com retirada de gado não pode deixar de ser "arrematado"
  const filter = { _id, kind: { $ne: "REFUGO" }, ...OPEN_DOC };
  if (pista.status !== "ARREMATADO") filter.$or = [{ pickedUp: { $exists: false } }, { pickedUp: 0 }];
  const updated = _id && (await lots.findOneAndUpdate(
    filter,
    { $set: { pista: { ...pista, updatedAt: new Date().toISOString() } } },
    { returnDocument: "after" }
  ));
  if (!updated) {
    await assertLotOpen(_id);
    const lot = _id && (await lots.findOne({ _id }));
    if (!lot) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
    if (lot.kind === "REFUGO") throw httpError("Lotes de refugo não vão para a pista.", 400);
    throw httpError("Este lote já teve gado retirado pelo comprador. Ele precisa continuar como “Arrematado”.", 409);
  }
  // comprador corrigido na Pista: as retiradas do lote passam a mostrar o nome certo
  if (updated.pista?.status === "ARREMATADO" && typeof updated.pista.buyer === "string") {
    const { pickups } = await collections();
    await pickups.updateMany({ lotId: updated._id, buyer: { $ne: updated.pista.buyer } }, { $set: { buyer: updated.pista.buyer } });
  }
  return lotOut(updated);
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
  await assertLotOpen(_id);

  const lot = await lots.findOneAndUpdate(
    {
      _id,
      kind: { $ne: "REFUGO" },
      "pista.status": "ARREMATADO",
      ...OPEN_DOC,
      $expr: { $lte: [{ $add: [{ $ifNull: ["$pickedUp", 0] }, quantity] }, { $ifNull: ["$heads", 0] }] },
    },
    { $inc: { pickedUp: quantity } },
    { returnDocument: "after" }
  );
  if (!lot) {
    await assertLotOpen(_id);
    const current = await lots.findOne({ _id });
    if (!current) throw httpError("Lote não encontrado. Ele pode ter sido desvinculado.", 404);
    if (current.pista?.status !== "ARREMATADO") throw httpError("Só dá para registrar retirada de lote arrematado.", 400);
    const saldo = Math.max(0, (current.heads ?? 0) - (current.pickedUp ?? 0));
    throw httpError(saldo ? `Quantidade maior que o saldo do lote (${saldo} cabeças a retirar).` : "Todo o gado deste lote já foi retirado.", 409);
  }

  const doc = {
    lotId: _id, auctionId: lot.auctionId ?? null, lot: lot.lot, farm: lot.farm, farmId: lot.farmId ?? null, buyer: lot.pista?.buyer ?? "",
    quantity, pickedAt, driver, truckModel, plate, gta: { number: gta }, notes, createdAt: new Date(),
  };
  try {
    const { insertedId } = await pickups.insertOne(doc);
    return { pickup: pickupOut({ _id: insertedId, ...doc }), lot: lotOut(lot) };
  } catch (err) {
    await lots.updateOne({ _id }, { $inc: { pickedUp: -quantity } }); // desfaz o saldo
    throw err;
  }
}

// Desfaz uma retirada registrada por engano (o saldo volta para o lote)
export async function removePickup(id) {
  const _id = toObjectId(id);
  const { lots, pickups } = await collections();
  const p = _id && (await pickups.findOne({ _id }, { projection: { lotId: 1 } }));
  if (p) await assertLotOpen(p.lotId);
  // apaga só se a retirada não está travada (leilão finalizado no mesmo instante)
  const removed = _id && (await pickups.findOneAndDelete({ _id, ...OPEN_DOC }));
  if (!removed) { if (p) await assertLotOpen(p.lotId); throw httpError("Retirada não encontrada.", 404); }
  const lot = await lots.findOneAndUpdate({ _id: removed.lotId }, { $inc: { pickedUp: -removed.quantity } }, { returnDocument: "after" });
  return { pickup: pickupOut(removed), lot: lot ? lotOut(lot) : null };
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
// Segurança:
// - os dois números ficam travados (lot_locks) durante a operação: vincular um lote ou outra troca não pegam
//   esses números no meio do caminho;
// - todo passo confere se gravou; se algo falhar, desfaz; e se nem o desfazer der certo, o lote vai para um
//   número livre (nunca fica com número temporário/negativo);
// - depois de gravar, confere de novo a quantidade de lotes e a situação do leilão (como o linkLot).
export async function moveLot(id, to) {
  const _id = toObjectId(id);
  const { lots, pickups } = await collections();
  const lot = _id && (await lots.findOne({ _id }));
  if (!lot) throw httpError("Lote não encontrado.", 404);
  const auction = await openAuction(lot.auctionId?.toString());
  const total = auction.totalLots ?? DEFAULT_TOTAL_LOTS;
  if (!Number.isInteger(to) || to < 1 || to > total) throw httpError(`Número inválido. Use de 1 a ${total}.`, 400);
  const from = lot.lot;
  if (to === from) return { moved: [lotOut(lot)], swapped: null, from };
  const aid = lot.auctionId;
  const busy = () => httpError("O quadro mudou enquanto você arrastava. Atualize a página e tente de novo.", 409);
  const set = (docId, cur, n) => lots.updateOne({ _id: docId, lot: cur, ...OPEN_DOC }, { $set: { lot: n } });
  const unlock = await lockNumbers(aid, [from, to]);
  try {
    const other = await lots.findOne({ auctionId: aid, lot: to });
    let swapped = null;
    if (!other) {
      let r;
      try { r = await set(_id, from, to); } catch (err) { if (err.code === 11000) throw busy(); throw err; }
      if (!r.modifiedCount) { await openAuction(aid.toString()); throw busy(); }
    } else {
      // troca em 3 passos com um número temporário único (negativo, nunca usado por lote real)
      const tmp = -(1 + parseInt(new ObjectId().toHexString().slice(-7), 16));
      const s1 = await set(_id, from, tmp).catch(() => ({ modifiedCount: 0 }));
      if (!s1.modifiedCount) { await openAuction(aid.toString()); throw busy(); }
      const s2 = await set(other._id, to, from).catch(() => ({ modifiedCount: 0 }));
      if (!s2.modifiedCount) { await restore(_id, tmp, from, aid); throw busy(); }
      const s3 = await set(_id, tmp, to).catch(() => ({ modifiedCount: 0 }));
      if (!s3.modifiedCount) {
        await set(other._id, from, to).catch(() => {}); // devolve B
        await restore(_id, tmp, from, aid);
        throw busy();
      }
      swapped = { from, to };
    }
    // a quantidade de lotes pode ter sido reduzida ao mesmo tempo: o lote não pode passar do total
    const after = await resolveAuction(aid.toString());
    if (to > (after.totalLots ?? DEFAULT_TOTAL_LOTS)) {
      if (swapped) {
        // desfaz a troca na ordem certa: libera o número `to`, devolve B e depois A
        const tmp2 = -(1 + parseInt(new ObjectId().toHexString().slice(-7), 16));
        await set(_id, to, tmp2).catch(() => {});
        await set(other._id, from, to).catch(() => {});
        await restore(_id, tmp2, from, aid);
      } else {
        await restore(_id, to, from, aid);
      }
      throw httpError(`A quantidade de lotes acabou de mudar e o lote ${to} não existe mais. Atualize a página.`, 409);
    }
    await pickups.updateMany({ lotId: _id }, { $set: { lot: to } });
    if (swapped) await pickups.updateMany({ lotId: other._id }, { $set: { lot: from } });
    const moved = [lotOut({ ...lot, lot: to })];
    if (swapped) moved.push(lotOut({ ...other, lot: from }));
    return { moved, swapped, from };
  } finally {
    await unlock();
  }
}

// Desfaz um passo da troca: volta o lote para `back`; se não der, vai para o primeiro número livre (nunca fica negativo)
async function restore(_id, cur, back, aid) {
  const { lots } = await collections();
  const r = await lots.updateOne({ _id, lot: cur }, { $set: { lot: back } }).catch(() => ({ modifiedCount: 0 }));
  if (r.modifiedCount) return;
  const used = new Set((await lots.find({ auctionId: aid, lot: { $gte: 1 } }, { projection: { lot: 1 } }).toArray()).map((l) => l.lot));
  let n = 1;
  while (used.has(n)) n++;
  await lots.updateOne({ _id, lot: { $lt: 1 } }, { $set: { lot: n } }).catch(() => {});
}
