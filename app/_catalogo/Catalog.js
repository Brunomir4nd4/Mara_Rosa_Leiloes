"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Select from "../_ui/Select";
import { BREEDS, CATEGORIES, QUALITIES, ageLabel, categoryLabel, label, lotTitle, resolutionLabel, sexLabel } from "../../lib/catalog";
import Icon from "../_ui/Icon";
import PageTheme from "../_ui/PageTheme";
import BrandLogo from "../_ui/BrandLogo";
import { CountUp } from "../painel/Kpis";
import { PUBLIC_STATUS_INFO } from "../../lib/pista";

const LIVE_EVERY = 5000; // ms entre as consultas do status ao vivo

const SEX_TABS = [
  { id: "ALL", label: "Todos" },
  { id: "MACHO", label: "Machos" },
  { id: "FEMEA", label: "Fêmeas" },
];
const MALE_CATEGORIES = ["BEZERROS", "GARROTES", "BOIS"];
const SORTS = {
  lot: { label: "Nº do lote", fn: (a, b) => a.lot - b.lot },
  qtyDesc: { label: "Mais cabeças", fn: (a, b) => b.quantity - a.quantity || a.lot - b.lot },
  ageAsc: { label: "Mais novos", fn: (a, b) => a.ageMin - b.ageMin || a.lot - b.lot },
  ageDesc: { label: "Mais velhos", fn: (a, b) => b.ageMax - a.ageMax || a.lot - b.lot },
};
const NO_FILTERS = { category: [], quality: [], breed: [] };
// filtro → campo (lista) do lote. Um lote pode juntar vários registros do desembarque.
const FIELD = { category: "categories", quality: "qualities", breed: "breeds" };

const fmt = (n) => n.toLocaleString("pt-BR");
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const lotNo = (n) => String(n).padStart(2, "0");

function QualityBadges({ qualities, refugo = false }) {
  if (!qualities?.length && !refugo) return null;
  return (
    <span className="qs">
      {refugo && <span className="q q-refugo inline">Refugo</span>}
      {qualities.map((q) => <span key={q} className={`q q-${q.toLowerCase()} inline`}>{label(q)}</span>)}
    </span>
  );
}

// Selo do status do lote na pista (ao vivo). "Aguardando" só aparece como "Próximo" no lote que vem a seguir.
function StatusBadge({ status, next, inline }) {
  if (next) return <span className={`lst lst-next${inline ? " inline" : ""}`}>Próximo na pista</span>;
  if (!status || status === "AGUARDANDO") return null;
  return <span className={`lst lst-${status.toLowerCase()}${inline ? " inline" : ""}`}>{PUBLIC_STATUS_INFO[status].label}</span>;
}

