"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef } from "react";

// Alterações não salvas: cada formulário avisa se começou a ser preenchido (useUnsavedChanges) e o painel
// pergunta antes de sair dele (trocar de aba ou de leilão, sair da conta, fechar ou recarregar a página).
export const UnsavedContext = createContext(null);

const allow = () => Promise.resolve(true);
const joinPt = (list) => (list.length < 2 ? list[0] ?? "" : `${list.slice(0, -1).join(", ")} e ${list.at(-1)}`);

// Usado pelo painel: guarda quais formulários estão alterados e pergunta pelo alerta do painel (confirm.js)
export function useUnsavedGuard(confirm) {
  const dirty = useRef(new Map()); // id do formulário → o que está sendo preenchido

  // ids: só esses formulários (ex.: fechar um modal); sem ids: todos
  const confirmLeave = useCallback((ids) => {
    const what = [...new Set([...dirty.current].filter(([id]) => !ids || ids.includes(id)).map(([, w]) => w))];
    if (!what.length) return Promise.resolve(true);
    return confirm({
      tone: "warn",
      title: "Sair sem salvar?",
      message: `Você começou a preencher ${joinPt(what)} e ainda não salvou. Se sair agora, o que foi digitado será perdido.`,
      cancelLabel: "Continuar editando",
      confirmLabel: "Sair sem salvar",
    });
  }, [confirm]);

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

  return { value, confirmLeave };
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
