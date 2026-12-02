import { defaultAuctionId, listEntries, listPublicAuctions, listPublicLotStatus, listPublicLots } from "../../lib/db";
import { toPublicLot } from "../../lib/catalog";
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
    const [entries, publicLots, statuses] = current
      ? await Promise.all([listEntries(current.id), listPublicLots(current.id), listPublicLotStatus(current.id)])
      : [[], [], []];
    // sem campos internos de refugo (motivo) no que vai para o navegador
    const strip = ({ refugo, reasons, mediaCount, ...l }) => ({ ...l, entries: (l.entries ?? []).map(({ refugo: _r, reason, ...e }) => e) });
    const normal = new Map(entries.filter((e) => e.kind !== "REFUGO").map((e) => [e.id, e]));
    // lote de refugo do quadro: todos veem, com a etiqueta Refugo e sem fazenda, motivo, fotos, vídeo ou destino.
    // Entram os refugos do lote ainda no recinto, inclusive os separados de outro lote e vinculados a ele;
    // o separado que não está em lote de refugo (12A, 12B…) fica só na aba Refugos.
    const loose = new Map(entries.filter((e) => e.kind === "REFUGO" && !e.destino).map((e) => [e.id, e]));
    const lots = publicLots
      .map((l) => (l.kind === "REFUGO" ? { ...strip(toPublicLot(l, loose)), farm: null, video: null, refugo: true } : strip(toPublicLot(l, normal))))
      .filter((l) => l.quantity > 0);
    return <Catalog key={current?.id ?? "none"} lots={lots} auctions={auctions} current={current} viewer={viewer} statuses={statuses} />;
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
