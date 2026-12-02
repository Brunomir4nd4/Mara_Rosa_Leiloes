"use client";

import { useMemo, useState } from "react";
import Icon from "../_ui/Icon";
import MediaGallery from "./MediaGallery";
import RefugoDestino from "./RefugoDestino";
import { destinoOf } from "../../lib/refugo-destino";
import { STAFF } from "../../lib/roles";
import { CountUp } from "./Kpis";
import { categoryLabel, categoryOf, label } from "../../lib/catalog";

const pad = (n) => String(n).padStart(2, "0");
// número do refugo igual ao do catálogo: "12A" (separado do lote 12) ou "15" (lote de refugo)
const codeOf = (e) => (e.code ? `${pad(e.code.lot)}${e.code.suffix}` : null);
const fmtDate = (d) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");

// Refugos (gado com problema). Informação sigilosa:
// - Criador: vê só os refugos vinculados a ele.
// - Equipe (TI, Administrativo, Curral): vê todos. O Criador (dono) é FIXO: vem da fazenda informada no
//   Desembarque (Criador cadastrado na aba Fazenda) — aqui só aparece, não é editado.
export default function RefugosBoard({ me, refugos, api, onRefugoChange }) {
  const isCriador = !STAFF.includes(me.role); // fora da equipe: só os próprios refugos
  const [q, setQ] = useState("");
  const [onlyUnlinked, setOnlyUnlinked] = useState(false); // atalho do número "Sem criador"

  const heads = refugos.reduce((t, e) => t + (Number(e.quantity) || 0), 0);
  const withMedia = refugos.filter((e) => (e.media ?? []).length).length;
  const unlinked = refugos.filter((e) => !e.ownerId).length;
  // ainda no recinto (sem destino) nos leilões em andamento: é o que a equipe precisa resolver
  const inYard = refugos.filter((e) => destinoOf(e) === "RECINTO" && !e.locked).reduce((t, e) => t + (Number(e.quantity) || 0), 0);

  // o Criador vem fixo da fazenda: a busca (ignora espaços nas pontas; "sem criador" acha os sem dono)
  // e o atalho do número "Sem criador" (para saber quais fazendas precisam de Criador na aba Fazenda)
  const shown = useMemo(() => refugos.filter((e) => {
    if (onlyUnlinked && e.ownerId) return false;
    const t = q.trim().toLowerCase();
    if (!t) return true;
    return [e.farm, e.ownerId ? e.ownerName : "sem criador", label(e.reason), e.notes, codeOf(e)].some((v) => String(v ?? "").toLowerCase().includes(t));
  }), [refugos, q, onlyUnlinked]);
  const showOnlyUnlinked = onlyUnlinked && unlinked > 0;

  const kpis = isCriador
    ? [{ l: "Refugos", v: refugos.length, h: "registros vinculados a você", hl: true }, { l: "Cabeças", v: heads, h: "no total" }, { l: "Com fotos/vídeos", v: withMedia, h: "registros com anexos" }]
    : [{ l: "Refugos", v: refugos.length, h: "registros no recinto", hl: true }, { l: "Cabeças", v: heads, h: "com problema" }, { l: "Sem criador", v: unlinked, h: "falta vincular", tone: "warn" }, { l: "No recinto", v: inYard, h: inYard === 1 ? "cabeça sem destino" : "cabeças sem destino", tone: "info" }];

  return (
    <div className="rf">
      <div className="rf-secret" role="note">
        <Icon name="lock" size={16} />
        <span>{isCriador
          ? "Informação sigilosa: só você e a equipe do recinto veem os detalhes destes refugos. No catálogo aparecem só os lotes de refugo, sem a fazenda nem o motivo."
          : "Informação sigilosa: no catálogo aparecem só os lotes de refugo, sem a fazenda nem o motivo; refugos separados de um lote (ex.: 01A) não aparecem. Cada refugo é do criador cadastrado na fazenda (para corrigir, troque o Criador na aba Fazenda), e cada criador vê apenas os seus."}</span>
      </div>

      <dl className="kpis">
        {kpis.map((k, i) => (
          <div key={k.l} className={`kpi${k.hl ? " hl" : ""}${k.tone ? ` t-${k.tone}` : ""}`} style={{ "--i": i }}>
            <dt>{k.l}</dt><dd><CountUp value={k.v} /></dd><p>{k.h}</p>
            {/* atalho: lista só os refugos sem criador */}
            {k.l === "Sem criador" && !isCriador && unlinked > 0 && (
              <button type="button" className="kpi-link" aria-pressed={showOnlyUnlinked} onClick={() => setOnlyUnlinked((v) => !v)}>
                {showOnlyUnlinked ? "Ver todos" : "Ver quais"}
              </button>
            )}
          </div>
        ))}
      </dl>

      {!isCriador && refugos.length > 0 && (
        <div className="filters-top rf-tools">
          {showOnlyUnlinked && (
            <p className="rf-only" role="status">
              {unlinked === 1 ? "Mostrando só o refugo sem criador." : `Mostrando só os ${unlinked} refugos sem criador.`} Defina o Criador da fazenda na aba Fazenda.
              <button type="button" className="linkbtn" onClick={() => setOnlyUnlinked(false)}>Ver todos</button>
            </p>
          )}
          <input className="rf-search" type="search" placeholder="Fazenda, criador, motivo ou lote" aria-label="Buscar refugos" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      )}

      {refugos.length === 0 ? (
        <div className="empty-card big">
          <strong>{isCriador ? "Nenhum refugo vinculado a você" : "Nenhum refugo registrado"}</strong>
          <p>{isCriador
            ? "Quando a equipe do recinto registrar um animal seu com problema, ele aparece aqui com as fotos e os vídeos."
            : "Registre refugos na aba Desembarque escolhendo o tipo “Refugo”."}</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="empty-card"><strong>Nenhum refugo encontrado</strong><p>Confira a busca: fazenda, criador, motivo ou número do lote.</p></div>
      ) : (
        <ul className="rf-list">
          {shown.map((e, i) => {
            const cat = categoryLabel(categoryOf(e.sexType, e.ageMonths), e.quantity);
            return (
              <li key={e.id} className="rf-card" style={{ "--i": Math.min(i, 10) }}>
                <header className="rf-head">
                  <span className="rf-reason">{label(e.reason)}</span>
                  <div className="rf-title">
                    <strong>{e.quantity} {cat.toLowerCase()}</strong>
                    <span>{e.farm} · desembarque em {fmtDate(e.arrivedAt || e.createdAt)}</span>
                  </div>
                  <span className={`rf-lot${e.code ? "" : " none"}`}>{e.code ? <>Lote <b>{codeOf(e)}</b></> : "Sem lote"}</span>
                </header>
                <dl className="rf-data">
                  <div><dt>Raça</dt><dd>{label(e.breed)}</dd></div>
                  <div><dt>Idade</dt><dd>{e.ageMonths} meses</dd></div>
                  <div><dt>Sexo</dt><dd>{label(e.sexType)}</dd></div>
                  <div><dt>Qualidade</dt><dd>{label(e.quality)}</dd></div>
                </dl>
                {e.notes && <p className="rf-notes"><b>Observações:</b> {e.notes}</p>}
                {e.separatedFrom && (
                  <p className="rf-from">Separado{e.separatedFrom.lot ? ` do lote ${pad(e.separatedFrom.lot)}` : " do desembarque"} em {fmtDate(e.separatedFrom.at)}{!isCriador && e.separatedFrom.byName ? ` por ${e.separatedFrom.byName}` : ""}</p>
                )}
                <MediaGallery entry={e} compact />
                <RefugoDestino entry={e} me={me} api={api} onChange={onRefugoChange} />
                {!isCriador && (
                  // Criador fixo: vem da fazenda do desembarque (não é editado aqui)
                  <div className={`rf-own${e.ownerId ? "" : " none"}`}>
                    <span className="rf-own-av" aria-hidden="true">{e.ownerId ? ((e.ownerName || "").trim()[0] || "?").toUpperCase() : <Icon name="lock" size={16} />}</span>
                    <div className="rf-own-main">
                      <span className="rf-own-k">Criador</span>
                      <strong>{e.ownerId ? e.ownerName : "Sem criador"}</strong>
                      <span className="rf-own-badge"><Icon name="lock" size={12} />{e.ownerId ? "Só este Criador e a equipe veem" : "Só a equipe vê"}</span>
                      <span className="rf-own-src">Definido pela fazenda no Desembarque · para corrigir, troque o Criador da fazenda na aba Fazenda</span>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
