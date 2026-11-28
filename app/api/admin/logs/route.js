import { json, requireUser, serverError } from "../../../../lib/api";
import { listLogs } from "../../../../lib/logs";
import { TI_ONLY } from "../../../../lib/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const isDate = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));

// Registro de eventos (só TI): ?level=&category=&q=&from=&to=&before=&limit=
export async function GET(request) {
  const { denied } = await requireUser(request, TI_ONLY);
  if (denied) return denied;
  const p = new URL(request.url).searchParams;
  try {
    return json(await listLogs({
      level: p.get("level") || null,
      category: p.get("category") || null,
      q: (p.get("q") || "").trim() || null,
      from: isDate(p.get("from")) ? p.get("from") : null,
      to: isDate(p.get("to")) ? p.get("to") : null,
      before: isDate(p.get("before")) ? p.get("before") : null,
      limit: Number(p.get("limit")) || 100,
    }));
  } catch (e) {
    return serverError(e);
  }
}
