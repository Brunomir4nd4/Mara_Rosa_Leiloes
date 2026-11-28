"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

const EVERY_MS = 2 * 60 * 1000;

// Avisa o servidor que a pessoa continua no catálogo (para o TI ver quem está acessando agora).
// O painel não precisa: ele já chama a API o tempo todo. Só pinga com a aba visível.
export default function SessionPing() {
  const pathname = usePathname();
  const active = pathname?.startsWith("/catalogo");
  useEffect(() => {
    if (!active) return;
    const ping = () => {
      if (document.visibilityState !== "visible") return;
      fetch("/api/auth/ping", { method: "POST", keepalive: true }).catch(() => {});
    };
    ping();
    const t = setInterval(ping, EVERY_MS);
    document.addEventListener("visibilitychange", ping);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", ping); };
  }, [active]);
  return null;
}
