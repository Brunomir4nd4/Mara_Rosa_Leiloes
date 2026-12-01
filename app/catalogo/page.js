import { defaultAuctionId, listEntries, listPublicAuctions, listPublicLots } from "../../lib/db";
import { hasOriginLot, toPublicLot, toPublicRefugos } from "../../lib/catalog";
import { cookies } from "next/headers";
import Catalog from "../_catalogo/Catalog";
import { getSessionUser } from "../../lib/auth";
import { SESSION_COOKIE } from "../../lib/session";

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
    // sem campos internos de refugo (motivo) no que vai para o navegador do cliente
    const strip = ({ refugo, reasons, mediaCount, ...l }) => ({ ...l, entries: (l.entries ?? []).map(({ refugo: _r, reason, ...e }) => e) });
    // refugos: só a etiqueta Refugo (sem motivo, fotos, vídeo, destino ou fazenda) e só os que ainda estão no recinto
    const asRefugo = (l) => ({ ...strip(l), farm: null, video: null, refugo: true });
    const normalLots = publicLots.filter((l) => l.kind !== "REFUGO");
    const normal = new Map(entries.filter((e) => e.kind !== "REFUGO").map((e) => [e.id, e]));
    // refugo sem lote de origem (registrado como refugo no desembarque): número do lote de refugo do quadro, sem letra
    const loose = new Map(entries.filter((e) => e.kind === "REFUGO" && !hasOriginLot(e) && !e.destino).map((e) => [e.id, e]));
    // refugo separado de um lote: "12A", "12B"… (lote de origem + letra). Lote que mudou de número: a letra acompanha.
    // Refugo antigo (sem o id do lote na separação): o lote em que está o registro de onde ele foi separado.
    const lotNumbers = new Map(normalLots.map((l) => [l.id, l.lot]));
    const byId = new Map(entries.map((e) => [e.id, e]));
    const originLot = ({ separatedFrom: f }) => {
      const id = f.lotId ?? byId.get(f.entryId)?.lotId;
      return id ? lotNumbers.get(String(id)) : undefined;
    };
    const lots = [
      ...normalLots.map((l) => strip(toPublicLot(l, normal))),
      ...publicLots.filter((l) => l.kind === "REFUGO").map((l) => asRefugo(toPublicLot(l, loose))),
      ...toPublicRefugos(entries, originLot).map(asRefugo),
    ].filter((l) => l.quantity > 0);
    return <Catalog key={current?.id ?? "none"} lots={lots} auctions={auctions} current={current} viewer={viewer} />;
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
