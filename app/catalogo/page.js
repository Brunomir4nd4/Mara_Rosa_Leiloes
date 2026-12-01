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
    const [entries, publicLots, statuses] = await Promise.all([
      listEntries(current?.id), current ? listPublicLots(current.id) : [], current ? listPublicLotStatus(current.id) : [],
    ]);
    // refugos (animais com problema) não aparecem para o público
    const entriesById = new Map(entries.filter((e) => e.kind !== "REFUGO").map((e) => [e.id, e]));
    const lots = publicLots
      .map((l) => toPublicLot(l, entriesById))
      // sem campos internos de refugo no que vai para o navegador do cliente
      .map(({ refugo, reasons, ...l }) => ({ ...l, entries: (l.entries ?? []).map(({ refugo: _r, reason, ...e }) => e) }))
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
