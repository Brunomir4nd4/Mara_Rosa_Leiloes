"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "../_ui/Icon";
import DatePicker from "../_ui/DatePicker";
import { useUnsavedChanges } from "./unsaved";
import { useConfirm } from "./confirm";

// Barra do leilão (Desembarque, Lotes, Pista e Retirada): mostra o leilão aberto e troca entre os
// leilões em andamento e os finalizados. O leilão nasce no Desembarque: só lá TI e Administrativo
// criam, editam e finalizam. Finalizado não volta atrás: fica só para consulta (catálogo, vídeos, relatórios).
const fmtDay = (d) => (d ? d.split("-").reverse().join("/") : "—");
const weekday = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "long" });
const TZ = "America/Sao_Paulo";
const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: TZ });

function AuctionForm({ initial, onCancel, onSubmit, dismissRef, willFinish = [] }) {
  const [start] = useState(() => initial ?? { name: "", date: today(), place: "", totalLots: 40 });
  const [f, setF] = useState(start);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const isNew = !initial?.id;
  // alterações não salvas (enquanto salva, não conta: ao criar, o painel já abre o leilão novo)
  const dirty = !busy && Object.keys(start).some((k) => String(f[k] ?? "") !== String(start[k] ?? ""));
  const confirmDiscard = useUnsavedChanges(dirty, isNew ? "o novo leilão" : "a edição do leilão");
  if (dismissRef) dismissRef.current = confirmDiscard;
  async function submit(e) {
    e.preventDefault();
    if (f.name.trim().length < 3) return setErr("Dê um nome ao leilão (ex.: Leilão de Novilhas).");
    if (!f.date) return setErr("Informe a data do leilão.");
    setBusy(true);
    setErr("");
    try {
      const saved = await onSubmit({ name: f.name.trim(), date: f.date, place: f.place.trim(), ...(isNew ? { totalLots: Number(f.totalLots) } : {}) });
      if (saved === false) setBusy(false); // desistiu na confirmação
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }
  return (
    <form className="ab-form" onSubmit={submit} noValidate>
      <h3>{isNew ? "Novo leilão" : "Editar leilão"}</h3>
      <div className="ab-form-grid">
        <label className="ab-f wide"><span>Nome do leilão</span>
          <input value={f.name} maxLength={80} autoFocus placeholder="Ex.: Leilão de Garrotes e Novilhas" onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <div className="ab-f"><span>Data</span>
          <DatePicker id="ab-date" value={f.date} onChange={(v) => setF({ ...f, date: v })} clearable={false} ariaLabel="Data do leilão" /></div>
        {isNew && (
          <label className="ab-f"><span>Quantidade de lotes</span>
            <input type="number" min={1} max={500} value={f.totalLots} onChange={(e) => setF({ ...f, totalLots: e.target.value })} /></label>
        )}
        <label className="ab-f wide"><span>Local (opcional)</span>
          <input value={f.place} maxLength={120} placeholder="Ex.: Recinto Mara Rosa" onChange={(e) => setF({ ...f, place: e.target.value })} /></label>
      </div>
      {isNew && <p className="ab-hint">Os lotes deste leilão começam do 1. Os leilões anteriores continuam guardados com os lotes deles.</p>}
      {isNew && willFinish.length > 0 && (
        <p className="ab-finish-note" role="note">
          <Icon name="lock" size={14} />
          <span>Ao criar, {willFinish.length === 1 ? <>o leilão <b>{willFinish[0].name}</b> ({fmtDay(willFinish[0].date)}) é finalizado</> : <>os leilões <b>{willFinish.map((a) => a.name).join(", ")}</b> são finalizados</>} e fica{willFinish.length === 1 ? "" : "m"} só para consulta.</span>
        </p>
      )}
      {err && <p className="ab-err" role="alert">{err}</p>}
      <div className="ab-form-btns">
        <button type="button" className="ab-btn" onClick={onCancel}>Cancelar</button>
        <button type="submit" className="ab-btn pri" disabled={busy}>{busy ? "Salvando…" : isNew ? "Criar leilão" : "Salvar"}</button>
      </div>
    </form>
  );
}

export default function AuctionBar({ auctions, current, onChoose, onSave, onRefresh, canManage, busy, push, tab }) {
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(null); // null | { } novo | auction (editar)
  const [view, setView] = useState("ANDAMENTO");
  const root = useRef(null);
  const dismiss = useRef(null); // pergunta antes de fechar o modal com o formulário alterado
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  useEffect(() => { if (current) setView(current.status); }, [current]);

  const ongoing = auctions.filter((a) => a.status === "ANDAMENTO").sort((a, b) => a.date.localeCompare(b.date));
  const finished = auctions.filter((a) => a.status === "FINALIZADO").sort((a, b) => b.date.localeCompare(a.date));
  const list = view === "ANDAMENTO" ? ongoing : finished;
  const done = current?.status === "FINALIZADO";

  const manage = canManage && tab === "cattle"; // o leilão é criado e encerrado no Desembarque

  // Criar o próximo leilão finaliza o(s) em andamento (é o único jeito de finalizar): confirma antes, com o que
  // fica travado e os refugos ainda sem destino (depois de finalizar, não dá mais para registrar).
  async function createAuction(d) {
    // lista recarregada na hora: os leilões em andamento e os refugos sem destino de agora (não os de quando a
    // página abriu — alguém pode ter separado um refugo ou registrado um destino nesse meio-tempo)
    const fresh = (await onRefresh?.()) ?? auctions;
    const open = fresh.filter((a) => a.status === "ANDAMENTO").sort((a, b) => a.date.localeCompare(b.date));
    if (open.length) {
      const one = open.length === 1;
      const refugos = open.reduce((t, a) => t + (a.refugosSemDestino ?? 0), 0);
      const names = open.map((a) => `"${a.name}" (${fmtDay(a.date)})`).join(", ");
      const ok = await confirm({
        title: `Criar "${d.name}" e finalizar ${one ? "o leilão atual" : "os leilões em andamento"}?`,
        message: `${one ? "O leilão" : "Os leilões"} ${names} ${one ? "será finalizado" : "serão finalizados"} e NÃO ${one ? "pode" : "podem"} ser reaberto${one ? "" : "s"} nem alterado${one ? "" : "s"}: desembarque, lotes, pista, retirada e vídeos ficam só para consulta (catálogo e relatórios).\n\nConfira se a Pista e a Retirada estão completas antes de continuar.`
          + (refugos ? `\n\nAtenção: ${refugos === 1 ? "1 refugo ainda está" : `${refugos} refugos ainda estão`} no recinto, sem destino. Registre na aba Refugos antes: depois não será possível.` : ""),
        confirmLabel: "Criar e finalizar",
        tone: "warn",
      });
      if (!ok) return false;
    }
    // o servidor só finaliza os leilões confirmados aqui; se os abertos mudarem nesse meio-tempo, recusa (409)
    const saved = await onSave(null, { ...d, finish: open.map((a) => a.id) });
    const fin = saved?.finished ?? [];
    push({
      title: "Leilão criado",
      message: (fin.length ? `${fin.map((a) => `"${a.name}"`).join(", ")} ${fin.length === 1 ? "foi" : "foram"} para os finalizados. ` : "")
        + (saved?.opened === false ? `"${d.name}" foi criado. Escolha-o na lista de leilões quando terminar o formulário.` : `"${d.name}" já está aberto. Os lotes começam do 1.`),
    });
    return true;
  }

  if (!current && !auctions.length) {
    return (
      <section className="ab ab-empty">
        <div><strong>Nenhum leilão cadastrado</strong><p>{canManage ? (tab === "cattle" ? "Crie o leilão para registrar o desembarque." : "Crie o leilão na aba Desembarque.") : "Peça ao escritório (TI ou Administrativo) para criar o leilão no Desembarque."}</p></div>
        {canManage && tab === "cattle" && !form && <button type="button" className="ab-btn pri" onClick={() => setForm({})}>Criar leilão</button>}
        {form && <AuctionForm onCancel={() => setForm(null)} onSubmit={async (d) => { const ok = await createAuction(d); if (ok) setForm(null); return ok; }} />}
      </section>
    );
  }

  return (
    <section className={`ab${done ? " is-done" : ""}`} ref={root} aria-label="Leilão">
      <div className="ab-main">
        <button type="button" className="ab-pick" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="listbox" disabled={busy}>
          <span className="ab-cal" aria-hidden="true">
            <b>{current?.date.slice(8, 10)}</b><small>{current ? new Date(`${current.date}T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "") : ""}</small>
          </span>
          <span className="ab-txt">
            <small>{busy ? "Abrindo leilão…" : "Leilão"}</small>
            <strong>{current?.name ?? "Escolha um leilão"}</strong>
            <span>{current ? `${fmtDay(current.date)} · ${weekday(current.date)}${current.place ? ` · ${current.place}` : ""}` : ""}</span>
          </span>
          <em className={`ab-status ${done ? "done" : "live"}`}>{done ? "Finalizado" : "Em andamento"}</em>
          <svg className="ab-chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" /></svg>
        </button>
        {current && (
          <dl className="ab-stats">
            <div><dt>Lotes</dt><dd>{current.linked}/{current.totalLots}</dd></div>
            <div><dt>Cabeças</dt><dd>{current.heads.toLocaleString("pt-BR")}</dd></div>
            <div><dt>Vendidos</dt><dd>{current.sold}</dd></div>
          </dl>
        )}
        {manage && (
          <div className="ab-actions">
            <button type="button" className="ab-btn" onClick={() => setForm({})} title="Criar um novo leilão"><span aria-hidden="true">+</span> Novo leilão</button>
            {current && !done && <button type="button" className="ab-btn icon" onClick={() => setForm(current)} title="Editar nome, data e local" aria-label="Editar leilão">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /></svg>
            </button>}
          </div>
        )}
      </div>

      {done && (
        <p className="ab-lock"><Icon name="lock" size={14} /> Leilão finalizado: só para consulta. Nada pode ser alterado — os lotes, vídeos e relatórios continuam disponíveis no catálogo e na aba Vendas.</p>
      )}
      {!done && canManage && tab !== "cattle" && (
        <p className="ab-hint-line">Para criar um novo leilão, use a aba <b>Desembarque</b>. Criar o próximo finaliza este.</p>
      )}

      {open && (
        <div className="ab-menu" role="listbox" aria-label="Escolher leilão">
          <div className="ab-seg" role="tablist">
            <button type="button" role="tab" aria-selected={view === "ANDAMENTO"} className={view === "ANDAMENTO" ? "on" : ""} onClick={() => setView("ANDAMENTO")}>Em andamento <em>{ongoing.length}</em></button>
            <button type="button" role="tab" aria-selected={view === "FINALIZADO"} className={view === "FINALIZADO" ? "on" : ""} onClick={() => setView("FINALIZADO")}>Finalizados <em>{finished.length}</em></button>
          </div>
          <div className="ab-list">
            {list.length === 0 && <p className="ab-none">{view === "ANDAMENTO" ? "Nenhum leilão em andamento." : "Nenhum leilão finalizado ainda."}</p>}
            {list.map((a) => (
              <button key={a.id} type="button" role="option" aria-selected={a.id === current?.id} className={`ab-opt${a.id === current?.id ? " on" : ""}`}
                onClick={() => { setOpen(false); onChoose(a.id); }}>
                <span className="ab-cal sm" aria-hidden="true"><b>{a.date.slice(8, 10)}</b><small>{new Date(`${a.date}T12:00:00`).toLocaleDateString("pt-BR", { month: "short" }).replace(".", "")}</small></span>
                <span className="ab-txt"><strong>{a.name}</strong><span>{fmtDay(a.date)} · {a.linked} {a.linked === 1 ? "lote" : "lotes"} · {a.sold} {a.sold === 1 ? "vendido" : "vendidos"}</span></span>
                {a.id === current?.id && <Icon name="spark" size={14} />}
              </button>
            ))}
          </div>
        </div>
      )}

      {form && current && typeof document !== "undefined" && createPortal(
        <div className="ab-modal" role="dialog" aria-label={form.id ? "Editar leilão" : "Novo leilão"}
          onClick={async (e) => { if (e.target === e.currentTarget && (await (dismiss.current?.() ?? true))) setForm(null); }}>
          <AuctionForm dismissRef={dismiss} initial={form.id ? { id: form.id, name: form.name, date: form.date, place: form.place ?? "" } : null}
            willFinish={form.id ? [] : ongoing}
            onCancel={() => setForm(null)}
            onSubmit={async (d) => {
              if (form.id) {
                await onSave(form.id, d);
                push({ title: "Leilão atualizado" });
                setForm(null);
                return true;
              }
              const ok = await createAuction(d);
              if (ok) setForm(null);
              return ok;
            }} />
        </div>,
        document.querySelector(".dash") ?? document.body,
      )}
    </section>
  );
}
