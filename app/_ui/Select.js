"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

// Select personalizado (combobox + listbox) com teclado completo:
// ↑ ↓ Home End navegam, Enter/Espaço escolhem, Esc fecha, digitar letras pula para a opção.
// options: [{ value, label, hint?, disabled? }]
export default function Select({
  id, value, onChange, options, placeholder = "Selecione…", required, ariaLabel, describedBy, className = "", invalid, onBlur,
  within, // seletor CSS do popup: a lista flutua por cima dele, sem cobrir o topo do popup (rola por dentro)
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const root = useRef(null);
  const btn = useRef(null);
  const list = useRef(null);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = options[selectedIndex];

  // fecha ao clicar fora
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // A lista abre na "top layer" do navegador (popover): fica por cima de tudo e não é cortada por
  // cartões com overflow nem presa por ancestrais com transform. Continua herdando o estilo do select.
  // Abre para baixo sempre que couber; só vira para cima se faltar espaço embaixo e houver mais em cima.
  const [pos, setPos] = useState(null);
  const up = Boolean(pos?.up);

  // mantém a opção ativa visível ao navegar pelo teclado: rola só a lista (scrollIntoView rolaria a
  // página) e só depois de posicionada (antes disso, na top layer, ela estaria no topo do documento)
  useEffect(() => {
    const l = list.current, li = l?.children[active];
    if (!open || !pos || !li) return;
    if (li.offsetTop < l.scrollTop) l.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = li.offsetTop + li.offsetHeight - l.clientHeight;
  }, [open, active, pos]);

  useLayoutEffect(() => {
    if (!open) { setPos(null); return; }
    const l0 = list.current;
    // navegador sem popover (Safari < 17): mantém a lista dentro do select, como antes
    // (com position:fixed ela ficaria deslocada dentro de cartões com transform)
    if (!l0?.showPopover) {
      const r = btn.current?.getBoundingClientRect();
      setPos({ up: Boolean(r && window.innerHeight - r.bottom < 300 && r.top > window.innerHeight - r.bottom) });
      return;
    }
    if (!l0.matches(":popover-open")) l0.showPopover();
    const place = (e) => {
      if (e?.target === list.current) return; // rolagem dentro da própria lista
      const r = btn.current?.getBoundingClientRect();
      const l = list.current;
      if (!r || !l) return;
      const vh = window.innerHeight;
      if (r.bottom < 0 || r.top > vh) { setOpen(false); return; } // botão saiu da tela
      const GAP = 8, EDGE = 12, MAX = 280, MIN = 160;
      // área permitida: a tela; com `within`, a lista não sobe além do topo do popup (embaixo pode passar do popup)
      const b = within && btn.current.closest(within)?.getBoundingClientRect();
      const top = Math.max(0, b ? b.top : 0), bottom = vh;
      const want = Math.min(MAX, l.scrollHeight + 4); // + bordas
      const below = bottom - r.bottom - GAP - EDGE;
      const above = r.top - top - GAP - EDGE;
      // para baixo sempre que couber (ou houver um espaço razoável); para cima só se embaixo for pouco e em cima houver mais
      const goUp = below < Math.min(want, MIN) && above > below;
      const h = Math.min(want, Math.max(MIN / 2, goUp ? above : below));
      setPos({
        up: goUp,
        style: {
          position: "fixed",
          left: r.left,
          right: "auto",
          top: goUp ? r.top - GAP - h : r.bottom + GAP,
          bottom: "auto",
          maxHeight: h,
          "--sel-w": `${r.width}px`,
        },
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      if (l0.matches(":popover-open")) l0.hidePopover();
    };
  }, [open, within]);

  function openList() {
    setActive(selectedIndex >= 0 ? selectedIndex : move(-1, 1));
    setOpen(true);
  }

  function choose(i) {
    const o = options[i];
    if (o && !o.disabled) onChange(o.value);
    if (o?.disabled) return;
    setOpen(false);
    btn.current?.focus();
  }

  function move(from, step) {
    let i = from;
    for (let n = 0; n < options.length; n++) {
      i = Math.min(options.length - 1, Math.max(0, i + step));
      if (!options[i]?.disabled) return i;
    }
    return from;
  }

  function onKeyDown(e) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); setActive((a) => move(a, 1)); break;
      case "ArrowUp": e.preventDefault(); setActive((a) => move(a, -1)); break;
      case "Home": e.preventDefault(); setActive(move(-1, 1)); break;
      case "End": e.preventDefault(); setActive(move(options.length, -1)); break;
      case "Enter": case " ": e.preventDefault(); choose(active); break;
      case "Escape": e.preventDefault(); setOpen(false); break;
      case "Tab": setOpen(false); break;
      default:
        if (e.key.length === 1) {
          const now = Date.now();
          const t = typed.current;
          t.text = (now - t.at < 700 ? t.text : "") + e.key.toLowerCase();
          t.at = now;
          const i = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text));
          if (i >= 0) setActive(i);
        }
    }
  }

  return (
    <div ref={root} className={`sel${open ? " open" : ""}${up ? " up" : ""}${within ? " bounded" : ""}${invalid ? " invalid" : ""}${className ? ` ${className}` : ""}`}>
      <button
        ref={btn}
        id={id}
        type="button"
        className="sel-btn"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid ? "true" : undefined}
        onBlur={(e) => { if (!root.current?.contains(e.relatedTarget)) onBlur?.(); }}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
      >
        <span className={selected ? "sel-val" : "sel-val ph"}>{selected ? selected.label : placeholder}</span>
        <svg className="sel-chev" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" /></svg>
      </button>

      {/* input invisível só para a validação "required" nativa do formulário */}
      {required && (
        <input className="sel-native" tabIndex={-1} aria-hidden="true" required value={value ?? ""}
          onChange={() => {}} onFocus={() => btn.current?.focus()} />
      )}

      <ul ref={list} id={listId} role="listbox" className="sel-list" popover="manual" aria-labelledby={id} hidden={!open}
        style={pos ? pos.style : open ? { visibility: "hidden" } : undefined}>
        {options.length === 0 && <li className="sel-empty" role="presentation">Nenhuma opção disponível</li>}
        {options.map((o, i) => (
          <li
            key={o.value}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={o.value === value}
            aria-disabled={o.disabled || undefined}
            className={`${i === active ? "act" : ""}${o.value === value ? " on" : ""}`}
            onPointerEnter={() => !o.disabled && setActive(i)}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => choose(i)}
          >
            <span className="sel-opt">{o.label}</span>
            {o.hint && <em>{o.hint}</em>}
            <svg className="sel-check" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5" /></svg>
          </li>
        ))}
      </ul>
    </div>
  );
}
