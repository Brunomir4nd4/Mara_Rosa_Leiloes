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
    cache ??= fetch("/api/admin/trucks")
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .catch(() => { cache = null; return []; });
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
// Devolve { form, truck } (truck = caminhão conhecido usado, ou null).
export function withPlate(f, value, trucks, auto = {}) {
  const plate = maskPlate(value);
  const t = findTruck(trucks, plate);
  if (!t) return { form: { ...f, plate }, truck: null };
  const pick = (k) => (!f[k] || f[k] === auto[k] ? t[k] || f[k] : f[k]);
  return { form: { ...f, plate, driver: pick("driver"), truckModel: pick("truckModel") }, truck: t };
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
