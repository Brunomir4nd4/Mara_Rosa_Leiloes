"use client";

import { useEffect, useRef, useState } from "react";
import { DESTINOS, DESTINO_INFO, SALE_ROLES, destinoOf, validateDestino } from "../../lib/refugo-destino";
import { formatDateTime, toLocalInput } from "../../lib/datetime";
import { STAFF } from "../../lib/roles";
import { maskPlate } from "../../lib/transport";

import { brl } from "../../lib/pista";
import DateTimePicker from "../_ui/DateTimePicker";
import Icon from "../_ui/Icon";
import { GtaNumberField } from "./GtaAttach";
import { useConfirm } from "./confirm";
import { TruckSuggestions, useKnownTrucks, withPlate } from "./trucks";

const pct = (d) => (d ? formatDateTime(d) : "—");

// Valor em reais digitado como no caixa (só números; os centavos entram da direita)
function MoneyInput({ id, value, onChange, invalid, describedBy }) {
  const shown = value == null ? "" : (value / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div className={`money${invalid ? " invalid" : ""}`}>
      <span aria-hidden="true">R$</span>
      <input id={id} inputMode="numeric" autoComplete="off" placeholder="0,00" value={shown}
        aria-invalid={invalid ? "true" : "false"} aria-describedby={describedBy}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12);
          onChange(digits ? Number(digits) : null);
        }} />
    </div>
  );
}

// Resumo do destino no cartão do refugo (+ botão para registrar/alterar, para a equipe)
export default function RefugoDestino({ entry, me, api, onChange }) {
  const [open, setOpen] = useState(false);
  const status = destinoOf(entry);
  const d = entry.destino;
  const isCriador = !STAFF.includes(me.role); // fora da equipe: só os próprios refugos
  const canSale = SALE_ROLES.includes(me.role);
  // registro travado (leilão finalizado) não muda; venda só TI e Administrativo alteram
  const editable = !isCriador && !entry.locked && api && onChange && (status !== "VENDIDO" || canSale);

  return (
    <div className={`rd rd-${status.toLowerCase()}`}>
      <div className="rd-main">
        <span className="rd-k">Destino</span>
        <strong>{DESTINO_INFO[status].label}</strong>
        {status === "RECINTO" ? (
          <span className="rd-sub">{entry.locked ? "Leilão finalizado sem destino registrado." : isCriador ? "A equipe do recinto ainda vai registrar o destino." : "Registre o que aconteceu com o animal."}</span>
        ) : (
          <span className="rd-sub">
            {pct(d.at)}
            {status === "DEVOLVIDO" && !isCriador && d.plate && <> · <span className="plate-tag sm">{d.plate}</span> {d.driver} · GTA {d.gta?.number}</>}
            {status === "VENDIDO" && d.value != null && <> · <b>{brl(d.value)}</b>{d.buyer ? ` · ${d.buyer}` : ""}</>}
          </span>
        )}
        {d?.notes && !isCriador && <span className="rd-notes">“{d.notes}”</span>}
      </div>
      {editable && (
        <button type="button" className="rd-btn" onClick={() => setOpen(true)}>
          {status === "RECINTO" ? "Registrar destino" : "Alterar"}
        </button>
      )}
      {open && <DestinoDialog entry={entry} me={me} api={api} onChange={onChange} onClose={() => setOpen(false)} />}
    </div>
  );
}

