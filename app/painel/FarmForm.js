"use client";

import { useRef, useState } from "react";
import { formatCpf, isValidCpf } from "../../lib/cpf";
import { maskCnpj, isValidCnpj } from "../../lib/cnpj";
import { maskPhone, isValidPhone } from "../../lib/phone";
import Select from "../_ui/Select";
import { useUnsavedChanges } from "./unsaved";

const EMPTY = { cpf: "", farmName: "", tradeName: "", ownerName: "", phone: "", cnpj: "", criadorId: "" };

const FIELDS = [
  { key: "cpf", id: "farm-cpf", label: "CPF do titular" },
  { key: "ownerName", id: "farm-owner", label: "Nome do titular" },
  { key: "phone", id: "farm-phone", label: "Telefone" },
  { key: "farmName", id: "farm-name", label: "Nome da fazenda" },
  { key: "cnpj", id: "farm-cnpj", label: "CNPJ" },
  { key: "criadorId", id: "farm-criador", label: "Criador" },
];

// Toda fazenda tem um Criador. Fazendas antigas podem estar sem ou com um Criador que foi desativado:
// "sem" | "inativo" | "" (ok). `criadores` null = lista ainda não carregada (não acusa inativo).
export function criadorPendente(farm, criadores) {
  if (!farm?.criadorId) return "sem";
  if (Array.isArray(criadores) && !criadores.some((c) => c.id === farm.criadorId)) return "inativo";
  return "";
}

// `withCriador`: só no cadastro novo (a edição do cartão não mexe no Criador; ele é trocado no próprio cartão)
function validate(form, existing, withCriador = false) {
  const errors = {
    cpf: !form.cpf ? "Informe o CPF do titular." : !isValidCpf(form.cpf) ? "CPF inválido. Confira os 11 números." : "",
    ownerName: form.ownerName.trim().length >= 3 ? "" : "Informe o nome completo do titular.",
    phone: !form.phone ? "Informe o telefone de contato." : !isValidPhone(form.phone) ? "Telefone inválido. Use DDD + número, ex.: (62) 99999-9999." : "",
    farmName: !form.farmName.trim()
      ? "Informe o nome da fazenda."
      : existing.has(form.farmName.trim().toLowerCase()) ? "Já existe uma fazenda com esse nome." : "",
    cnpj: form.cnpj && !isValidCnpj(form.cnpj) ? "CNPJ inválido. Confira os 14 caracteres." : "",
    criadorId: withCriador && !form.criadorId ? "Selecione o criador da fazenda." : "",
  };
  return Object.fromEntries(Object.entries(errors).filter(([, v]) => v));
}

function FieldError({ id, message }) {
  return message ? <p className="ferr" id={id} role="alert">{message}</p> : null;
}

