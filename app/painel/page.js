"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import FarmForm from "./FarmForm";
import CattleForm from "./CattleForm";
import LotsBoard from "./LotsBoard";
import PistaBoard from "./PistaBoard";
import SellerQueue from "./SellerQueue";
import RetiradaBoard from "./RetiradaBoard";
import AdminBoard from "./AdminBoard";
import ThemePicker, { useTheme } from "./ThemePicker";
import BrandLogo from "../_ui/BrandLogo";
import TopBar, { UserMenu } from "./TopBar";
import Kpis from "./Kpis";
import Assistant, { forgetAssistant } from "./Assistant";
import RefugosBoard from "./RefugosBoard";
import ChatBoard from "./ChatBoard";
import SalesBoard from "./SalesBoard";
import AuctionBar from "./AuctionBar";
import { OPEN_CHAT_EVENT, notifyNew } from "./chatNotify";
import { Toasts, useToasts } from "./Toasts";
import { UnsavedContext, useUnsavedGuard } from "./unsaved";
import { ConfirmContext, useConfirmHost } from "./confirm";
import { forgetTrucks } from "./trucks";
import { categoryLabel, categoryOf, lotTitle, summarize } from "../../lib/catalog";
import { STATUS_INFO, brl, channelLabel } from "../../lib/pista";
import { DATA_TABS, OFFICE, canListCriadores } from "../../lib/roles";

const SECTIONS = [
  { id: "farm", label: "Fazenda", title: "Cadastro da fazenda", sub: "Dados do titular e da propriedade." },
  { id: "cattle", label: "Desembarque", short: "Desemb.", title: "Desembarque", sub: "Registre o gado que chegou de cada fazenda. Depois, vincule na aba Lotes." },
  { id: "lots", label: "Lotes", title: "Lotes", sub: "Escolha um lote disponível e vincule a uma fazenda com o gado do desembarque." },
  { id: "pista", label: "Pista", title: "Pista", sub: "Durante o leilão: registre o resultado de cada lote. Os dados do desembarque já vêm preenchidos." },
  { id: "pickup", label: "Retirada", title: "Retirada", sub: "O comprador busca o gado arrematado. O saldo de cada lote vem do desembarque." },
  { id: "refugos", label: "Refugos", title: "Refugos", sub: "Animais com problema registrados no desembarque, com fotos e vídeos para o dono." },
  { id: "vendas", label: "Vendas", title: "Relatório de vendas", sub: "Resultado dos leilões, vindo da Pista. Filtre por período, fazenda, comprador e raça; visualize ou exporte em PDF." },
  { id: "chat", label: "Chat", title: "Chat", sub: "Converse com a equipe: grupo Geral e conversas individuais, com fotos e vídeos." },
  { id: "admin", label: "Admin", title: "Administração", sub: "Usuários do painel e suas funções, vídeos do catálogo e (só TI) infraestrutura e logs." },
];

const pad = (n) => String(n).padStart(2, "0");
// o usuário tem alguma aba que usa os dados do leilão (fazendas, leilões, desembarque e lotes)?
const usesData = (u) => Boolean(u?.tabs.some((t) => DATA_TABS.includes(t)));

