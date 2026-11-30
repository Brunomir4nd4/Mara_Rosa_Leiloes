"use client";

import { useEffect, useRef, useState } from "react";
import { REFUGO_REASONS, label } from "../../lib/catalog";
import NumberStepper from "../_ui/NumberStepper";
import Select from "../_ui/Select";
import Icon from "../_ui/Icon";

const pad = (n) => String(n).padStart(2, "0");

// Pode separar refugo deste registro? Gado normal, leilão aberto e lote ainda sem resultado na pista.
export function canSplitRefugo(entry, lot, locked) {
  if (locked || !entry || entry.kind === "REFUGO") return false;
  return !lot?.pista?.status || lot.pista.status === "AGUARDANDO";
}

// Botão "Separar refugo" + formulário (quantas cabeças, motivo e observação).
// onDone recebe { refugo, entry, lot, removedLot, all } da API.
export default function SplitRefugo({ entry, lot, api, onDone, compact = false }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`rfs-open${compact ? " sm" : ""}`} onClick={() => setOpen(true)}>
        <Icon name="alert" size={14} />Separar refugo
      </button>
      {open && <SplitDialog entry={entry} lot={lot} api={api} onClose={() => setOpen(false)} onDone={onDone} />}
    </>
  );
}

function SplitDialog({ entry, lot, api, onClose, onDone }) {
  const ref = useRef(null);
  const total = Number(entry.quantity) || 1;
  const [quantity, setQuantity] = useState(total === 1 ? "1" : "");
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);

  const n = Number(quantity);
  const errors = {
    quantity: !quantity || !Number.isInteger(n) || n < 1 || n > total ? (total === 1 ? "Este registro tem 1 cabeça." : `Informe de 1 a ${total} cabeças.`) : "",
    reason: reason ? "" : "Escolha o motivo do refugo.",
    notes: reason === "OUTRO" && notes.trim().length < 3 ? "Descreva o problema." : notes.length > 500 ? "No máximo 500 caracteres." : "",
  };
  const valid = !Object.values(errors).some(Boolean);
  const show = (k) => submitted && errors[k];
  const whole = valid && n === total;
  const lotGoesAway = whole && lot && (lot.entryIds?.length ?? 0) <= 1;

  async function submit(ev) {
    ev.preventDefault();
    setSubmitted(true);
    if (!valid || saving) return;
    setSaving(true);
    setServerError("");
    try {
      const r = await api(`/api/admin/entries/${entry.id}/refugo`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity: n, reason, notes: notes.trim() }),
      });
      onDone(r);
      ref.current?.close();
    } catch (e) {
      setServerError(e.message);
      setSaving(false);
    }
  }

  return (
    <dialog ref={ref} className="cap rfs" onClose={onClose} aria-labelledby="rfs-title">
      <form onSubmit={submit} noValidate className="cap-form">
        <header className="cap-head">
          <div>
            <h3 id="rfs-title">Separar refugo</h3>
            <p>{entry.farm} · {total} {total === 1 ? "cabeça" : "cabeças"}{lot ? <> no lote <b>{pad(lot.lot)}</b></> : " sem lote"}</p>
          </div>
          <button type="button" className="cap-x" onClick={() => ref.current?.close()} aria-label="Fechar"><Icon name="x" /></button>
        </header>

        <div className={`fld${show("quantity") ? " has-err" : ""}`}>
          <label htmlFor="rfs-q">Quantas cabeças vão para o refugo?</label>
          <div className="cap-row">
            <NumberStepper id="rfs-q" value={quantity} min={1} max={total} unit={total === 1 ? "cabeça" : "cabeças"}
              invalid={Boolean(show("quantity"))} describedBy="rfs-q-err" onChange={(v) => { setQuantity(v); setServerError(""); }} />
            {total > 1 && (
              <div className="cap-chips">
                <button type="button" className={n === 1 ? "on" : ""} onClick={() => setQuantity("1")}>1</button>
                <button type="button" className={n === total ? "on" : ""} onClick={() => setQuantity(String(total))}>Todas ({total})</button>
              </div>
            )}
          </div>
          {show("quantity") && <p className="ferr" id="rfs-q-err" role="alert">{errors.quantity}</p>}
        </div>

        <div className={`fld${show("reason") ? " has-err" : ""}`}>
          <label htmlFor="rfs-reason">Motivo do refugo</label>
          <Select id="rfs-reason" value={reason} onChange={(v) => { setReason(v); setServerError(""); }} invalid={Boolean(show("reason"))} describedBy="rfs-reason-err"
            options={REFUGO_REASONS.map((r) => ({ value: r, label: label(r) }))} />
          {show("reason") && <p className="ferr" id="rfs-reason-err" role="alert">{errors.reason}</p>}
        </div>

        <div className={`fld${show("notes") ? " has-err" : ""}`}>
          <label htmlFor="rfs-notes">Observações <span className="opt">{reason === "OUTRO" ? "(obrigatório: descreva o problema)" : "(opcional)"}</span></label>
          <textarea id="rfs-notes" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex.: mancando da pata traseira esquerda" aria-describedby="rfs-notes-err" />
          {show("notes") && <p className="ferr" id="rfs-notes-err" role="alert">{errors.notes}</p>}
        </div>

        {valid && (
          <div className="rfs-preview">
            <strong>{n} {n === 1 ? "cabeça vai" : "cabeças vão"} para o refugo · {label(reason)}</strong>
            <span>
              {whole
                ? lot ? (lotGoesAway ? `O lote ${pad(lot.lot)} fica vazio e é desvinculado (o número fica livre).` : `O registro sai do lote ${pad(lot.lot)}.`) : "O registro inteiro passa a ser refugo."
                : `Ficam ${total - n} ${total - n === 1 ? "cabeça" : "cabeças"} no registro${lot ? ` e no lote ${pad(lot.lot)}` : ""}.`}
              {" "}O refugo fica com o Criador da fazenda e não vai para o catálogo nem para a pista. Fotos e vídeos podem ser anexados depois, no Desembarque.
            </span>
          </div>
        )}

        {serverError && <p className="ferr" role="alert">{serverError}</p>}
        <div className="cap-actions">
          <button type="button" className="ghost" onClick={() => ref.current?.close()}>Cancelar</button>
          <button type="submit" className="danger" disabled={saving}>{saving ? "Separando…" : "Separar refugo"}</button>
        </div>
      </form>
    </dialog>
  );
}