function DestinoDialog({ entry, me, api, onChange, onClose }) {
  const ref = useRef(null);
  const confirm = useConfirm();
  const d = entry.destino ?? {};
  const canSale = SALE_ROLES.includes(me.role);
  const options = DESTINOS.filter((s) => s !== "VENDIDO" || canSale);
  const [form, setForm] = useState({
    status: d.status ?? "", at: d.at ? toLocalInput(new Date(d.at)) : toLocalInput(), notes: d.notes ?? "",
    driver: d.driver ?? "", truckModel: d.truckModel ?? "", plate: d.plate ?? "", gta: d.gta?.number ?? "",
    value: d.value ?? null, buyer: d.buyer ?? "",
  });
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);

  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setServerError(""); };
  const trucks = useKnownTrucks();
  // placa já usada: completa motorista e modelo vazios com os últimos usados com ela
  // caminhão que veio preenchido sozinho (mantido, "Usar o último", outra placa conhecida): pode ser trocado
  const autoTruck = useRef({});
  const choosePlate = (v) => {
    const { form: next, auto } = withPlate(form, v, trucks, autoTruck.current);
    autoTruck.current = auto;
    setForm(next);
  };
  const errors = validateDestino({ ...form, at: form.at ? new Date(form.at).toISOString() : "" }, new Date(), entry.arrivedAt ?? entry.createdAt);
  const show = (k) => submitted && errors[k];
  const fld = (k, extra = "") => `fld${extra}${show(k) ? " has-err" : ""}`;

  async function save(ev) {
    ev.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length || saving) return;
    setSaving(true);
    try {
      const body = { ...form, at: new Date(form.at).toISOString() };
      onChange(await api(`/api/admin/entries/${entry.id}/destino`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
      ref.current?.close();
    } catch (e) {
      setServerError(e.message);
      setSaving(false);
    }
  }

  async function undo() {
    if (!(await confirm({ tone: "warn", title: "Voltar para “no recinto”?", message: "O destino registrado é apagado. Use quando foi registrado por engano.", confirmLabel: "Desfazer destino" }))) return;
    setSaving(true);
    try {
      onChange(await api(`/api/admin/entries/${entry.id}/destino`, { method: "DELETE" }));
      ref.current?.close();
    } catch (e) {
      setServerError(e.message);
      setSaving(false);
    }
  }

  return (
    <dialog ref={ref} className="cap rdd" onClose={onClose} aria-labelledby="rdd-title">
      <form onSubmit={save} noValidate className="cap-form">
        <header className="cap-head">
          <div>
            <h3 id="rdd-title">Destino do refugo</h3>
            <p>{entry.farm} · {entry.quantity} {entry.quantity === 1 ? "cabeça" : "cabeças"}</p>
          </div>
          <button type="button" className="cap-x" onClick={() => ref.current?.close()} aria-label="Fechar"><Icon name="x" /></button>
        </header>

        <fieldset className={`rdd-opts${show("status") ? " has-err" : ""}`}>
          <legend>O que aconteceu com o animal?</legend>
          {options.map((s) => (
            <label key={s} className={`rdd-opt rdd-${s.toLowerCase()}${form.status === s ? " on" : ""}`}>
              <input type="radio" name="rdd-status" value={s} checked={form.status === s} onChange={() => set("status", s)} />
              <strong>{DESTINO_INFO[s].label}</strong>
              <span>{DESTINO_INFO[s].hint}</span>
            </label>
          ))}
          {show("status") && <p className="ferr" role="alert">{errors.status}</p>}
          {!canSale && <p className="hint">Venda à parte: só TI e Administrativo registram (tem valores).</p>}
        </fieldset>

        {form.status && (
          <>
            <div className={fld("at")}>
              <label htmlFor="rdd-at">{form.status === "DEVOLVIDO" ? "Data e hora da saída" : form.status === "VENDIDO" ? "Data e hora da venda" : "Data e hora"}</label>
              <DateTimePicker id="rdd-at" value={form.at} invalid={Boolean(show("at"))} describedBy="rdd-at-err" onChange={(v) => set("at", v)} />
              {show("at") && <p className="ferr" id="rdd-at-err" role="alert">{errors.at}</p>}
            </div>

            {form.status === "DEVOLVIDO" && (
              <div className="truck-box">
                <div className="tb-head">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6h12v9H2zm12 3h4l3 3v3h-7zM6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm11 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" /></svg>
                  <strong>Caminhão da volta</strong>
                  {entry.plate && !form.plate && (
                    <div className="tb-actions">
                      <button type="button" className="linkbtn" onClick={() => { autoTruck.current = { plate: maskPlate(entry.plate ?? ""), driver: entry.driver ?? "", truckModel: entry.truckModel ?? "" }; setForm((f) => ({ ...f, driver: entry.driver ?? "", truckModel: entry.truckModel ?? "", plate: entry.plate ?? "" })); }}>
                        Mesmo da chegada ({entry.plate})
                      </button>
                    </div>
                  )}
                </div>
                <div className="grid tb-grid">
                  <div className={fld("driver")}>
                    <label htmlFor="rdd-driver">Motorista</label>
                    <input id="rdd-driver" list="rdd-trucks-drivers" autoComplete="off" placeholder="Nome do motorista" maxLength={80} value={form.driver}
                      aria-invalid={show("driver") ? "true" : "false"} onChange={(e) => set("driver", e.target.value)} />
                    {show("driver") && <p className="ferr" role="alert">{errors.driver}</p>}
                  </div>
                  <div className={fld("truckModel")}>
                    <label htmlFor="rdd-model">Modelo</label>
                    <input id="rdd-model" list="rdd-trucks-models" autoComplete="off" placeholder="Ex.: Volvo FH 540" maxLength={60} value={form.truckModel}
                      aria-invalid={show("truckModel") ? "true" : "false"} onChange={(e) => set("truckModel", e.target.value)} />
                    {show("truckModel") && <p className="ferr" role="alert">{errors.truckModel}</p>}
                  </div>
                  <div className={fld("plate")}>
                    <label htmlFor="rdd-plate">Placa</label>
                    <input id="rdd-plate" list="rdd-trucks-plates" className="plate-input" autoComplete="off" placeholder="ABC1D23" maxLength={8} value={form.plate}
                      aria-invalid={show("plate") ? "true" : "false"} onChange={(e) => { choosePlate(e.target.value); setServerError(""); }} />
                    <TruckSuggestions id="rdd-trucks" trucks={trucks} />
                    {show("plate") && <p className="ferr" role="alert">{errors.plate}</p>}
                  </div>
                </div>
                <div className="gta-row">
                  <GtaNumberField id="rdd-gta" value={form.gta} onChange={(v) => set("gta", v)} error={show("gta")} />
                </div>
              </div>
            )}

            {form.status === "VENDIDO" && (
              <div className="rdd-sale">
                <div className={fld("value")}>
                  <label htmlFor="rdd-value">Valor da venda</label>
                  <MoneyInput id="rdd-value" value={form.value} onChange={(v) => set("value", v)} invalid={Boolean(show("value"))} describedBy="rdd-value-err" />
                  {show("value") && <p className="ferr" id="rdd-value-err" role="alert">{errors.value}</p>}
                </div>
                <div className={fld("buyer")}>
                  <label htmlFor="rdd-buyer">Comprador</label>
                  <input id="rdd-buyer" autoComplete="off" placeholder="Nome do comprador" maxLength={120} value={form.buyer}
                    aria-invalid={show("buyer") ? "true" : "false"} onChange={(e) => set("buyer", e.target.value)} />
                  {show("buyer") && <p className="ferr" role="alert">{errors.buyer}</p>}
                </div>
              </div>
            )}

            <div className={fld("notes")}>
              <label htmlFor="rdd-notes">Observações <span className="opt">{form.status === "ABATE" ? "(obrigatório: conte o que aconteceu)" : "(opcional)"}</span></label>
              <textarea id="rdd-notes" rows={2} maxLength={300} value={form.notes} onChange={(e) => set("notes", e.target.value)}
                placeholder={form.status === "ABATE" ? "Ex.: sacrificado por orientação do veterinário" : "Ex.: produtor buscou com o próprio caminhão"} />
              {show("notes") && <p className="ferr" role="alert">{errors.notes}</p>}
            </div>
          </>
        )}

        {serverError && <p className="ferr" role="alert">{serverError}</p>}
        <div className="cap-actions">
          {entry.destino && <button type="button" className="ghost rdd-undo" onClick={undo} disabled={saving}>Desfazer destino</button>}
          <button type="button" className="ghost" onClick={() => ref.current?.close()}>Cancelar</button>
          <button type="submit" className="danger" disabled={saving}>{saving ? "Salvando…" : "Salvar destino"}</button>
        </div>
      </form>
    </dialog>
  );
}
