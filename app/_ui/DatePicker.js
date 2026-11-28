"use client";

import { useEffect, useId, useRef, useState } from "react";

// Seletor de data (só o dia) com o calendário próprio do sistema — mesmo visual do DateTimePicker.
// value/onChange no formato "AAAA-MM-DD" ("" = sem data). min/max opcionais no mesmo formato.
const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const WEEK = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const pad = (n) => String(n).padStart(2, "0");
const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k) => (/^\d{4}-\d{2}-\d{2}$/.test(k || "") ? new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))) : null);
const display = (d) => `${WEEK[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

export default function DatePicker({ id, value, onChange, min, max, placeholder = "Escolha a data", clearable = true, ariaLabel, align = "left" }) {
  const selected = fromKey(value);
  const minD = fromKey(min);
  const maxD = fromKey(max);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => { const d = selected ?? new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [focusDay, setFocusDay] = useState(null);
  const root = useRef(null);
  const grid = useRef(null);
  const btn = useRef(null);
  const popId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);
  useEffect(() => {
    if (open && focusDay) grid.current?.querySelector(`[data-day="${focusDay.getTime()}"]`)?.focus();
  }, [open, focusDay]);

  const blocked = (d) => (minD && d < minD) || (maxD && d > maxD);
  function openPicker() {
    const d = selected ?? new Date();
    setView({ y: d.getFullYear(), m: d.getMonth() });
    setFocusDay(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
    setOpen(true);
  }
  function pick(d) {
    if (blocked(d)) return;
    onChange(toKey(d));
    setOpen(false);
    btn.current?.focus();
  }
  function shiftMonth(n) {
    const d = new Date(view.y, view.m + n, 1);
    setView({ y: d.getFullYear(), m: d.getMonth() });
  }
  function onGridKey(e) {
    if (!focusDay) return;
    const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next = null;
    if (moves[e.key] != null) next = new Date(focusDay.getFullYear(), focusDay.getMonth(), focusDay.getDate() + moves[e.key]);
    else if (e.key === "PageUp") next = new Date(focusDay.getFullYear(), focusDay.getMonth() - 1, focusDay.getDate());
    else if (e.key === "PageDown") next = new Date(focusDay.getFullYear(), focusDay.getMonth() + 1, focusDay.getDate());
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(focusDay); return; }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); return; }
    if (!next) return;
    e.preventDefault();
    setFocusDay(next);
    setView({ y: next.getFullYear(), m: next.getMonth() });
  }

  const first = new Date(view.y, view.m, 1);
  const cells = Array.from({ length: 42 }, (_, i) => new Date(view.y, view.m, 1 - first.getDay() + i));
  const today = new Date();
  const same = (a, b) => a && b && toKey(a) === toKey(b);

  return (
    <div ref={root} className={`dtp dp${open ? " open" : ""}${align === "right" ? " dp-right" : ""}`}>
      <button ref={btn} id={id} type="button" className="dtp-btn" aria-haspopup="dialog" aria-expanded={open} aria-controls={popId} aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openPicker())}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); openPicker(); } }}>
        <svg className="dtp-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 2h2v2h6V2h2v2h3v18H4V4h3zm-1 8v10h12V10zm2 2h3v3H8z" /></svg>
        <span className={`dtp-val${selected ? "" : " ph"}`}>{selected ? display(selected) : placeholder}</span>
      </button>
      {clearable && selected && !open && (
        <button type="button" className="dp-clear" onClick={() => onChange("")} aria-label="Limpar data">×</button>
      )}

      {open && (
        <div className="dtp-pop" id={popId} role="dialog" aria-label={ariaLabel ?? "Escolher data"}>
          <div className="dtp-head">
            <button type="button" className="dtp-nav" onClick={() => shiftMonth(-1)} aria-label="Mês anterior">‹</button>
            <strong aria-live="polite">{MONTHS[view.m]} <span>{view.y}</span></strong>
            <button type="button" className="dtp-nav" onClick={() => shiftMonth(1)} aria-label="Próximo mês">›</button>
          </div>
          <div className="dtp-week" aria-hidden="true">{WEEK.map((w) => <span key={w}>{w.slice(0, 1)}</span>)}</div>
          <div className="dtp-grid" role="grid" ref={grid} onKeyDown={onGridKey}>
            {cells.map((d) => {
              const out = d.getMonth() !== view.m;
              const isSel = same(d, selected);
              return (
                <button key={d.getTime()} type="button" role="gridcell" data-day={d.getTime()}
                  className={`dtp-day${out ? " out" : ""}${isSel ? " sel" : ""}${same(d, today) ? " today" : ""}`}
                  tabIndex={same(d, focusDay) ? 0 : -1} disabled={blocked(d)} aria-selected={isSel}
                  aria-label={`${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`}
                  onClick={() => { setFocusDay(d); pick(d); }}>
                  {d.getDate()}
                </button>
              );
            })}
          </div>
          <div className="dtp-foot">
            {clearable && <button type="button" className="dtp-link" onClick={() => { onChange(""); setOpen(false); }}>Limpar</button>}
            <button type="button" className="dtp-link" onClick={() => pick(new Date(today.getFullYear(), today.getMonth(), today.getDate()))}>Hoje</button>
            <button type="button" className="dtp-ok" onClick={() => { setOpen(false); btn.current?.focus(); }}>Fechar</button>
          </div>
        </div>
      )}
    </div>
  );
}
