"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

// Alertas de confirmação no estilo do painel (no lugar do window.confirm do navegador).
// const confirm = useConfirm();
// if (!(await confirm({ title: "Remover a foto?", message: "…", confirmLabel: "Remover" }))) return;
// tone: "danger" (vermelho: apagar, desativar, desfazer) ou "warn" (amarelo: avisos, trocar algo).
export const ConfirmContext = createContext(null);

// Usado pelo painel: guarda o pedido em aberto e mostra o alerta
export function useConfirmHost() {
  const pending = useRef(null); // { title, message, confirmLabel, cancelLabel, tone, resolve }
  const [ask, setAsk] = useState(null);

  const confirm = useCallback((opts) => {
    pending.current?.resolve(false); // um alerta por vez: o anterior conta como "cancelar"
    return new Promise((resolve) => {
      pending.current = { cancelLabel: "Cancelar", confirmLabel: "Confirmar", tone: "danger", ...opts, resolve };
      setAsk(pending.current);
    });
  }, []);

  const answer = (ok) => {
    pending.current?.resolve(ok);
    pending.current = null;
    setAsk(null);
  };
  return { confirm, dialog: <ConfirmDialog ask={ask} onAnswer={answer} /> };
}

function ConfirmDialog({ ask, onAnswer }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (ask && d && !d.open) d.showModal();
    if (!ask && d?.open) d.close();
  }, [ask]);
  // Esc e clique fora contam como "cancelar". O evento close chega um pouco depois de fechar: se nesse meio-tempo
  // outra confirmação já reabriu o alerta, ele é ignorado (não cancela a nova pergunta).
  return (
    <dialog ref={ref} className={`confirm${ask?.tone === "warn" ? " warn" : ""}`} aria-labelledby="cf-dlg-title" aria-describedby="cf-dlg-text"
      onClose={() => { if (!ref.current?.open) onAnswer(false); }} onClick={(e) => e.target === ref.current && onAnswer(false)}>
      {ask && (
        <>
          <span className="cf-ico" aria-hidden="true">!</span>
          <h3 id="cf-dlg-title">{ask.title}</h3>
          {ask.message && <p id="cf-dlg-text">{ask.message}</p>}
          <div className="cf-actions">
            <button type="button" className="ghost" onClick={() => onAnswer(false)} autoFocus>{ask.cancelLabel}</button>
            <button type="button" className="danger" onClick={() => onAnswer(true)}>{ask.confirmLabel}</button>
          </div>
        </>
      )}
    </dialog>
  );
}

// Fora do painel (sem o alerta montado) cai no confirm do navegador
const fallback = ({ title, message }) => Promise.resolve(window.confirm([title, message].filter(Boolean).join("\n\n")));

export function useConfirm() {
  return useContext(ConfirmContext) ?? fallback;
}