// Edição do cadastro dentro do cartão da fazenda
function FarmEditor({ farm, records, onSave, onCancel, dismissRef }) {
  const [start] = useState(() => ({ cpf: farm.cpf, ownerName: farm.ownerName, phone: farm.phone ?? "", farmName: farm.farmName, tradeName: farm.tradeName ?? "", cnpj: farm.cnpj ?? "" }));
  const [form, setForm] = useState(start);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const others = new Set(records.filter((r) => r.id !== farm.id).map((r) => r.farmName.trim().toLowerCase()));
  const errors = validate(form, others);
  const show = (k) => submitted && errors[k];
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setErr(""); };
  const renamed = form.farmName.trim() !== farm.farmName;
  const confirmDiscard = useUnsavedChanges(saving || Object.keys(start).some((k) => form[k] !== start[k]), `a edição da fazenda ${farm.farmName}`);
  dismissRef.current = confirmDiscard;
  async function submit(e) {
    e.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;
    setSaving(true);
    try { await onSave(farm, form); } catch (e2) { setErr(e2.message); setSaving(false); }
  }
  // `mask` formata o valor ao digitar; não vai para o <input>
  const field = (k, label, { mask, ...props } = {}) => (
    <div className={`fld${show(k) ? " has-err" : ""}`}>
      <label htmlFor={`fe-${k}-${farm.id}`}>{label}</label>
      <input id={`fe-${k}-${farm.id}`} value={form[k]} aria-invalid={show(k) ? "true" : "false"} {...props}
        onChange={(e) => set(k, mask ? mask(e.target.value) : e.target.value)} />
      <FieldError id={`fe-${k}-${farm.id}-err`} message={show(k)} />
    </div>
  );
  return (
    <form className="farm-edit" onSubmit={submit} noValidate>
      <div className="farm-edit-grid">
        {field("farmName", "Nome da fazenda", { maxLength: 120, autoComplete: "off" })}
        {field("tradeName", "Nome fantasia (opcional)", { maxLength: 120, autoComplete: "off" })}
        {field("ownerName", "Nome do titular", { maxLength: 120, autoComplete: "off" })}
        {field("cpf", "CPF do titular", { inputMode: "numeric", maxLength: 14, mask: formatCpf })}
        {field("phone", "Telefone / WhatsApp", { type: "tel", inputMode: "tel", maxLength: 15, mask: maskPhone })}
        {field("cnpj", "CNPJ (opcional)", { maxLength: 18, mask: maskCnpj })}
      </div>
      <p className="farm-edit-note">
        {renamed ? <>O novo nome passa a valer nos leilões <b>em andamento</b>. </> : null}
        Leilões já finalizados continuam com o cadastro de quando foram finalizados.
      </p>
      {err && <p className="ferr" role="alert">{err}</p>}
      <div className="farm-edit-btns">
        <button type="button" className="fe-cancel" onClick={onCancel} disabled={saving}>Cancelar</button>
        <button type="submit" className="fe-save" disabled={saving}>{saving ? "Salvando…" : "Salvar alterações"}</button>
      </div>
    </form>
  );
}

