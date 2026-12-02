"use client";

import { useEffect, useMemo, useState } from "react";
import Icon from "../_ui/Icon";
import { useConfirm } from "./confirm";
import { ALL_TABS, EXTERNAL_ROLES, ROLES, ROLE_INFO, SENSITIVE_TABS, TAB_LABELS, allowedTabs, canManageTabs, hasCustomTabs, tabsOf } from "../../lib/roles";

// O que a aba abre para quem é de fora do escritório (Criador e Pista): aviso antes de salvar
const EXPOSES = {
  farm: "ver e alterar o cadastro de todas as fazendas (titular, CPF, telefone, CNPJ e o Criador de cada uma)",
  cattle: "ver e registrar todo o desembarque, com titulares, GTAs, anexos e os refugos (motivo e observação) de todos os Criadores",
  lots: "ver e alterar todos os lotes e registros, com titulares, anexos e os refugos de todos os Criadores",
  pista: "ver o valor e o comprador de todos os lotes e registrar o resultado da pista",
  pickup: "ver e registrar as retiradas, com compradores, titulares e GTAs de todas as fazendas",
  vendas: "ver o relatório de vendas, com os valores e compradores de todos os lotes",
};

// Admin › Abas por usuário: quadro com os usuários nas linhas e as abas nas colunas.
// Cada clique salva na hora. Contorno amarelo = diferente do padrão da função.
// TI e Administrativo veem sempre todas as abas: as linhas deles ficam travadas.
export default function TabsMatrix({ me, api, push }) {
  const [users, setUsers] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null); // id do usuário sendo salvo
  const [filter, setFilter] = useState("ALL");
  const confirm = useConfirm();

  useEffect(() => {
    api("/api/admin/users").then(setUsers).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = useMemo(() => (users ?? []).filter((u) => filter === "ALL" || u.role === filter), [users, filter]);

  async function save(u, tabs) {
    setBusy(u.id);
    try {
      const updated = await api(`/api/admin/users/${u.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tabs }) });
      setUsers((l) => l.map((x) => (x.id === updated.id ? updated : x)));
    } catch (err) {
      push({ type: "error", title: "Não foi possível mudar as abas", message: err.message });
    } finally {
      setBusy(null);
    }
  }

  async function toggle(u, t) {
    const cur = tabsOf(u);
    const adding = !cur.includes(t);
    const next = adding ? ALL_TABS.filter((x) => x === t || cur.includes(x)) : cur.filter((x) => x !== t);
    if (!next.length) return;
    // Criador e Pista são de fora do escritório: dar uma aba com dados de todas as fazendas pede confirmação
    if (adding && EXTERNAL_ROLES.includes(u.role) && SENSITIVE_TABS.includes(t) && !ROLE_INFO[u.role].tabs.includes(t)) {
      const ok = await confirm({
        title: `Dar a aba ${TAB_LABELS[t]} a ${u.name}?`,
        message: `${ROLE_INFO[u.role].label} é de fora do escritório. Com esta aba, ${u.name} passa a ${EXPOSES[t]}.`,
        confirmLabel: "Dar a aba",
        tone: "warn",
      });
      if (!ok) return;
    }
    save(u, next);
  }

  return (
    <>
      <div className="adm-list-head tm-top">
        <h2>Abas por usuário</h2>
        <div className="chips-row" role="group" aria-label="Filtrar por função">
          {["ALL", ...ROLES].map((r) => (
            <button key={r} type="button" className={`chip${filter === r ? " on" : ""}`} aria-pressed={filter === r} onClick={() => setFilter(r)}>
              {r === "ALL" ? "Todos" : ROLE_INFO[r].label}
            </button>
          ))}
        </div>
      </div>
      <p className="tm-hint">Marque as abas que cada usuário pode ver; salva na hora. Se a função do usuário mudar, as abas voltam ao padrão da nova função.</p>
      {error && <div className="vbox" role="alert"><span className="vbox-ico">!</span><div><strong>Não foi possível carregar</strong><p>{error}</p></div></div>}
      {!users && !error && <p className="empty">Carregando usuários…</p>}
      {users && list.length === 0 && <div className="empty-card"><strong>Nenhum usuário nesta função</strong></div>}
      {users && list.length > 0 && (
        <div className="tm-wrap">
          <table className="tm">
            <thead>
              <tr>
                <th scope="col">Usuário</th>
                {ALL_TABS.map((t) => <th key={t} scope="col">{TAB_LABELS[t]}</th>)}
                <th scope="col" aria-label="Voltar ao padrão" />
              </tr>
            </thead>
            <tbody>
              {list.map((u) => {
                const role = u.role.toLowerCase();
                const def = ROLE_INFO[u.role].tabs;
                const ok = allowedTabs(u.role);
                const cur = tabsOf(u);
                const canEdit = !u.system && canManageTabs(me.role, u.role);
                const why = `${ROLE_INFO[u.role].label} vê sempre todas as abas`;
                return (
                  <tr key={u.id} className={`${u.active ? "" : "inactive"}${busy === u.id ? " saving" : ""}`}>
                    <th scope="row">
                      <div className="tm-user">
                        <strong>{u.name}</strong>
                        <span className={`role-tag r-${role}`}>{ROLE_INFO[u.role].label}</span>
                      </div>
                    </th>
                    {ALL_TABS.map((t) => {
                      const on = cur.includes(t);
                      const off = !ok.includes(t);
                      const lock = !canEdit || off;
                      const diff = on !== def.includes(t);
                      return (
                        <td key={t}>
                          <button type="button" className={`tm-ck${on ? " on" : ""}${diff ? " diff" : ""}${lock ? " lock" : ""}`}
                            aria-pressed={on} aria-label={`${TAB_LABELS[t]} para ${u.name}`}
                            title={off ? "Só TI e Administrativo" : !canEdit ? why : on && cur.length === 1 ? "Deixe pelo menos uma aba" : diff ? (on ? "A mais que o padrão da função" : "Tirada do padrão da função") : undefined}
                            disabled={lock || busy === u.id || (on && cur.length === 1)} onClick={() => toggle(u, t)}>
                            {on ? "✓" : lock ? <Icon name="lock" size={13} /> : ""}
                          </button>
                        </td>
                      );
                    })}
                    <td className="tm-def">
                      {canEdit && hasCustomTabs(u) ? (
                        <button type="button" className="linkbtn" disabled={busy === u.id} onClick={() => save(u, null)}>Padrão</button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="tm-legend"><span><i className="tm-ck on" aria-hidden="true">✓</i> pode ver</span><span><i className="tm-ck on diff" aria-hidden="true">✓</i> diferente do padrão da função</span><span><i className="tm-ck lock" aria-hidden="true"><Icon name="lock" size={11} /></i> não pode ser alterado</span></p>
    </>
  );
}
