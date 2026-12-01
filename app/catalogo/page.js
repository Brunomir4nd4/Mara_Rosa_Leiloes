import { defaultAuctionId, listEntries, listPublicAuctions, listPublicLots } from "../../lib/db";
import { hasOriginLot, refugoCodes, toPublicLot } from "../../lib/catalog";
import { cookies } from "next/headers";
import Catalog from "../_catalogo/Catalog";
import { getSessionUser } from "../../lib/auth";
import { SESSION_COOKIE } from "../../lib/session";
import { OFFICE } from "../../lib/roles";

// Catálogo público: lotes do quadro + dados do desembarque vinculados (lidos a cada acesso)
export const dynamic = "force-dynamic";
export const metadata = { title: "Mara Rosa Leilão – Catálogo de lotes" };

// ?leilao=<id> escolhe o leilão (cada leilão tem seus lotes 1, 2, 3…). Sem: o leilão em andamento mais próximo.
export default async function CatalogPage({ searchParams }) {
  try {
    // quem está vendo (cliente logado, equipe ou visitante): muda os botões do topo
    const who = await getSessionUser((await cookies()).get(SESSION_COOKIE)?.value).catch(() => null);
    const viewer = who ? { name: who.system ? "Conta do sistema" : who.name, client: who.role === "CLIENTE" } : null;
    const auctions = await listPublicAuctions();
    const asked = String((await searchParams)?.leilao ?? "");
    const def = (await defaultAuctionId())?.toString();
    const current = auctions.find((a) => a.id === asked) ?? auctions.find((a) => a.id === def) ?? auctions[0] ?? null;
    // sem leilão: nada (listEntries sem id traria o desembarque de todos os leilões)
    const [entries, publicLots] = current ? await Promise.all([listEntries(current.id), listPublicLots(current.id)]) : [[], []];
    // sem campos internos de refugo (motivo) no que vai para o navegador
    const strip = ({ refugo, reasons, mediaCount, ...l }) => ({ ...l, entries: (l.entries ?? []).map(({ refugo: _r, reason, ...e }) => e) });
    const normalLots = publicLots.filter((l) => l.kind !== "REFUGO");
    const normal = new Map(entries.filter((e) => e.kind !== "REFUGO").map((e) => [e.id, e]));
    const lots = normalLots.map((l) => strip(toPublicLot(l, normal)));

    // refugos (no recinto), com a etiqueta Refugo (sem motivo, fotos, vídeo ou destino):
    // TI e Administrativo veem todos; o Criador só os dele; os demais (visitante, cliente, Curral) nenhum
    const office = OFFICE.includes(who?.role);
    const mine = office || who?.role === "CRIADOR"
      ? entries.filter((e) => e.kind === "REFUGO" && !e.destino && (office || (e.ownerId && String(e.ownerId) === String(who.id))))
      : [];
    if (mine.length) {
      const asRefugo = (l) => ({ ...strip(l), video: null, refugo: true });
      // mesmo número da aba Refugos: a letra conta os refugos de todos os donos (ver refugoCodes)
      const lotNumbers = new Map(publicLots.map((l) => [l.id, l.lot]));
      const byId = new Map(entries.map((e) => [e.id, e]));
      const codes = refugoCodes(entries, (id) => lotNumbers.get(id), (id) => byId.get(id)?.lotId);
      // separado de um lote: um cartão por separação, "12A", "12B"…
      for (const e of mine.filter(hasOriginLot)) {
        const c = codes.get(e.id);
        if (c) lots.push({ ...asRefugo(toPublicLot({ id: e.id, lot: c.lot, farm: e.farm, entryIds: [e.id] }, new Map([[e.id, e]]))), suffix: c.suffix });
      }
      // registrado como refugo no desembarque: o lote de refugo do quadro, sem letra
      const loose = new Map(mine.filter((e) => !hasOriginLot(e)).map((e) => [e.id, e]));
      lots.push(...publicLots.filter((l) => l.kind === "REFUGO").map((l) => asRefugo(toPublicLot(l, loose))));
    }
    const visible = lots.filter((l) => l.quantity > 0);
    return <Catalog key={current?.id ?? "none"} lots={visible} auctions={auctions} current={current} viewer={viewer} />;
  } catch (e) {
    // banco fora do ar: mostra um aviso amigável em vez de erro 500
    console.error("Catálogo indisponível:", e.message);
    return (
      <main className="cat-down">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.jpg" alt="Mara Rosa Leilões – A vitrine do boi" width={886} height={861} />
        <h1>Catálogo temporariamente indisponível</h1>
        <p>Não conseguimos carregar os lotes agora. Tente de novo em alguns minutos.</p>
        <a href="/catalogo">Tentar de novo</a>
      </main>
    );
  }
}
