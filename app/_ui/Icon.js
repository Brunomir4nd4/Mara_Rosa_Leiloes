// Ícones do sistema (SVG em linha, herdam a cor do texto). Use no lugar de emojis/símbolos.
const PATHS = {
  x: "M6 6l12 12M18 6 6 18",
  lock: "M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5zM12 15v2",
  check: "m5 12.5 4.5 4.5L19 7",
  info: "M12 11v6M12 7.5v.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  alert: "M12 8v5M12 16.5v.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  arrowRight: "M5 12h14M13 6l6 6-6 6",
  arrowLeft: "M19 12H5M11 6l-6 6 6 6",
  chevLeft: "M15 5l-7 7 7 7",
  db: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zm0 0v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  server: "M3 4h18v6H3zm0 10h18v6H3zM7 7h.01M7 17h.01",
  chevRight: "M9 5l7 7-7 7",
  play: "M8 5.5v13l11-6.5z",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  camera: "M4 7h3l2-3h6l2 3h3v13H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  file: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6",
  clip: "M20 11.5 12.6 19a5 5 0 0 1-7.1-7.1L13 4.4a3.3 3.3 0 0 1 4.7 4.7l-7.5 7.4a1.7 1.7 0 0 1-2.4-2.4l6.9-6.8",
};
const FILLED = new Set(["play", "spark"]);

export default function Icon({ name, size = 18, className = "", title }) {
  const filled = FILLED.has(name);
  return (
    <svg className={`ico ico-${name} ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden={title ? undefined : "true"} role={title ? "img" : undefined}
      fill={filled ? "currentColor" : "none"} stroke={filled ? "none" : "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {title && <title>{title}</title>}
      <path d={PATHS[name]} />
    </svg>
  );
}