// Ícones das abas (aparecem no menu lateral e na barra inferior do celular)
const NAV_ICONS = {
  farm: "M3 11 12 4l9 7v9h-6v-6H9v6H3z",
  cattle: "M3 6h12v10H3zm12 4h4l2 3v3h-6zM6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm11 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  lots: "M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z",
  pista: "M12 2a7 7 0 0 1 7 7c0 4-3 6-4 9H9c-1-3-4-5-4-9a7 7 0 0 1 7-7zm-3 18h6v2H9z",
  pickup: "M3 5h11v10H3zm11 4h4l3 3v3h-7zM6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm11 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 8l2 2 4-4",
  refugos: "M12 3 2 20h20zm0 6v5m0 3v.01",
  vendas: "M3 13h4v8H3zm7-6h4v14h-4zm7-4h4v18h-4z",
  chat: "M4 4h16v12H8l-4 4zM8 9h8M8 12h5",
  admin: "M12 2l8 3v6c0 5-3.4 9.4-8 11-4.6-1.6-8-6-8-11V5zm0 6a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};

export default function PainelPage() {
  const router = useRouter();
  const [active, setActive] = useState("farm");
  const [restored, setRestored] = useState(false);
  const [farms, setFarms] = useState([]);
  const [entries, setEntries] = useState([]);
  const [lots, setLots] = useState([]);
  const [pickups, setPickups] = useState([]);
  const [capacity, setCapacity] = useState({ total: 40, max: 500 });
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState(null); // usuário logado e abas que ele vê (padrão da função ou escolhidas pelo administrador)
  const meRef = useRef(null); // o mesmo, para a conferência das abas (foco e visibilidade chegam juntos)
  meRef.current = me;
  const tabsCheck = useRef(null); // conferência das abas em andamento
  const [refugos, setRefugos] = useState([]);
  const [criadores, setCriadores] = useState(null); // null = ainda não carregou
  const [criadoresErro, setCriadoresErro] = useState(false);
  // falha ao carregar ≠ nenhum criador: o formulário da fazenda mostra "Tentar de novo"
  const loadCriadores = () => api("/api/admin/criadores")
    .then((c) => { setCriadores(c); setCriadoresErro(false); })
    .catch(() => setCriadoresErro(true));
  const [sellers, setSellers] = useState([]); // vendedores (usuários Pista) para o escritório corrigir na Pista
  const [pistaView, setPistaView] = useState("resultado"); // escritório na Pista: "resultado" (console) ou "fila" (fila dos vendedores)
  const [auctions, setAuctions] = useState([]); // leilões (em andamento e finalizados)
  const [auctionId, setAuctionId] = useState(null); // leilão escolhido: Desembarque, Lotes, Pista e Retirada são dele
  const [auctionLoading, setAuctionLoading] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const [chatOpen, setChatOpen] = useState(null); // { id } conversa a abrir (clique na notificação)
  const chatPrev = useRef(null);
  const sections = me ? SECTIONS.filter((s) => me.tabs.includes(s.id)) : [];
  const can = (tab) => Boolean(me?.tabs.includes(tab));
  const { toasts, push, dismiss } = useToasts();
  const theme = useTheme();

  // Formulários com alterações não salvas: pergunta antes de trocar de aba ou de leilão, sair ou fechar a página
  const confirmHost = useConfirmHost(); // alertas de confirmação do painel (no lugar do window.confirm)
  const unsaved = useUnsavedGuard(confirmHost.confirm);
  const { confirmLeave } = unsaved;
  async function goTo(id) {
    if (id === active) return;
    if (!(await confirmLeave())) return;
    setActive(id);
    refreshTabs();
  }
  // Abas mudadas pelo administrador valem na hora: confere ao trocar de aba e ao voltar para a janela.
  // Aba tirada some do menu (e a aberta volta para a primeira); aba nova aparece.
  // Qualquer mudança (abas ou função) recarrega os dados: cada aba muda o que o servidor manda
  // (ex.: a Pista traz os valores; a Retirada, as retiradas; Fazenda/Desembarque/Lotes, os dados completos).
  function refreshTabs() {
    if (tabsCheck.current) return tabsCheck.current; // uma conferência por vez
    tabsCheck.current = (async () => {
      const u = await api("/api/auth/me").catch(() => null);
      const cur = meRef.current;
      if (!u || !cur || (u.tabs.join() === cur.tabs.join() && u.role === cur.role)) return;
      const next = { ...cur, tabs: u.tabs, role: u.role };
      meRef.current = next;
      setMe(next);
      if (!usesData(next)) { setFarms([]); setEntries([]); setLots([]); setPickups([]); }
      loadData(next).catch(() => {});
      push({ type: "info", title: "Suas abas mudaram", message: "O administrador mudou as abas que você pode ver." });
    })().finally(() => { tabsCheck.current = null; });
    return tabsCheck.current;
  }
  useEffect(() => {
    if (!me) return;
    const onFocus = () => document.visibilityState === "visible" && refreshTabs();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => { window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  // Efeitos: luz que segue o mouse nos cartões e ondulação ao clicar nos botões
  useEffect(() => {
    const SPOT = ".kpi,.vid-card,.usr,.rf-card,.rt-stats>div,.adm-stats>div,.dash form";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const move = (e) => {
      const el = e.target.closest?.(SPOT);
      if (!el) return;
      const r = el.getBoundingClientRect();
      el.style.setProperty("--mx", `${e.clientX - r.left}px`);
      el.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    const down = (e) => {
      if (reduce) return;
      const b = e.target.closest?.(".dash button");
      if (!b || b.disabled) return;
      const cs = getComputedStyle(b);
      if (cs.position === "static" || cs.overflow === "visible") return; // só onde a onda fica contida
      const r = b.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 2;
      const s = document.createElement("span");
      s.className = "ripple";
      s.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
      b.appendChild(s);
      s.addEventListener("animationend", () => s.remove());
    };
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerdown", down);
    return () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerdown", down); };
  }, []);

  // Lembra a aba aberta (URL ?aba= e sessão) para voltar ao mesmo lugar, ex.: depois do relatório
  useEffect(() => {
    let saved = new URLSearchParams(window.location.search).get("aba");
    try { saved ||= sessionStorage.getItem("painel:aba"); } catch {}
    if (SECTIONS.some((s) => s.id === saved)) setActive(saved);
    setRestored(true);
  }, []);
  // aba salva que o usuário não vê (ex.: Curral com ?aba=pista) volta para a primeira aba dele
  useEffect(() => {
    if (me && !me.tabs.includes(active)) setActive(me.tabs[0]);
  }, [me, active]);
  useEffect(() => {
    if (!restored) return; // só grava depois de restaurar a aba salva
    try { sessionStorage.setItem("painel:aba", active); } catch {}
    window.history.replaceState(null, "", `/painel?aba=${active}`);
  }, [active, restored]);

  // Chamada à API; se a sessão expirou, volta para o login.
  // Estável entre renders: o Chat usa como dependência dos polls (senão reinicia a cada toast).
  const api = useCallback(async (url, options) => {
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      // sessão encerrada/revogada: limpa o cookie antes de ir ao login (evita voltar direto ao painel)
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      forgetAssistant();
      router.replace("/login?next=/painel");
      throw new Error(data.error || "Sessão expirada.");
    }
    if (!res.ok) throw new Error(data.error || "Algo deu errado. Tente de novo.");
    return data;
  }, [router]);
  const clearChatOpen = useCallback(() => setChatOpen(null), []);

  // Carrega o que as abas do usuário usam: dados do leilão (Fazenda, Desembarque, Lotes, Pista, Retirada, Admin)
  // e/ou os refugos. Ex.: o Criador (só Refugos e Chat) carrega só os refugos dele.
  async function loadData(u) {
    if (!usesData(u)) {
      if (u.tabs.includes("refugos")) setRefugos(await api("/api/refugos"));
      return;
    }
    if (canListCriadores(u)) loadCriadores();
    if (u.tabs.includes("pista") && OFFICE.includes(u.role)) api("/api/admin/sellers").then(setSellers).catch(() => {});
    const [f, au] = await Promise.all([api("/api/admin/farms"), api("/api/admin/auctions")]);
    setFarms(f); setAuctions(au.auctions);
    // volta ao leilão que a pessoa estava vendo (se ainda existir); senão o em andamento
    let saved = null;
    try { saved = localStorage.getItem("painel:leilao"); } catch {}
    const pick = au.auctions.some((a) => a.id === saved) ? saved : au.defaultId;
    if (pick) await loadAuction(pick, u);
    setAuctionId(pick);
  }
  useEffect(() => {
    (async () => {
      const u = await api("/api/auth/me");
      setMe(u);
      await loadData(u);
    })()
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dados do leilão escolhido (desembarque, lotes, quantidade de lotes e retiradas)
  async function loadAuction(id, who = me) {
    const q = `?auction=${id}`;
    const [e, l, c, p] = await Promise.all([api(`/api/admin/entries${q}`), api(`/api/admin/lots${q}`), api(`/api/admin/lots/capacity${q}`),
      who?.tabs.includes("pickup") ? api(`/api/admin/pickups${q}`) : []]);
    setEntries(e); setLots(l); setCapacity(c); setPickups(p);
  }
  // devolve true se o leilão foi aberto (false: a pessoa preferiu continuar editando ou deu erro)
  async function chooseAuction(id) {
    if (id === auctionId) return true;
    if (!(await confirmLeave())) return false;
    setAuctionLoading(true);
    try {
      await loadAuction(id);
      setAuctionId(id);
      try { localStorage.setItem("painel:leilao", id); } catch {}
      return true;
    } catch (e) {
      push({ type: "error", title: "Não foi possível abrir o leilão", message: e.message });
    } finally {
      setAuctionLoading(false);
    }
  }
  // devolve a lista nova (o "Novo leilão" confere os em andamento e os refugos sem destino na hora de confirmar)
  const reloadAuctions = () => api("/api/admin/auctions").then((au) => { setAuctions(au.auctions); return au.auctions; }).catch(() => null);
  async function saveAuction(id, data) {
    const a = id
      ? await api(`/api/admin/auctions/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) })
      : await post("/api/admin/auctions", data);
    await reloadAuctions();
    if (!id) return { ...a, opened: await chooseAuction(a.id) };
    return a;
  }
  const auction = auctions.find((a) => a.id === auctionId) ?? null;

  const post = (url, body) => api(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  async function addFarm(data) {
    const farm = await post("/api/admin/farms", data);
    setFarms((l) => [...l, farm]);
    push({ title: "Fazenda cadastrada", message: `${farm.farmName} já pode receber desembarques.` });
  }

  async function addEntry(data) {
    const entry = await post("/api/admin/entries", { ...data, auctionId });
    setEntries((l) => [...l, entry]);
    const what = `${entry.quantity} ${categoryLabel(categoryOf(entry.sexType, entry.ageMonths), entry.quantity).toLowerCase()} · ${entry.farm}`;
    push(entry.kind === "REFUGO"
      ? { type: "info", title: "Refugo registrado", message: `${what}. Vincule em um lote de refugo na aba Lotes.` }
      : { title: "Desembarque registrado", message: `${what}. Vincule na aba Lotes.` });
    return entry;
  }

  // registro atualizado (ex.: anexos de foto/vídeo adicionados ou removidos)
  const updateEntry = (entry) => setEntries((l) => l.map((x) => (x.id === entry.id ? entry : x)));

  // Separar refugo (Desembarque ou Lotes): o registro original muda (ou vira refugo), nasce o refugo e o lote perde as cabeças
  function splitRefugo({ refugo, entry, lot, removedLot, mediaSent = 0, mediaFailed = [] }) {
    setEntries((l) => {
      const next = l.map((x) => (x.id === refugo.id ? refugo : entry && x.id === entry.id ? entry : x));
      return next.some((x) => x.id === refugo.id) ? next : [...next, refugo];
    });
    if (lot) setLots((l) => l.map((x) => (x.id === lot.id ? lot : x)));
    if (removedLot) setLots((l) => l.filter((x) => x.id !== removedLot.id));
    const n = refugo.quantity;
    const from = refugo.separatedFrom?.lot ? ` do lote ${pad(refugo.separatedFrom.lot)}` : "";
    push({
      title: refugo.separatedFrom?.calf
        ? `${n} ${n === 1 ? "cria separada" : "crias separadas"} como refugo (${categoryLabel(categoryOf(refugo.sexType, refugo.ageMonths), n)})`
        : `${n} ${n === 1 ? "cabeça separada" : "cabeças separadas"} como refugo (${categoryLabel(categoryOf(refugo.sexType, refugo.ageMonths), n)})`,
      message: `${refugo.farm}${from}. ${removedLot ? `O lote ${pad(removedLot.lot)} ficou vazio e foi desvinculado. ` : ""}${refugo.ownerName ? `Fica com o Criador ${refugo.ownerName}.` : "A fazenda não tem Criador: só a equipe vê."} ${mediaSent ? `${mediaSent === 1 ? "1 anexo enviado" : `${mediaSent} anexos enviados`}.` : mediaFailed.length ? "" : "Anexe fotos e vídeos no Desembarque."}`.trim(),
    });
    if (mediaFailed.length) {
      push({
        type: "error",
        title: mediaFailed.length === 1 ? "Um anexo do refugo não foi enviado" : `${mediaFailed.length} anexos do refugo não foram enviados`,
        message: `${mediaFailed.join("; ")}. O refugo foi separado: reenvie pela galeria do registro no Desembarque.`,
      });
    }
  }

  async function linkLot(data) {
    try {
      const lot = await post("/api/admin/lots", { ...data, auctionId });
      setLots((l) => [...l, lot]);
      setEntries((es) => es.map((e) => (lot.entryIds.includes(e.id) ? { ...e, lotId: lot.id } : e))); // KPI "Sem lote"
      reloadAuctions(); // barra do leilão: lotes e cabeças
      const s = summarize(entries.filter((e) => lot.entryIds.includes(e.id)));
      push({ title: `Lote ${pad(lot.lot)} vinculado`, message: `${lot.farm} · ${lotTitle(s)}` });
    } catch (e) {
      push({ type: "error", title: "Não foi possível vincular", message: e.message });
      throw e;
    }
  }

  async function unlinkLot(lot) {
    try {
      await api(`/api/admin/lots/${lot.id}`, { method: "DELETE" });
      setLots((l) => l.filter((x) => x.id !== lot.id));
      setEntries((es) => es.map((e) => (e.lotId === lot.id ? { ...e, lotId: null } : e)));
      reloadAuctions();
      push({ type: "info", title: `Lote ${pad(lot.lot)} desvinculado`, message: "O gado voltou para “Sem lote”." });
    } catch (e) {
      push({ type: "error", title: "Não foi possível desvincular", message: e.message });
      throw e; // o diálogo "Desvincular" continua aberto
    }
  }

  // Arrastar lote no quadro: muda só o número (destino ocupado = os dois trocam de número)
  async function moveLot(lot, to) {
    try {
      const r = await post(`/api/admin/lots/${lot.id}/move`, { to });
      const byId = new Map(r.lots.map((l) => [l.id, l]));
      setLots((l) => l.map((x) => byId.get(x.id) ?? x));
      if (can("pickup")) api(`/api/admin/pickups?auction=${auctionId}`).then(setPickups).catch(() => {});
      push(r.swapped
        ? { title: `Lotes ${pad(r.swapped.from)} e ${pad(r.swapped.to)} trocados`, message: "Só os números mudaram." }
        : { title: `Lote ${pad(lot.lot)} agora é o ${pad(to)}`, message: "Só o número mudou." });
    } catch (e) {
      push({ type: "error", title: "Não foi possível mudar o número", message: e.message });
      throw e;
    }
  }

  // delta > 0 adiciona lotes no final do quadro; delta < 0 remove lotes disponíveis do final
  async function resizeLots(delta) {
    const c = await post("/api/admin/lots/capacity", { ...(delta > 0 ? { add: delta } : { remove: -delta }), auctionId });
    setCapacity(c);
    reloadAuctions();
    const n = Math.abs(delta);
    push(delta > 0
      ? { title: n === 1 ? "1 lote adicionado" : `${n} lotes adicionados`, message: `O leilão agora tem ${c.total} lotes.` }
      : { type: "info", title: n === 1 ? "1 lote removido" : `${n} lotes removidos`, message: `O leilão agora tem ${c.total} lotes.` });
  }

  // Retirada do gado arrematado: atualiza o lote (saldo) e o histórico
  async function addPickup(data) {
    try {
      const { pickup, lot } = await post("/api/admin/pickups", data);
      setPickups((l) => [pickup, ...l]);
      setLots((l) => l.map((x) => (x.id === lot.id ? lot : x)));
      const saldo = Math.max(0, (lot.heads ?? 0) - (lot.pickedUp ?? 0));
      push({ title: `Retirada do lote ${pad(lot.lot)} registrada`, message: `${pickup.quantity} ${pickup.quantity === 1 ? "cabeça" : "cabeças"} · ${pickup.buyer}. ${saldo ? `Saldo: ${saldo}.` : "Lote concluído."}` });
      return pickup; // o formulário envia o anexo da GTA (opcional) depois
    } catch (e) {
      push({ type: "error", title: "Não foi possível registrar a retirada", message: e.message });
      throw e;
    }
  }

  async function removePickup(p) {
    try {
      const { lot } = await api(`/api/admin/pickups/${p.id}`, { method: "DELETE" });
      setPickups((l) => l.filter((x) => x.id !== p.id));
      if (lot) setLots((l) => l.map((x) => (x.id === lot.id ? lot : x)));
      push({ type: "info", title: "Retirada desfeita", message: `${p.quantity === 1 ? "1 cabeça voltou" : `${p.quantity} cabeças voltaram`} para o saldo do lote ${pad(p.lot)}.` });
    } catch (e) {
      push({ type: "error", title: "Não foi possível desfazer", message: e.message });
    }
  }

  // Resultado do lote na pista
  async function savePista(lot, data) {
    try {
      const updated = await api(`/api/admin/lots/${lot.id}/pista`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      setLots((l) => l.map((x) => (x.id === updated.id ? updated : x)));
      reloadAuctions(); // barra do leilão: vendidos
      // o comprador pode ter sido corrigido: atualiza o histórico de retiradas
      if (updated.pickedUp && can("pickup")) api(`/api/admin/pickups?auction=${auctionId}`).then(setPickups).catch(() => {});
      const p = updated.pista;
      const detail = p.status === "ARREMATADO" ? [brl(p.value), p.buyer, p.seller?.name, channelLabel(p.channel)].filter(Boolean).join(" · ")
        : p.status === "DEFENDIDO" ? `Proposta de ${brl(p.proposal)} recusada pelo dono`
        : STATUS_INFO[p.status].hint;
      push({ type: p.status === "ARREMATADO" ? "success" : "info", title: `Lote ${pad(updated.lot)} · ${STATUS_INFO[p.status].label}`, message: detail });
    } catch (e) {
      push({ type: "error", title: "Não foi possível salvar o lote", message: e.message });
      throw e;
    }
  }

  // Vendedor (usuário Pista) registra a venda do lote arrematado no próprio nome, com o canal
  async function claimSale(lot, channel) {
    try {
      const updated = await api(`/api/admin/lots/${lot.id}/pista`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel }),
      });
      setLots((l) => l.map((x) => (x.id === updated.id ? updated : x)));
      push({ type: "success", title: `Lote ${pad(updated.lot)} registrado`, message: `${brl(updated.pista.value)} · ${channelLabel(updated.pista.channel)}` });
    } catch (e) {
      push({ type: "error", title: "Não foi possível registrar", message: e.message });
      // outro vendedor pode ter pegado o lote: atualiza a fila
      if (auctionId) api(`/api/admin/lots?auction=${auctionId}`).then(setLots).catch(() => {});
      throw e;
    }
  }

  // Escritório na Fila dos vendedores: define ou corrige o vendedor e o canal de um lote arrematado
  async function setSale(lot, sellerId, channel) {
    try {
      const updated = await api(`/api/admin/lots/${lot.id}/pista`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ saleOnly: true, sellerId, channel, expectedSellerId: lot.pista?.seller?.id ?? null }),
      });
      setLots((l) => l.map((x) => (x.id === updated.id ? updated : x)));
      const p = updated.pista;
      push({ type: "success", title: `Lote ${pad(updated.lot)} atualizado`, message: [p.seller?.name ?? "Sem vendedor", channelLabel(p.channel)].filter(Boolean).join(" · ") });
    } catch (e) {
      push({ type: "error", title: "Não foi possível salvar o vendedor", message: e.message });
      throw e;
    }
  }

  // Fila dos vendedores ao vivo: com a fila aberta (vendedor, ou escritório em "Fila dos vendedores"),
  // busca os lotes a cada 5 s (lotes arrematados e registros dos vendedores chegam sozinhos)
  const queueOpen = active === "pista" && (me?.role === "PISTA" || pistaView === "fila");
  useEffect(() => {
    if (!queueOpen || !auctionId) return;
    let stale = false; // trocou de leilão ou fechou a fila: resposta em voo não sobrescreve os lotes
    const t = setInterval(() => {
      if (document.visibilityState === "visible") api(`/api/admin/lots?auction=${auctionId}`).then((l) => { if (!stale) setLots(l); }).catch(() => {});
    }, 5000);
    return () => { stale = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueOpen, auctionId]);

  async function logout() {
    if (!(await confirmLeave())) return;
    await fetch("/api/auth/logout", { method: "POST" });
    forgetAssistant();
    forgetTrucks(); // a próxima pessoa nesta aba não herda as sugestões de caminhão (o Curral não vê as da Retirada)
    router.replace("/login");
    router.refresh();
  }

  const section = sections.find((s) => s.id === active) ?? SECTIONS.find((s) => s.id === active);
  const changeAvatar = (url, how) => {
    setMe((m) => ({ ...m, avatar: url }));
    push(how === "saved" ? { title: "Foto atualizada", message: "Sua nova foto já aparece no painel." } : { type: "info", title: "Foto removida", message: "Voltamos a mostrar suas iniciais." });
  };
  // Chat fora da aba Chat: conta as não lidas e avisa (notificação + som) das mensagens novas, a cada 10 s
  useEffect(() => {
    if (!me || active === "chat" || !me.tabs?.includes("chat")) return;
    chatPrev.current = null;
    const tick = () => api("/api/chat").then((d) => {
      notifyNew(chatPrev.current, d.chats, d.me, { title: (c) => (c.id === "geral" ? "Geral · Mara Rosa Leilões" : c.name ?? "Chat") });
      chatPrev.current = d.chats;
      setChatUnread(d.chats.reduce((t, c) => t + c.unread, 0));
    }).catch(() => {});
    tick();
    const t = setInterval(tick, 10000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, active]);

  // clique numa notificação: abre a conversa no Chat
  useEffect(() => {
    const open = async (e) => {
      if (!(await confirmLeave())) return;
      setActive("chat");
      setChatOpen({ id: e.detail, at: Date.now() });
    };
    window.addEventListener(OPEN_CHAT_EVENT, open);
    return () => window.removeEventListener(OPEN_CHAT_EVENT, open);
  }, []);

  // mensagens novas: número no título da aba e bolinha vermelha no ícone (favicon)
  useEffect(() => {
    const base = "Mara Rosa Leilão – Painel";
    document.title = chatUnread > 0 ? `(${chatUnread > 99 ? "99+" : chatUnread}) ${base}` : base;
    const links = [...document.querySelectorAll("link[rel~=\"icon\"]")];
    links.forEach((l) => { l.dataset.orig ??= l.href; });
    if (!chatUnread) { links.forEach((l) => { l.href = l.dataset.orig; }); return; }
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      g.drawImage(img, 0, 0, 64, 64);
      g.beginPath(); g.arc(48, 16, 15, 0, Math.PI * 2); g.fillStyle = "#e53935"; g.fill();
      g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
      g.fillStyle = "#fff"; g.font = "bold 18px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(chatUnread > 9 ? "9+" : String(chatUnread), 48, 17);
      const url = c.toDataURL("image/png");
      links.forEach((l) => { l.href = url; });
    };
    img.src = "/logo.jpg";
  }, [chatUnread]);

  // aba Refugos: recarrega ao abrir (anexos e vínculos podem ter mudado em outra aba)
  useEffect(() => {
    if ((active === "farm" || active === "cattle") && canListCriadores(me)) { loadCriadores(); return; }
    if (active !== "refugos" || !me) return;
    api("/api/refugos").then(setRefugos).catch(() => {});
    if (canListCriadores(me)) loadCriadores();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, me]);

  // Editar cadastro da fazenda: leilões finalizados ficam com o cadastro antigo
  async function editFarm(farm, data) {
    const r = await api(`/api/admin/farms/${farm.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    setFarms((l) => l.map((x) => (x.id === r.farm.id ? r.farm : x)));
    if (r.renamed && auctionId) await loadAuction(auctionId).catch(() => {});
    push({
      title: "Fazenda atualizada",
      message: r.renamed
        ? `Agora é "${r.farm.farmName}" nos leilões em andamento.${r.keptFinished ? ` ${r.keptFinished === 1 ? "1 leilão finalizado mantém" : `${r.keptFinished} leilões finalizados mantêm`} o nome antigo.` : ""}`
        : "Os leilões finalizados mantêm o cadastro de quando foram finalizados.",
    });
  }

  async function changeFarmCriador(farm, criadorId) {
    try {
      const { farm: updated, changed } = await api(`/api/admin/farms/${farm.id}/criador`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ criadorId }) });
      setFarms((l) => l.map((x) => (x.id === updated.id ? updated : x)));
      if (changed && auctionId) api(`/api/admin/entries?auction=${auctionId}`).then(setEntries).catch(() => {});
      push({ title: "Criador definido", message: `${updated.farmName} agora é de ${updated.criadorName}.${changed ? ` ${changed === 1 ? "1 refugo dos leilões em andamento passou" : `${changed} refugos dos leilões em andamento passaram`} para ele.` : ""}` });
    } catch (e) {
      // o criador pode ter sido desativado em outra tela: atualiza a lista
      loadCriadores();
      push({ type: "error", title: "Não foi possível definir o criador", message: e.message });
    }
  }

  const updateLot = (lot) => setLots((l) => l.map((x) => (x.id === lot.id ? lot : x)));

  return (
    <ConfirmContext.Provider value={confirmHost.confirm}>
    <UnsavedContext.Provider value={unsaved.value}>
    <div className="dash">
      <aside className="side">
        <BrandLogo className="dlogo" />
        <nav aria-label="Navegação do painel">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              className={s.id === active ? "on" : ""}
              aria-current={s.id === active ? "page" : undefined}
              onClick={() => goTo(s.id)}
            >
              <svg className="nav-ico" viewBox="0 0 24 24" aria-hidden="true"><path d={NAV_ICONS[s.id]} /></svg>
              <span className="nav-l">{s.label}</span>{s.short && <span className="nav-s">{s.short}</span>}
              {s.id === "chat" && chatUnread > 0 && <em className="nav-badge">{chatUnread > 99 ? "99+" : chatUnread}</em>}
            </button>
          ))}
        </nav>
        {me && <div className="side-user"><UserMenu me={me} onLogout={logout} onAvatar={changeAvatar} compact /></div>}
        <ThemePicker theme={theme} />
        <button type="button" className="logout" onClick={logout}>Sair</button>
      </aside>
      <div className="main-col">
      {me && <TopBar me={me} section={section} onLogout={logout} onAvatar={changeAvatar} />}
      <main className={`content${["lots", "pista", "pickup", "refugos", "vendas", "chat", "admin"].includes(active) ? " wide" : ""}${active === "chat" ? " chat-tab" : ""}`} key={active}>
        <h1><span className="h1-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d={NAV_ICONS[section.id]} /></svg></span><span className="h1-t">{section.title}</span></h1>
        <p className="dsub">{section.sub}</p>
        {!loading && me && ["cattle", "lots", "pista", "pickup"].includes(active) && (
          <AuctionBar auctions={auctions} current={auction} onChoose={chooseAuction} onSave={saveAuction} onRefresh={reloadAuctions}
            canManage={me.role === "TI" || me.role === "ADMINISTRATIVO"} busy={auctionLoading} push={push} tab={active} />
        )}
        {!loading && me && (active === "farm" || active === "cattle") && <Kpis tab={active} farms={farms} entries={entries} criadores={criadores} />}
        {loadError && (
          <div className="vbox" role="alert">
            <span className="vbox-ico" aria-hidden="true">!</span>
            <div><strong>Não foi possível carregar os dados</strong><p>{loadError}</p></div>
          </div>
        )}
        {loading || !me ? (loadError ? null : 
          <div className="skel" aria-busy="true" aria-label="Carregando"><i /><i /><i /></div>
        ) : (
          <>
            {active === "farm" && <FarmForm records={farms} criadores={criadores} criadoresErro={criadoresErro} onRetryCriadores={loadCriadores} onAdd={addFarm} onCriadorChange={changeFarmCriador} onEdit={editFarm} />}
            {/* key = leilão: ao trocar de leilão (já confirmado), os formulários começam vazios no leilão novo */}
            {active === "cattle" && <CattleForm key={auctionId} records={entries} farms={farms} criadores={criadores} lots={lots} onAdd={addEntry} onEntryChange={updateEntry} locked={auction?.status === "FINALIZADO"} api={api} onSplitRefugo={splitRefugo} />}
            {active === "lots" && (
              <LotsBoard key={auctionId} lots={lots} entries={entries} farms={farms} total={capacity.total} max={capacity.max}
                onLink={linkLot} onUnlink={unlinkLot} onResize={resizeLots} onEntryChange={updateEntry} locked={auction?.status === "FINALIZADO"} onMove={moveLot} api={api} onSplitRefugo={splitRefugo}
                goToDesembarque={() => goTo("cattle")} />
            )}
            {active === "pickup" && (
              <RetiradaBoard key={auctionId} lots={lots} entries={entries} pickups={pickups} onAdd={addPickup} onRemove={removePickup} onPickupChange={(p) => setPickups((l) => l.map((x) => (x.id === p.id ? p : x)))} locked={auction?.status === "FINALIZADO"}
                goToPista={can("pista") ? () => goTo("pista") : undefined} />
            )}
            {active === "refugos" && can("refugos") && (
              <RefugosBoard me={me} refugos={refugos} api={api}
                onRefugoChange={(e) => { setRefugos((l) => l.map((x) => (x.id === e.id ? { ...e, lot: x.lot, code: x.code } : x))); updateEntry(e); }} />
            )}
            {active === "vendas" && can("vendas") && <SalesBoard api={api} />}
            {active === "chat" && can("chat") && (
              <ChatBoard me={me} api={api} push={push} onUnread={setChatUnread} openRequest={chatOpen} onOpenHandled={clearChatOpen} />
            )}
            {active === "admin" && can("admin") && (
              <AdminBoard me={me} lots={lots} entries={entries} api={api} push={push} onLotChange={updateLot} />
            )}
            {active === "pista" && can("pista") && (
              me.role === "PISTA" ? (
                <SellerQueue key={auctionId} me={me} lots={lots} entries={entries} onClaim={claimSale} locked={auction?.status === "FINALIZADO"} />
              ) : !OFFICE.includes(me.role) ? (
                <PistaBoard key={auctionId} lots={lots} entries={entries} onSave={savePista} goToLotes={() => goTo("lots")} auctionId={auctionId}
                  locked={auction?.status === "FINALIZADO"} />
              ) : (
                <>
                  <div className="pv-switch" role="tablist" aria-label="Visão da Pista">
                    {[["resultado", "Resultado dos lotes"], ["fila", "Fila dos vendedores"]].map(([id, text]) => (
                      <button key={id} type="button" role="tab" aria-selected={pistaView === id} className={pistaView === id ? "on" : ""}
                        onClick={async () => { if (id !== pistaView && (await confirmLeave())) setPistaView(id); }}>
                        {text}
                        {id === "fila" && (() => {
                          const n = lots.filter((l) => l.kind !== "REFUGO" && l.pista?.status === "ARREMATADO" && !l.pista.seller).length;
                          return n ? <em>{n}</em> : null;
                        })()}
                      </button>
                    ))}
                  </div>
                  {pistaView === "fila" ? (
                    <SellerQueue key={auctionId} me={me} lots={lots} entries={entries} office sellers={sellers} onSetSale={setSale} locked={auction?.status === "FINALIZADO"} />
                  ) : (
                    <PistaBoard key={auctionId} lots={lots} entries={entries} onSave={savePista} goToLotes={() => goTo("lots")} auctionId={auctionId}
                      locked={auction?.status === "FINALIZADO"} />
                  )}
                </>
              )
            )}
          </>
        )}
      </main>
      </div>
      {me && active !== "chat" && <Assistant me={me} tab={active} />}
      <Toasts toasts={toasts} dismiss={dismiss} />
      {confirmHost.dialog}
    </div>
    </UnsavedContext.Provider>
    </ConfirmContext.Provider>
  );
}
