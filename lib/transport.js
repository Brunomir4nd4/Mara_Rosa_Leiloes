// Transporte (caminhão): motorista, modelo e placa. Usado no desembarque e na retirada.

// Placa: padrão antigo (ABC-1234) ou Mercosul (ABC1D23). Guarda em maiúsculas.
export function maskPlate(value) {
  const s = String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
  // padrão antigo com 4 números no fim ganha o hífen (ABC-1234); Mercosul fica sem hífen
  return /^[A-Z]{3}\d{4}$/.test(s) ? `${s.slice(0, 3)}-${s.slice(3)}` : s;
}

export function isValidPlate(value) {
  const s = String(value ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(s);
}

export const TRANSPORT_EMPTY = { driver: "", truckModel: "", plate: "" };

// Devolve { campo: mensagem } — vazio quando está tudo certo
export function transportErrors(t) {
  const e = {};
  const driver = String(t.driver ?? "").trim();
  const model = String(t.truckModel ?? "").trim();
  if (driver.length < 3) e.driver = "Informe o nome do motorista.";
  else if (driver.length > 80) e.driver = "Nome muito longo (máx. 80 caracteres).";
  if (model.length < 2) e.truckModel = "Informe o modelo do caminhão.";
  else if (model.length > 60) e.truckModel = "Modelo muito longo (máx. 60 caracteres).";
  if (!t.plate) e.plate = "Informe a placa do caminhão.";
  else if (!isValidPlate(t.plate)) e.plate = "Placa inválida. Ex.: ABC-1234 ou ABC1D23.";
  return e;
}

export function normalizeTransport(t) {
  return { driver: String(t.driver).trim(), truckModel: String(t.truckModel).trim(), plate: maskPlate(t.plate) };
}

// GTA (Guia de Trânsito Animal): número obrigatório em cada viagem (desembarque e retirada).
// Guardado sem espaços nas pontas e em maiúsculas. Aceita letras, números, espaço e . - /
export const GTA_MIN = 4;
export const GTA_MAX = 30;

export function normalizeGta(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").toUpperCase();
}

// Mensagem de erro do número da GTA ("" quando está certo)
export function gtaError(value) {
  const s = normalizeGta(value);
  if (!s) return "Informe o número da GTA.";
  if (!/^[A-Z0-9 ./-]+$/.test(s)) return "Use só letras, números, espaço e . - /";
  if (s.length < GTA_MIN) return `Número da GTA muito curto (mín. ${GTA_MIN} caracteres).`;
  if (s.length > GTA_MAX) return `Número da GTA muito longo (máx. ${GTA_MAX} caracteres).`;
  return "";
}

// Anexo da GTA (opcional): PDF ou foto, até 10 MB
export const GTA_FILE_TYPES = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
export const GTA_MAX_BYTES = 10 * 1024 * 1024;
