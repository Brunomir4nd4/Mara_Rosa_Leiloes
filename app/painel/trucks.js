"use client";

import { useEffect, useState } from "react";
import { maskPlate } from "../../lib/transport";

// Caminhões já usados: placa (com o último motorista e modelo), motoristas e modelos.
// Uma busca por página aberta; esqueça a lista (forgetTrucks) depois de salvar um registro novo.
let cache = null;
export function forgetTrucks() { cache = null; }

export function useKnownTrucks() {
  const [trucks, setTrucks] = useState([]);
  useEffect(() => {
    let alive = true;
    // falha (rede, sessão) não fica guardada: a próxima tela que abrir tenta de novo
    // (só limpa se ainda for a mesma busca: um forgetTrucks no meio já começou outra)
    if (!cache) {
      const p = fetch("/api/admin/trucks")
        .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
        .catch(() => { if (cache === p) cache = null; return []; });
      cache = p;
    }
    cache.then((l) => alive && setTrucks(Array.isArray(l) ? l : []));
    return () => { alive = false; };
  }, []);
  return trucks;
}

// Placa digitada que já existe: devolve o caminhão
export function findTruck(trucks, plate) {
  const p = maskPlate(plate);
  return p.length >= 7 ? trucks.find((t) => t.plate === p) ?? null : null;
}

// Placa digitada: com uma placa já usada, motorista e modelo passam a ser os dela — a não ser que a pessoa
// tenha digitado outros. auto = o que veio preenchido sozinho (caminhão mantido do registro anterior,
// "Usar o último", "Mesmo da chegada" ou outra placa conhecida): isso pode ser trocado; o digitado, não.
// Placa completa e desconhecida: o que veio sozinho de outro caminhão é limpo (não vai com o caminhão errado),
// a não ser que seja a própria placa de onde ele veio (auto.plate: ex. caminhão novo recém-salvo, que ainda não
// está na lista). Placa ainda incompleta: nada muda.
// Devolve { form, auto, truck }: auto = { plate, driver?, truckModel? } só com os campos que continuam preenchidos
// sozinhos (o digitado nunca entra), para guardar e passar de volta na próxima placa.
const TRUCK_FIELDS = ["driver", "truckModel"];
export function withPlate(f, value, trucks, auto = {}) {
  const plate = maskPlate(value);
  const t = findTruck(trucks, plate);
  const form = { ...f, plate };
  const isAuto = (k) => Boolean(f[k]) && f[k] === auto[k];
  const kept = () => ({ ...(auto.plate ? { plate: auto.plate } : {}), ...Object.fromEntries(TRUCK_FIELDS.filter(isAuto).map((k) => [k, f[k]])) });
  if (!t && (plate.length < 7 || plate === auto.plate)) return { form, auto: kept(), truck: null };
  const next = t ? { plate: t.plate } : {};
  for (const k of TRUCK_FIELDS) {
    if (f[k] && !isAuto(k)) continue; // digitado pela pessoa: fica
    form[k] = t?.[k] || "";
    if (form[k]) next[k] = form[k];
  }
  return { form, auto: next, truck: t };
}

// As listas de sugestão (<datalist>) que os campos usam com list={`${id}-plates`} etc.
export function TruckSuggestions({ id, trucks }) {
  const uniq = (key) => [...new Set(trucks.map((t) => t[key]).filter(Boolean))];
  return (
    <>
      <datalist id={`${id}-plates`}>
        {trucks.map((t) => <option key={t.plate} value={t.plate} label={[t.driver, t.truckModel].filter(Boolean).join(" · ")} />)}
      </datalist>
      <datalist id={`${id}-drivers`}>{uniq("driver").map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id={`${id}-models`}>{uniq("truckModel").map((v) => <option key={v} value={v} />)}</datalist>
    </>
  );
}
