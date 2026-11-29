"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";

// Alterações não salvas: cada formulário avisa se começou a ser preenchido (useUnsavedChanges) e o painel
// pergunta antes de sair dele (trocar de aba ou de leilão, sair da conta, fechar ou recarregar a página).
export const UnsavedContext = createContext(null);

const allow = () => Promise.resolve(true);
const joinPt = (list) => (list.length < 2 ? list[0] ?? "" : `${list.slice(0, -1).join(", ")} e ${list.at(-1)}`);

// Usado pelo painel: guarda quais formulários estão alterados e mostra o aviso
export function useUnsavedGuard() {
  const dirty = useRef(new Map()); // id do formulário → o que está sendo preenchido
  const asking = useRef(null); // { what, resolve }
  const [ask, setAsk] = useState(null);

  // ids: só esses formulários (ex.: fechar um modal); sem ids: todos
  const confirmLeave = useCallback((ids) => {
    const what = [...dirty.current].filter(([id]) => !ids || ids.includes(id)).map(([, w]) => w);
    if (!what.length) return Promise.resolve(true);
    asking.current?.resolve(false);
    return new Promise((resolve) => {
      asking.current = { what: [...new Set(what)], resolve };
      setAsk(asking.current);
    });
  }, []);

  const value = useMemo(() => ({
    mark: (id, what) => { if (what) dirty.current.set(id, what); else dirty.current.delete(id); },
    confirmLeave,
  }), [confirmLeave]);

  // fechar, recarregar ou sair do site: o navegador mostra o aviso dele (o texto não pode ser trocado)
  useEffect(() => {
    const warn = (e) => { if (dirty.current.size) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const answer = (ok) => {
    asking.current?.resolve(ok);
    asking.current = null;
    setAsk(null);
  };
  return { value, confirmLeave, dialog: <UnsavedDialog ask={ask} onAnswer={answer} /> };
}

function UnsavedDialog({ ask, onAnswer }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (ask && d && !d.open) d.showModal();
    if (!ask && d?.open) d.close();
  }, [ask]);
  return (
    <dialog ref={ref} className="confirm unsaved" aria-labelledby="us-title" aria-describedby="us-text"
      onClose={() => onAnswer(false)} onClick={(e) => e.target === ref.current && onAnswer(false)}>
      {ask && (
        <>
          <span className="cf-ico" aria-hidden="true">!</span>
          <h3 id="us-title">Sair sem salvar?</h3>
          <p id="us-text">Você começou a preencher {joinPt(ask.what)} e ainda não salvou. Se sair agora, o que foi digitado será perdido.</p>
          <div className="cf-actions">
            <button type="button" className="ghost" onClick={() => onAnswer(false)} autoFocus>Continuar editando</button>
            <button type="button" className="danger" onClick={() => onAnswer(true)}>Sair sem salvar</button>
          </div>
        </>
      )}
    </dialog>
  );
}

// Usado por cada formulário: dirty = começou a preencher e ainda não salvou; what = "o registro do desembarque"…
// Devolve uma função que pergunta só por este formulário (ex.: clicar fora de um modal).
export function useUnsavedChanges(dirty, what) {
  const ctx = useContext(UnsavedContext);
  const id = useId();
  const mark = ctx?.mark;
  useEffect(() => { mark?.(id, dirty ? what : null); }, [mark, id, dirty, what]);
  useEffect(() => () => mark?.(id, null), [mark, id]);
  return useCallback(() => (ctx ? ctx.confirmLeave([id]) : allow()), [ctx, id]);
}

// Pergunta por todos os formulários alterados (ex.: trocar de lote, de sub-aba)
export function useConfirmLeave() {
  return useContext(UnsavedContext)?.confirmLeave ?? allow;
}
