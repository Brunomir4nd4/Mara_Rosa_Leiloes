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
    cache ??= fetch("/api/admin/trucks").then((r) => (r.ok ? r.json() : [])).catch(() => []);
    cache.then((l) => alive && setTrucks(Array.isArray(l) ? l : []));
    return () => { alive = false; };
  }, []);
  return trucks;
}

// Placa digitada que já existe: devolve o caminhão (para completar motorista e modelo vazios)
export function findTruck(trucks, plate) {
  const p = maskPlate(plate);
  return p.length >= 7 ? trucks.find((t) => t.plate === p) ?? null : null;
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
