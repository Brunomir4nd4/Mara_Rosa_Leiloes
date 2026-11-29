"use client";

// GTA (Guia de Trânsito Animal): campo do número, escolha do anexo (opcional) e o selo "GTA 1234567"
// com link para o anexo e botões de anexar/trocar/remover. Usado no Desembarque, nos Lotes e na Retirada.
import { useRef, useState } from "react";
import { GTA_FILE_TYPES, GTA_MAX, GTA_MAX_BYTES, normalizeGta } from "../../lib/transport";
import Icon from "../_ui/Icon";
import { useConfirm } from "./confirm";

export const ACCEPT_GTA = Object.keys(GTA_FILE_TYPES).join(",");
export const gtaUrl = (gta) => `/api/admin/media/${encodeURIComponent(gta.file)}`;

// Confere tipo e tamanho antes de enviar. Devolve mensagem de erro ou "".
export function checkGtaFile(file) {
  if (!GTA_FILE_TYPES[file.type]) return `${file.name}: formato não aceito (use PDF, JPG, PNG ou WEBP).`;
  if (file.size > GTA_MAX_BYTES) return `${file.name}: arquivo acima de 10 MB.`;
  return "";
}

// kind: "entries" (desembarque) ou "pickups" (retirada). Devolve o registro atualizado.
export async function uploadGta(kind, id, file) {
  let res;
  try {
    res = await fetch(`/api/admin/${kind}/${id}/gta`, {
      method: "POST",
      headers: { "Content-Type": file.type, "X-File-Name": encodeURIComponent(file.name) },
      body: file,
    });
  } catch {
    throw new Error("Sem conexão. Verifique a internet e tente de novo.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Falha no envio do anexo da GTA.");
  return data;
}

async function removeGta(kind, id) {
  const res = await fetch(`/api/admin/${kind}/${id}/gta`, { method: "DELETE" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Não foi possível remover o anexo.");
  return data;
}

const isPdf = (gta) => gta?.type === "application/pdf" || gta?.file?.endsWith(".pdf");

/* Campo "Nº da GTA" (obrigatório) para o bloco Caminhão dos formulários */
export function GtaNumberField({ id, value, onChange, onBlur, error }) {
  return (
    <div className={`fld gta-fld${error ? " has-err" : ""}`}>
      <label htmlFor={id}>Nº da GTA</label>
      <input id={id} className="gta-input" autoComplete="off" placeholder="Ex.: 1234567" maxLength={GTA_MAX + 6}
        aria-invalid={error ? "true" : "false"} aria-describedby={`${id}-err ${id}-hint`}
        value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} onBlur={(e) => { onChange(normalizeGta(e.target.value)); onBlur?.(); }} />
      {error ? <p className="ferr" id={`${id}-err`} role="alert">{error}</p> : <p className="hint" id={`${id}-hint`}>Guia de Trânsito Animal</p>}
    </div>
  );
}

/* Escolha do anexo antes de salvar (opcional) */
export function GtaFilePicker({ id, file, onChange }) {
  const input = useRef(null);
  const [error, setError] = useState("");
  return (
    <div className="fld gta-pick-fld">
      <span className="lbl" id={`${id}-lbl`}>Anexar GTA <span className="opt">(opcional)</span></span>
      {file ? (
        <div className="gta-chosen">
          <Icon name={file.type === "application/pdf" ? "file" : "camera"} size={16} />
          <span className="gta-chosen-name" title={file.name}>{file.name}</span>
          <button type="button" className="gta-x" onClick={() => { onChange(null); setError(""); }} aria-label={`Remover ${file.name}`}><Icon name="x" size={14} /></button>
        </div>
      ) : (
        <button type="button" className="gta-pick" aria-describedby={`${id}-lbl`} onClick={() => input.current?.click()}>
          <Icon name="clip" size={16} /> PDF ou foto <small>até 10 MB</small>
        </button>
      )}
      <input ref={input} id={id} type="file" accept={ACCEPT_GTA} hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const problem = checkGtaFile(f);
          setError(problem);
          if (!problem) onChange(f);
        }} />
      {error && <p className="ferr" role="alert">{error}</p>}
    </div>
  );
}

/* Selo da GTA num registro já salvo: número + link do anexo + anexar/trocar/remover (quando editável) */
export function GtaBadge({ record, kind, editable = false, onChange, compact = false }) {
  const confirm = useConfirm();
  const gta = record.gta ?? null;
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(file) {
    const problem = checkGtaFile(file);
    if (problem) { setError(problem); return; }
    setBusy(true); setError("");
    try { onChange?.(await uploadGta(kind, record.id, file)); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!(await confirm({ title: "Remover o anexo da GTA?", message: "O número da GTA continua registrado.", confirmLabel: "Remover anexo" }))) return;
    setBusy(true); setError("");
    try { onChange?.(await removeGta(kind, record.id)); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  if (!gta?.number && !gta?.file && !editable) return compact ? null : <span className="gta-none">—</span>;
  return (
    <span className={`gta-badge${compact ? " compact" : ""}`}>
      <span className="gta-num">{gta?.number ? <>GTA <b>{gta.number}</b></> : <span className="gta-none" title="Registro sem número de GTA">—</span>}</span>
      {gta?.file && (
        <a className="gta-open" href={gtaUrl(gta)} target="_blank" rel="noopener noreferrer"
          title={`Abrir anexo da GTA${gta.name ? ` (${gta.name})` : ""}`} aria-label="Abrir anexo da GTA em nova aba">
          <Icon name={isPdf(gta) ? "file" : "camera"} size={15} /><span>{isPdf(gta) ? "PDF" : "Foto"}</span>
        </a>
      )}
      {editable && (
        <>
          <button type="button" className="gta-act" disabled={busy} onClick={() => input.current?.click()}
            aria-label={gta?.file ? "Trocar o anexo da GTA" : "Anexar arquivo da GTA"}>
            {busy ? "Enviando…" : gta?.file ? "Trocar" : <><Icon name="clip" size={14} />Anexar</>}
          </button>
          {gta?.file && !busy && (
            <button type="button" className="gta-act gta-del" onClick={remove} aria-label="Remover o anexo da GTA"><Icon name="x" size={13} /></button>
          )}
          <input ref={input} type="file" accept={ACCEPT_GTA} hidden
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) send(f); }} />
        </>
      )}
      {error && <span className="gta-err" role="alert">{error}</span>}
    </span>
  );
}
