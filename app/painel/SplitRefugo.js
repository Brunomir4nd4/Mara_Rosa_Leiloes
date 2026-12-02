"use client";

import { useEffect, useRef, useState } from "react";
import { AGE_LIMITS, LIMITS, REFUGO_REASONS, SEX_TYPES, categoryLabel, categoryOf, label } from "../../lib/catalog";
import NumberStepper from "../_ui/NumberStepper";
import Select from "../_ui/Select";
import Icon from "../_ui/Icon";
import { MediaPicker, uploadMedia } from "./MediaGallery";

const pad = (n) => String(n).padStart(2, "0");

// Pode separar refugo deste registro? Gado normal, leilão aberto e lote ainda sem resultado na pista.
export function canSplitRefugo(entry, lot, locked) {
  if (locked || !entry || entry.kind === "REFUGO") return false;
  return !lot?.pista?.status || lot.pista.status === "AGUARDANDO";
}

// Botão "Separar refugo" + formulário (quantas cabeças, motivo, observação e fotos/vídeos).
// onDone recebe { refugo, entry, lot, removedLot, all } da API, mais { mediaSent, mediaFailed } dos anexos.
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
  const [files, setFiles] = useState([]); // fotos e vídeos: enviados para o refugo logo depois de separar
  // quem vai para o refugo: por padrão igual ao registro; numa vaca parida pode ser só a cria (bezerro/bezerra)
  const parida = entry.sexType === "FEMEA / PARIDA";
  // crias que ainda podem sair: uma por vaca, descontando as que já foram separadas antes
  const calvesDone = Number(entry.calvesSeparated) || 0;
  const calvesLeft = Math.max(0, total - calvesDone);
  const [calfOnly, setCalfOnly] = useState(false);
  const [sexType, setSexType] = useState(entry.sexType);
  const [age, setAge] = useState(String(entry.ageMonths ?? ""));
  function chooseCalf(v) {
    setCalfOnly(v);
    // a cria: bezerro ou bezerra, idade a informar; voltar para a vaca: dados do registro
    setSexType(v ? "" : entry.sexType);
    setAge(v ? "" : String(entry.ageMonths ?? ""));
    setServerError("");
  }
  const [uploading, setUploading] = useState(null); // { done, total, progress }
  useEffect(() => { ref.current?.showModal(); }, []);

  const n = Number(quantity);
  const ageN = Number(age);
  const sexOptions = calfOnly ? ["MACHO", "FEMEA / SOLTEIRA"] : SEX_TYPES;
  const max = calfOnly ? calvesLeft : total;
  const errors = {
    quantity: !quantity || !Number.isInteger(n) || n < 1 || n > max
      ? (calfOnly
        ? (calvesDone ? `Já ${calvesDone === 1 ? "saiu 1 cria" : `saíram ${calvesDone} crias`} deste registro: dá para separar de 1 a ${calvesLeft}.` : `Informe de 1 a ${total} crias (uma por vaca).`)
        : total === 1 ? "Este registro tem 1 cabeça." : `Informe de 1 a ${total} cabeças.`) : "",
    sexType: sexOptions.includes(sexType) ? "" : calfOnly ? "Escolha se a cria é bezerro (macho) ou bezerra (fêmea)." : "Escolha o sexo / tipo.",
    age: !age || !Number.isInteger(ageN) || ageN < 1 || ageN > LIMITS.ageMonths ? "Informe a idade em meses."
      : calfOnly && ageN > AGE_LIMITS.calf ? `Cria vai até ${AGE_LIMITS.calf} meses (bezerro/bezerra).` : "",
    reason: reason ? "" : "Escolha o motivo do refugo.",
    notes: reason === "OUTRO" && notes.trim().length < 3 ? "Descreva o problema." : notes.length > 500 ? "No máximo 500 caracteres." : "",
  };
  const valid = !Object.values(errors).some(Boolean);
  const show = (k) => submitted && errors[k];
  const whole = valid && !calfOnly && n === total;
  // categoria de quem vai para o refugo (Bezerra, Novilha, Boi, Vaca parida…)
  const cat = sexOptions.includes(sexType) && ageN >= 1 ? categoryLabel(categoryOf(sexType, ageN), Math.max(1, n || 1)) : "";
  const changed = !calfOnly && (sexType !== entry.sexType || ageN !== Number(entry.ageMonths));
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
        body: JSON.stringify({ quantity: n, reason, notes: notes.trim(), sexType, ageMonths: ageN, calfOnly }),
      });
      // anexos: um por vez, no registro do refugo; se algum falhar, os outros seguem e o aviso diz qual reenviar
      let refugo = r.refugo;
      const failed = [];
      for (const [i, f] of files.entries()) {
        setUploading({ done: i, total: files.length, progress: 0 });
        try {
          refugo = await uploadMedia(refugo.id, f, (p) => setUploading({ done: i, total: files.length, progress: p }));
        } catch (err) {
          failed.push(`${f.name} (${err.message})`);
        }
      }
      onDone({ ...r, refugo, mediaSent: files.length - failed.length, mediaFailed: failed });
      ref.current?.close();
    } catch (e) {
      setServerError(e.message);
      setSaving(false);
      setUploading(null);
    }
  }

  const close = () => { if (!saving) ref.current?.close(); };

  return (
    <dialog ref={ref} className="cap rfs" onClose={onClose} onCancel={(e) => saving && e.preventDefault()} aria-labelledby="rfs-title">
      <form onSubmit={submit} noValidate className="cap-form">
        <header className="cap-head">
          <div>
            <h3 id="rfs-title">Separar refugo</h3>
            <p>{entry.farm} · {categoryLabel(categoryOf(entry.sexType, entry.ageMonths), total)} · {label(entry.breed)} · {entry.ageMonths} meses{lot ? <> · lote <b>{pad(lot.lot)}</b></> : " · sem lote"}</p>
          </div>
          <button type="button" className="cap-x" onClick={close} disabled={saving} aria-label="Fechar"><Icon name="x" /></button>
        </header>

        {parida && (
          <fieldset className="rfs-who">
            <legend>Quem vai para o refugo?</legend>
            <label className={!calfOnly ? "on" : ""}>
              <input type="radio" name="rfs-who" checked={!calfOnly} onChange={() => chooseCalf(false)} />
              <strong>A vaca parida</strong><span>com a cria; saem do registro e do lote</span>
            </label>
            <label className={`${calfOnly ? "on" : ""}${calvesLeft ? "" : " off"}`}>
              <input type="radio" name="rfs-who" checked={calfOnly} disabled={!calvesLeft} onChange={() => chooseCalf(true)} />
              <strong>Só a cria</strong>
              <span>{calvesLeft
                ? `bezerro ou bezerra ao pé; a vaca continua no lote${calvesDone ? ` (${calvesDone} já ${calvesDone === 1 ? "separada" : "separadas"})` : ""}`
                : `as ${total} crias deste registro já foram separadas`}</span>
            </label>
          </fieldset>
        )}

        <div className="rfs-animal">
          <div className={`fld${show("sexType") ? " has-err" : ""}`}>
            <label htmlFor="rfs-sex">{calfOnly ? "A cria é" : "Sexo / tipo"}</label>
            <Select id="rfs-sex" value={sexType} onChange={(v) => { setSexType(v); setServerError(""); }} invalid={Boolean(show("sexType"))} describedBy="rfs-sex-err"
              placeholder={calfOnly ? "Bezerro ou bezerra?" : "Selecione…"}
              options={sexOptions.map((s) => ({ value: s, label: calfOnly ? (s === "MACHO" ? "Bezerro (macho)" : "Bezerra (fêmea)") : label(s) }))} />
            {show("sexType") && <p className="ferr" id="rfs-sex-err" role="alert">{errors.sexType}</p>}
          </div>
          <div className={`fld${show("age") ? " has-err" : ""}`}>
            <label htmlFor="rfs-age">Idade</label>
            <NumberStepper id="rfs-age" value={age} min={1} max={calfOnly ? AGE_LIMITS.calf : LIMITS.ageMonths} unit="meses"
              invalid={Boolean(show("age"))} describedBy="rfs-age-err" onChange={(v) => { setAge(v); setServerError(""); }} />
            {show("age") && <p className="ferr" id="rfs-age-err" role="alert">{errors.age}</p>}
          </div>
          {cat && <p className="rfs-cat"><span>Vai para o refugo como</span><b>{cat}</b>{changed && <em>diferente do registro</em>}</p>}
        </div>

        <div className={`fld${show("quantity") ? " has-err" : ""}`}>
          <label htmlFor="rfs-q">{calfOnly ? "Quantas crias vão para o refugo?" : "Quantas cabeças vão para o refugo?"}</label>
          <div className="cap-row">
            <NumberStepper id="rfs-q" value={quantity} min={1} max={Math.max(1, max)} unit={calfOnly ? (max === 1 ? "cria" : "crias") : total === 1 ? "cabeça" : "cabeças"}
              invalid={Boolean(show("quantity"))} describedBy="rfs-q-err" onChange={(v) => { setQuantity(v); setServerError(""); }} />
            {max > 1 && (
              <div className="cap-chips">
                <button type="button" className={n === 1 ? "on" : ""} onClick={() => setQuantity("1")}>1</button>
                <button type="button" className={n === max ? "on" : ""} onClick={() => setQuantity(String(max))}>Todas ({max})</button>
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

        <div className="fld rfs-media">
          <span className="lbl">Fotos e vídeos do refugo <span className="opt">(opcional)</span></span>
          <MediaPicker files={files} onChange={setFiles} />
        </div>

        {valid && (
          <div className="rfs-preview">
            <strong>{cat || `${n} ${n === 1 ? "cabeça" : "cabeças"}`} para o refugo · {label(reason)}</strong>
            <span>
              {calfOnly
                ? `A vaca continua no registro${lot ? ` e no lote ${pad(lot.lot)}` : ""} (${total} ${total === 1 ? "cabeça" : "cabeças"}); a cria vira um refugo à parte.`
                : whole
                ? lot ? (lotGoesAway ? `O lote ${pad(lot.lot)} fica vazio e é desvinculado (o número fica livre).` : `O registro sai do lote ${pad(lot.lot)}.`) : "O registro inteiro passa a ser refugo."
                : `Ficam ${total - n} ${total - n === 1 ? "cabeça" : "cabeças"} no registro${lot ? ` e no lote ${pad(lot.lot)}` : ""}.`}
              {" "}O refugo fica com o Criador da fazenda e não vai para o catálogo nem para a pista.
              {files.length
                ? ` ${files.length === 1 ? "1 foto/vídeo vai" : `${files.length} fotos/vídeos vão`} junto com o refugo.`
                : " Fotos e vídeos também podem ser anexados depois, no Desembarque."}
            </span>
          </div>
        )}

        {uploading && (
          <div className="up-status" role="status">
            Refugo separado. Enviando anexo {uploading.done + 1} de {uploading.total}… {uploading.progress}%
            <span className="up-bar"><span style={{ width: `${uploading.progress}%` }} /></span>
          </div>
        )}
        {serverError && <p className="ferr" role="alert">{serverError}</p>}
        <div className="cap-actions">
          <button type="button" className="ghost" onClick={close} disabled={saving}>Cancelar</button>
          <button type="submit" className="danger" disabled={saving}>{saving ? (uploading ? "Enviando anexos…" : "Separando…") : "Separar refugo"}</button>
        </div>
      </form>
    </dialog>
  );
}