export default function FarmForm({ records, criadores, criadoresErro = false, onRetryCriadores, onAdd, onCriadorChange, onEdit }) {
  const lista = criadores ?? [];
  // sem Criador ativo não dá para cadastrar (o Curral não cria usuários: pede para TI/Administrativo)
  const semCriadores = Array.isArray(criadores) && criadores.length === 0;
  const bloqueado = criadoresErro || criadores == null || semCriadores;
  const [editing, setEditing] = useState(null); // id da fazenda em edição
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [saving, setSaving] = useState(false);
  useUnsavedChanges(saving || Object.keys(EMPTY).some((k) => form[k] !== EMPTY[k]), "o cadastro da nova fazenda");
  // abrir a edição de outra fazenda com uma edição começada: pergunta antes de descartar
  const editorDismiss = useRef(null);
  const edit = async (id) => { if (await (editorDismiss.current?.() ?? true)) setEditing(id); };

  const existing = new Set(records.map((r) => r.farmName.trim().toLowerCase()));
  const errors = validate(form, existing, true);
  const show = (key) => (submitted || touched[key]) && errors[key];
  const touch = (key) => setTouched((t) => ({ ...t, [key]: true }));
  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSubmitError("");
  };
  const fieldClass = (key, extra = "") => `fld${show(key) ? " has-err" : ""}${extra}`;
  const errorCount = Object.keys(errors).length;

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    const first = FIELDS.find((f) => errors[f.key]);
    if (first) {
      document.getElementById(first.id)?.focus();
      return;
    }
    setSaving(true);
    try {
      await onAdd(form);
      setForm(EMPTY);
      setTouched({});
      setSubmitted(false);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} noValidate>
        {submitted && errorCount > 0 && (
          <div className="vbox" role="alert">
            <span className="vbox-ico" aria-hidden="true">!</span>
            <div>
              <strong>Revise {errorCount === 1 ? "1 campo" : `${errorCount} campos`} antes de salvar</strong>
              <ul>
                {FIELDS.filter((f) => errors[f.key]).map((f) => (
                  <li key={f.key}>
                    <a href={`#${f.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(f.id)?.focus(); }}>
                      {f.label}
                    </a>: {errors[f.key]}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        <div className="grid">
          <div className={fieldClass("cpf")}>
            <label htmlFor="farm-cpf">CPF do titular</label>
            <input id="farm-cpf" inputMode="numeric" placeholder="000.000.000-00" maxLength={14}
              aria-invalid={show("cpf") ? "true" : "false"} aria-describedby="farm-cpf-err"
              value={form.cpf} onChange={(e) => set("cpf", formatCpf(e.target.value))} onBlur={() => touch("cpf")} />
            <FieldError id="farm-cpf-err" message={show("cpf")} />
          </div>
          <div className={fieldClass("ownerName")}>
            <label htmlFor="farm-owner">Nome do titular</label>
            <input id="farm-owner" autoComplete="off" placeholder="Nome completo" maxLength={120}
              aria-invalid={show("ownerName") ? "true" : "false"} aria-describedby="farm-owner-err"
              value={form.ownerName} onChange={(e) => set("ownerName", e.target.value)} onBlur={() => touch("ownerName")} />
            <FieldError id="farm-owner-err" message={show("ownerName")} />
          </div>
          <div className={fieldClass("phone")}>
            <label htmlFor="farm-phone">Telefone / WhatsApp</label>
            <input id="farm-phone" type="tel" inputMode="tel" autoComplete="off" placeholder="(00) 00000-0000" maxLength={15}
              aria-invalid={show("phone") ? "true" : "false"} aria-describedby="farm-phone-err"
              value={form.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} onBlur={() => touch("phone")} />
            <FieldError id="farm-phone-err" message={show("phone")} />
          </div>
          <div className={fieldClass("farmName")}>
            <label htmlFor="farm-name">Nome da fazenda</label>
            <input id="farm-name" autoComplete="off" placeholder="Ex.: Fazenda Boa Vista" maxLength={120}
              aria-invalid={show("farmName") ? "true" : "false"} aria-describedby="farm-name-err"
              value={form.farmName} onChange={(e) => set("farmName", e.target.value)} onBlur={() => touch("farmName")} />
            <FieldError id="farm-name-err" message={show("farmName")} />
          </div>
          <div className="fld">
            <label htmlFor="farm-trade">Nome fantasia <span className="opt">(opcional)</span></label>
            <input id="farm-trade" autoComplete="off" maxLength={120} value={form.tradeName} onChange={(e) => set("tradeName", e.target.value)} />
          </div>
          <div className={fieldClass("cnpj")}>
            <label htmlFor="farm-cnpj">CNPJ <span className="opt">(opcional)</span></label>
            <input id="farm-cnpj" autoCapitalize="characters" placeholder="00.000.000/0000-00" maxLength={18}
              aria-invalid={show("cnpj") ? "true" : "false"} aria-describedby="farm-cnpj-err"
              value={form.cnpj} onChange={(e) => set("cnpj", maskCnpj(e.target.value))} onBlur={() => touch("cnpj")} />
            <FieldError id="farm-cnpj-err" message={show("cnpj")} />
          </div>
          <div className={fieldClass("criadorId", " wide")}>
            <label htmlFor="farm-criador">Criador (usuário do vendedor) <span className="opt">— os refugos desta fazenda saem vinculados a ele; trocar depois corrige os dos leilões em andamento</span></label>
            <Select id="farm-criador" value={form.criadorId} onChange={(v) => set("criadorId", v)} onBlur={() => touch("criadorId")}
              invalid={Boolean(show("criadorId"))} describedBy={show("criadorId") ? "farm-criador-err" : "farm-criador-hint"}
              placeholder={criadoresErro ? "Não foi possível carregar os criadores" : criadores == null ? "Carregando criadores…" : semCriadores ? "Nenhum criador cadastrado" : "Selecione o criador…"}
              options={lista.map((c) => ({ value: c.id, label: c.name }))} />
            <FieldError id="farm-criador-err" message={show("criadorId")} />
            {criadoresErro ? (
              <p className="hint" id="farm-criador-hint">
                Não foi possível carregar a lista de criadores. <button type="button" className="linkish" onClick={onRetryCriadores}>Tentar de novo</button>
              </p>
            ) : semCriadores ? (
              <p className="hint" id="farm-criador-hint">Toda fazenda precisa de um Criador e ainda não há nenhum. Peça à TI ou ao Administrativo para criar em Admin → Usuários, com a função Criador.</p>
            ) : null}
          </div>
        </div>
        {submitError && (
          <div className="vbox" role="alert">
            <span className="vbox-ico" aria-hidden="true">!</span>
            <div><strong>Não foi possível salvar</strong><p>{submitError}</p></div>
          </div>
        )}
        <button type="submit" disabled={saving || bloqueado}>{saving ? "Salvando…" : "Salvar fazenda"}</button>
      </form>

      <h2>Fazendas registradas</h2>
      {records.length === 0 ? (
        <div className="empty-card">
          <strong>Nenhuma fazenda registrada ainda</strong>
          <p>Cadastre a primeira fazenda para começar a registrar o desembarque.</p>
        </div>
      ) : (
        // cartões com todos os dados (sem tabela para arrastar para o lado)
        <div className="farm-cards">
          {records.map((r) => { const pend = criadorPendente(r, criadores); return (
            <article key={r.id} className={`farm-card${editing === r.id ? " editing" : ""}${pend ? " cr-pend" : ""}`}>
              <header>
                <span className="farm-card-t">
                  <strong>{r.farmName}</strong>
                  {r.tradeName && <span>{r.tradeName}</span>}
                </span>
                {onEdit && editing !== r.id && (
                  <button type="button" className="farm-card-edit" onClick={() => edit(r.id)} aria-label={`Editar ${r.farmName}`}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4" /></svg> Editar
                  </button>
                )}
              </header>
              {editing === r.id ? (
                <FarmEditor dismissRef={editorDismiss} farm={r} records={records} onCancel={() => setEditing(null)}
                  onSave={async (farm, form) => { await onEdit(farm, form); setEditing(null); }} />
              ) : (<>
              <dl>
                <div><dt>Titular</dt><dd>{r.ownerName}</dd></div>
                <div><dt>Telefone</dt><dd>{r.phone || "—"}</dd></div>
                <div><dt>CPF</dt><dd>{r.cpf}</dd></div>
                <div><dt>CNPJ</dt><dd>{r.cnpj || "—"}</dd></div>
              </dl>
              <div className={`farm-card-cr${pend ? " pend" : ""}`}>
                <span id={`farm-cr-l-${r.id}`}>Criador vinculado</span>
                <Select id={`farm-cr-${r.id}`} value={r.criadorId ?? ""} onChange={(v) => v && v !== r.criadorId && onCriadorChange?.(r, v)} ariaLabel={`Criador da ${r.farmName}`}
                  invalid={Boolean(pend)} describedBy={pend ? `farm-cr-p-${r.id}` : undefined} placeholder="Defina o criador…"
                  options={[...lista.map((c) => ({ value: c.id, label: c.name })),
                    ...(pend === "inativo" ? [{ value: r.criadorId, label: `${r.criadorName ?? "Criador"} (inativo)`, disabled: true }] : [])]} />
                {pend && (
                  <p className="farm-cr-pend" id={`farm-cr-p-${r.id}`} role="note">
                    {pend === "sem" ? "Fazenda sem criador: os refugos dela ficam sem dono. Defina o criador." : "O criador desta fazenda foi desativado. Escolha outro."}
                  </p>
                )}
              </div>
              </>)}
            </article>
          ); })}
        </div>
      )}
    </>
  );
}