// Consulta o status dos lotes enquanto o leilão está em andamento (pausa com a aba do navegador escondida)
function useLiveStatus(current, initial) {
  const [list, setList] = useState(initial);
  const [live, setLive] = useState(current?.status === "ANDAMENTO");
  const id = current?.id;
  useEffect(() => {
    if (!live || !id) return;
    let stop = false, busy = false, timer;
    async function tick() {
      if (busy || stop) return;
      busy = true;
      try {
        if (document.visibilityState === "visible") {
          const r = await fetch(`/api/catalogo/status?leilao=${id}`, { cache: "no-store" });
          if (r.ok && !stop) {
            const d = await r.json();
            setList(d.lots);
            if (d.auction.status !== "ANDAMENTO") setLive(false);
          }
        }
      } catch {} finally {
        busy = false;
        if (!stop) timer = setTimeout(tick, LIVE_EVERY);
      }
    }
    timer = setTimeout(tick, LIVE_EVERY);
    // voltou para a aba: atualiza na hora
    const onVis = () => { if (document.visibilityState === "visible" && !busy) { clearTimeout(timer); tick(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { stop = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
  }, [live, id]);
  return { list, live };
}

// Faixa "Ao vivo": último lote que saiu da pista, o próximo e o andamento
function LiveBar({ live, last, next, done, total, sold, history, onOpen }) {
  return (
    <section className={`live${live ? " on" : ""}`} aria-label="Acompanhe os lotes na pista">
      <div className="live-row" aria-live="polite">
      <span className="live-tag"><i aria-hidden="true" />{live ? "Ao vivo" : "Resultado"}</span>
      <div className="live-item">
        <small>Último lote</small>
        {last ? (
          <button type="button" onClick={() => onOpen(last.id)}>
            <b>Lote {lotNo(last.lot)}</b><StatusBadge status={last.status} inline />
          </button>
        ) : <span className="live-none">Nenhum lote passou pela pista ainda</span>}
      </div>
      {live && next && (
        <div className="live-item">
          <small>Próximo</small>
          <button type="button" onClick={() => onOpen(next.id)}><b>Lote {lotNo(next.lot)}</b></button>
        </div>
      )}
      <div className="live-item live-count">
        <small>Andamento</small>
        <span><b>{done}</b> de {total} lotes · <b>{sold}</b> {sold === 1 ? "arrematado" : "arrematados"}</span>
        <span className="live-prog" aria-hidden="true"><span style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></span>
      </div>
      </div>

      {/* histórico: todos os lotes em sequência, cada um com o seu status */}
      <div className="live-hist">
        <small>Histórico da pista</small>
        <ol>
          {history.map((s) => {
            const isNext = next?.id === s.id;
            const st = isNext ? "next" : s.status.toLowerCase();
            const text = isNext ? "Próximo" : PUBLIC_STATUS_INFO[s.status].label;
            return (
              <li key={s.id}>
                <button type="button" className={`lh lh-${st}${last?.id === s.id ? " last" : ""}`} onClick={() => onOpen(s.id)}
                  aria-label={`Lote ${s.lot}: ${text}. Ver detalhes`}>
                  <b>{lotNo(s.lot)}</b><span>{text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

function LotCard({ lot, index, onOpen, status, next }) {
  const videoRef = useRef(null);
  const res = lot.video && resolutionLabel(lot.video.width, lot.video.height);

  // Prévia muda ao passar o mouse; no toque, o clique abre direto o player
  const play = () => videoRef.current?.play().catch(() => {});
  const stop = () => {
    const v = videoRef.current;
    if (v) { v.pause(); v.currentTime = 0.1; }
  };

  const title = lotTitle(lot);
  const mixed = lot.categories.length > 1;

  return (
    <li className="card" style={{ "--i": Math.min(index, 12) }}>
      <button type="button" className="card-btn" onClick={() => onOpen(lot)} onMouseEnter={play} onMouseLeave={stop}
        onFocus={play} onBlur={stop}
        aria-label={`Lote ${lot.lot}${lot.refugo ? " (refugo)" : ""}: ${title}${mixed ? ` (${lot.categories.map(label).join(", ")})` : ""}, ${lot.breeds.map(label).join(" e ")}, ${ageLabel(lot.ageMin, lot.ageMax)}${lot.qualities.length ? `, qualidade ${lot.qualities.map(label).join(" e ")}` : ""}. Ver detalhes`}>
        <div className="media">
          {lot.video ? (
            <>
              <video ref={videoRef} src={`${lot.video.url}#t=0.1`} muted loop playsInline preload="metadata" tabIndex={-1} />
              <span className="play" aria-hidden="true" />
            </>
          ) : (
            <div className="novideo" aria-hidden="true">
              <BrandLogo className="nv-logo" />
            </div>
          )}
          <span className="lotno" aria-hidden="true"><small>Lote</small>{lotNo(lot.lot)}</span>
          {res && <span className="res">{res}</span>}
          <StatusBadge status={status} next={next} />
        </div>
        <div className="info">
          <div className="info-head">
            <h3>{title}</h3>
            <QualityBadges qualities={lot.qualities} refugo={lot.refugo} />
          </div>
          {mixed && <p className="mix" aria-hidden="true">{lot.categories.map(label).join(" + ")}</p>}
          <ul className="specs" aria-hidden="true">
            <li><span>Raça</span>{lot.breeds.map(label).join(" / ")}</li>
            <li><span>Idade</span>{ageLabel(lot.ageMin, lot.ageMax)}</li>
            <li><span>Sexo</span>{sexLabel(lot.sex)}</li>
          </ul>
          {lot.farm && <p className="farm">{lot.farm}</p>}
        </div>
      </button>
    </li>
  );
}

function Player({ lot, onClose, status, next }) {
  const dialog = useRef(null);

  useEffect(() => {
    const d = dialog.current;
    if (lot && !d.open) d.showModal();
    if (!lot && d.open) d.close();
  }, [lot]);

  const res = lot?.video && resolutionLabel(lot.video.width, lot.video.height);

  return (
    <dialog ref={dialog} className="player" onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()}
      aria-labelledby="player-title">
      {lot && (
        <div className="player-box">
          <button type="button" className="close" onClick={onClose} aria-label="Fechar"><Icon name="x" /></button>
          <div className="player-media">
            {lot.video ? (
              // Arquivo original, sem recompressão: o navegador exibe na resolução enviada
              <video key={lot.id} src={lot.video.url} controls autoPlay playsInline preload="auto" />
            ) : (
              <div className="novideo">
                <BrandLogo className="nv-logo" />
              </div>
            )}
          </div>
          <div className="player-info">
            <p className="kicker">Lote {lotNo(lot.lot)}</p>
            <h2 id="player-title">{lotTitle(lot)}</h2>
            <div className="tags">
              <QualityBadges qualities={lot.qualities} refugo={lot.refugo} />
              {res && <span className="res inline">{res}</span>}
              <StatusBadge status={status} next={next} inline />
            </div>
            <dl>
              <div><dt>Quantidade</dt><dd>{plural(lot.quantity, "cabeça", "cabeças")}</dd></div>
              <div><dt>Sexo</dt><dd>{sexLabel(lot.sex)}</dd></div>
              <div><dt>Idade</dt><dd>{ageLabel(lot.ageMin, lot.ageMax)}</dd></div>
              <div><dt>Raça</dt><dd>{lot.breeds.map(label).join(" / ")}</dd></div>
              {lot.farm && <div><dt>Fazenda</dt><dd>{lot.farm}</dd></div>}
            </dl>
            <h3 className="comp-title">Composição do lote</h3>
            <ul className="comp">
              {lot.entries.map((e, i) => (
                <li key={i}>
                  <strong>{fmt(e.quantity)} {categoryLabel(e.category, e.quantity)}</strong>
                  <span>{label(e.breed)} · {plural(e.ageMonths, "mês", "meses")}{e.quality ? ` · ${label(e.quality)}` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </dialog>
  );
}

// Efeitos: cartões inclinam e recebem luz seguindo o mouse; botão "voltar ao topo"
function useCatalogEffects() {
  const [showTop, setShowTop] = useState(false);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const move = (e) => {
      const el = e.target.closest?.(".cat .card-btn, .cat .stats>div");
      if (!el) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      el.style.setProperty("--mx", `${x}px`);
      el.style.setProperty("--my", `${y}px`);
      if (!reduce && el.classList.contains("card-btn")) {
        el.style.setProperty("--ry", `${((x / r.width) - 0.5) * 6}deg`);
        el.style.setProperty("--rx", `${(0.5 - (y / r.height)) * 6}deg`);
      }
    };
    const leave = (e) => {
      const el = e.target.closest?.(".cat .card-btn");
      if (el && !el.contains(e.relatedTarget)) { el.style.setProperty("--rx", "0deg"); el.style.setProperty("--ry", "0deg"); }
    };
    const scroll = () => setShowTop(window.scrollY > 700);
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerout", leave);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerout", leave); window.removeEventListener("scroll", scroll); };
  }, []);
  return showTop;
}

const fmtDay = (d) => (d ? d.split("-").reverse().join("/") : "");
const longDay = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });

export default function Catalog({ lots, auctions = [], current = null, viewer = null, statuses = [] }) {
  useCatalogEffects();
  const { list: liveList, live } = useLiveStatus(current, statuses);

  // Status ao vivo só dos lotes que aparecem no catálogo
  const pista = useMemo(() => {
    const ids = new Set(lots.map((l) => l.id));
    const shown = liveList.filter((s) => ids.has(s.id)).sort((a, b) => a.lot - b.lot);
    const done = shown.filter((s) => s.status !== "AGUARDANDO");
    const last = done.reduce((a, b) => (!a || (b.at ?? "") > (a.at ?? "") ? b : a), null);
    const waiting = shown.filter((s) => s.status === "AGUARDANDO");
    // próximo: o primeiro aguardando depois do último que saiu (ou o primeiro aguardando)
    const next = last ? (waiting.find((s) => s.lot > last.lot) ?? waiting[0] ?? null) : null;
    return {
      shown, byId: new Map(shown.map((s) => [s.id, s.status])), last, next: live ? next : null,
      done: done.length, total: shown.length, sold: done.filter((s) => s.status === "ARREMATADO").length,
    };
  }, [lots, liveList, live]);
  const [sex, setSex] = useState("ALL");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [sort, setSort] = useState("lot");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(null);

  // Categorias que fazem sentido para a aba de sexo escolhida
  const categories = CATEGORIES.filter((c) =>
    sex === "ALL" ? true : sex === "MACHO" ? MALE_CATEGORIES.includes(c) : !MALE_CATEGORIES.includes(c)
  );

  function changeSex(id) {
    setSex(id);
    // tira categorias que não pertencem à nova aba
    setFilters((f) => ({
      ...f,
      category: f.category.filter((c) => id === "ALL" || (id === "MACHO") === MALE_CATEGORIES.includes(c)),
    }));
  }

  const toggle = (key, value) =>
    setFilters((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] }));

  const [showFilters, setShowFilters] = useState(false); // celular: grupos de filtros recolhidos
  const activeCount = Object.values(filters).reduce((t, v) => t + v.length, 0);
  const hasFilters = sex !== "ALL" || Object.values(filters).some((v) => v.length) || search;
  const clear = () => { setSex("ALL"); setFilters(NO_FILTERS); setSearch(""); };

  // Aplica todos os filtros, menos o grupo "skip" (para contar quantos lotes cada opção traria)
  // Busca pelo nº do lote aceita com ou sem zero à esquerda ("3", "03" e "003" acham o lote 3)
  const term = search.replace(/^0+(?=\d)/, "");
  const matches = (l, skip) =>
    (sex === "ALL" || l.sexes.includes(sex)) &&
    (!search || String(l.lot).includes(term) || lotNo(l.lot).includes(search)) &&
    Object.keys(filters).every((k) => k === skip || !filters[k].length || filters[k].some((v) => l[FIELD[k]].includes(v)));

  const visible = useMemo(
    () => lots.filter((l) => matches(l)).sort(SORTS[sort].fn),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lots, sex, filters, sort, search]
  );
  const countFor = (key, value) => lots.filter((l) => l[FIELD[key]].includes(value) && matches(l, key)).length;
  const countSex = (id) => lots.filter((l) => id === "ALL" || l.sexes.includes(id)).length;

  const heads = visible.reduce((s, l) => s + l.quantity, 0);
  const males = visible.reduce((s, l) => s + l.males, 0);
  const sexIndex = SEX_TABS.findIndex((t) => t.id === sex);

  const chipGroups = [
    { key: "category", title: "Categoria", options: categories },
    { key: "quality", title: "Qualidade", options: QUALITIES },
    { key: "breed", title: "Raça", options: BREEDS },
  ];

  return (
    <div className="cat">
      <header className="cat-top">
        <a href="/catalogo" className="brand" aria-label="Mara Rosa Leilões – catálogo">
          <BrandLogo className="cb-logo" />
        </a>
        <div className="cat-hero">
          <div className="cat-actions">
          {viewer?.client ? (
            <span className="cat-account">
              <span className="ca-hello"><small>Olá,</small>{viewer.name.split(" ")[0]}</span>
              <button type="button" className="ca-out" onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/catalogo"; }}>Sair</button>
            </span>
          ) : viewer ? (
            <a href="/painel" className="to-login">
              <span className="tl-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12z" /></svg></span>
              <span className="tl-txt"><small>Voltar para</small>Painel</span>
            </a>
          ) : (
            <span className="cat-account">
              <a href="/login" className="ca-in">Entrar</a>
              <a href="/cadastro" className="ca-signup">Cadastre-se</a>
            </span>
          )}
          <PageTheme placement="inline" />
          </div>
          <p className="kicker">A vitrine do boi</p>
          <h1>Catálogo de lotes</h1>
          <p className="lead">{current
            ? <>Lotes do <b>{current.name}</b> · {longDay(current.date)}{current.place ? ` · ${current.place}` : ""}. Categoria, raça, idade e qualidade de cada um.</>
            : "Confira os lotes deste leilão: categoria, raça, idade e qualidade de cada um."}</p>
        </div>
      </header>

      {auctions.length > 0 && (
        <nav className="cat-auctions" aria-label="Leilões por data">
          <span className="ca-label">Leilões</span>
          <div className="ca-list">
            {[...auctions].sort((a, b) => (a.status === b.status ? (a.status === "ANDAMENTO" ? a.date.localeCompare(b.date) : b.date.localeCompare(a.date)) : a.status === "ANDAMENTO" ? -1 : 1)).map((a) => (
              <a key={a.id} href={`/catalogo?leilao=${a.id}`} className={`ca-chip${a.id === current?.id ? " on" : ""}${a.status === "FINALIZADO" ? " done" : ""}`}
                aria-current={a.id === current?.id ? "page" : undefined}>
                <b>{fmtDay(a.date)}</b>
                <span>{a.name}</span>
                <em>{a.status === "FINALIZADO" ? "Realizado" : a.date > new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) ? "Próximo" : "Em andamento"}</em>
              </a>
            ))}
          </div>
        </nav>
      )}

      <dl className="stats" aria-live="polite">
        <div style={{ "--i": 0 }}><dt>Lotes</dt><dd><CountUp value={visible.length} /></dd></div>
        <div style={{ "--i": 1 }}><dt>Cabeças</dt><dd><CountUp value={heads} /></dd></div>
        <div style={{ "--i": 2 }}><dt>Machos</dt><dd><CountUp value={males} /></dd></div>
        <div style={{ "--i": 3 }}><dt>Fêmeas</dt><dd><CountUp value={heads - males} /></dd></div>
      </dl>

      {pista.total > 0 && (live || pista.done > 0) && (
        <LiveBar live={live} last={pista.last} next={pista.next} done={pista.done} total={pista.total} sold={pista.sold}
          history={pista.shown} onOpen={(id) => setOpen(lots.find((l) => l.id === id) ?? null)} />
      )}

      <section className="filters" aria-label="Filtros do catálogo">
        <div className="filters-top">
          <div className="tabs" role="tablist" aria-label="Sexo" style={{ "--idx": sexIndex, "--n": SEX_TABS.length }}>
            <span className="tab-ind" aria-hidden="true" />
            {SEX_TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={sex === t.id} className={sex === t.id ? "on" : ""}
                onClick={() => changeSex(t.id)}>
                {t.label} <em>{countSex(t.id)}</em>
              </button>
            ))}
          </div>
          <div className="tools">
            <label className="search">
              <span className="sr">Buscar pelo número do lote</span>
              <input inputMode="numeric" placeholder="Nº do lote" value={search} maxLength={4}
                onChange={(e) => setSearch(e.target.value.replace(/\D/g, ""))} />
            </label>
            <Select id="cat-sort" ariaLabel={`Ordenar por: ${SORTS[sort].label}`} value={sort} onChange={setSort}
              options={Object.entries(SORTS).map(([id, s]) => ({ value: id, label: s.label }))} />
          </div>
        </div>

        <button type="button" className={`f-toggle${showFilters ? " on" : ""}`} aria-expanded={showFilters} aria-controls="cat-fgroups"
          onClick={() => setShowFilters((v) => !v)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18M6 12h12M10 19h4" /></svg>
          Filtros{activeCount > 0 && <em>{activeCount}</em>}
          <svg className="f-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </button>
        <div className={`fgroups${showFilters ? " open" : ""}`} id="cat-fgroups">
          {chipGroups.map((g) => (
            <div className="fgroup" key={g.key} role="group" aria-label={g.title}>
              <span className="ftitle">{g.title}</span>
              <div className="chips">
                {g.options.map((o) => {
                  const on = filters[g.key].includes(o);
                  const n = countFor(g.key, o);
                  return (
                    <button key={o} type="button" className={`chip${on ? " on" : ""}${!on && n === 0 ? " empty" : ""}`} aria-pressed={on}
                      onClick={() => toggle(g.key, o)} disabled={!on && n === 0}>
                      {label(o)} <em>{n}</em>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          {hasFilters && (
            <button type="button" className="clear clear-pill" onClick={clear}>
              <Icon name="x" size={14} /> Limpar filtros
            </button>
          )}
        </div>
      </section>

      {lots.length === 0 ? (
        <p className="cat-empty">Os lotes deste leilão ainda não foram publicados. Volte em breve.</p>
      ) : visible.length === 0 ? (
        <p className="cat-empty">Nenhum lote com esses filtros. <button type="button" className="clear" onClick={clear}>Limpar filtros</button></p>
      ) : (
        <ul className="grid-lots" key={`${sex}|${JSON.stringify(filters)}|${sort}|${search}`}>
          {visible.map((l, i) => (
            <LotCard key={l.id} lot={l} index={i} onOpen={setOpen} status={pista.byId.get(l.id)} next={pista.next?.id === l.id} />
          ))}
        </ul>
      )}

      {visible.length > 4 && (
        <button type="button" className="back-top" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
          <Icon name="arrowLeft" size={16} /> Voltar ao topo
        </button>
      )}

      <footer className="cat-foot">Mara Rosa Leilões · A vitrine do boi</footer>

      <Player lot={open} onClose={() => setOpen(null)} status={open && pista.byId.get(open.id)} next={!!open && pista.next?.id === open.id} />
    </div>
  );
}
