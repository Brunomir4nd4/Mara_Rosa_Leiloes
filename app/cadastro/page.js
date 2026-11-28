"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatCpf } from "../../lib/cpf";
import { maskPhone } from "../../lib/phone";
import { PASSWORD_MIN, signupErrors } from "../../lib/signup";
import PageTheme from "../_ui/PageTheme";
import LoginLogo from "../login/LoginLogo";

// Cadastro público: quem se cadastra aqui é sempre CLIENTE (comprador). Acessa o catálogo, não o painel.

const IconGrid = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" /></svg>
);
const IconLock = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zm2 0h6V8a3 3 0 0 0-6 0z" /></svg>
);
const IconUser = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm0 2c-4.4 0-8 2.2-8 5v2h16v-2c0-2.8-3.6-5-8-5z" /></svg>
);
const IconId = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm5 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM4.5 16.5h7c0-1.9-1.6-3-3.5-3s-3.5 1.1-3.5 3zM14 9v1.6h5V9zm0 3.4V14h5v-1.6z" /></svg>
);
const IconPhone = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
);
const IconMail = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm1 2.3V17h16V7.3l-8 5.2zM5.6 7l6.4 4.2L18.4 7z" /></svg>
);

const EMPTY = { name: "", cpf: "", phone: "", email: "", password: "", confirm: "", consent: false };
const ORDER = ["name", "cpf", "phone", "email", "password", "confirm", "consent"];
const HAS_HINT = new Set(["cpf", "phone", "password", "confirm"]);
const FIELD_ID = { name: "cad-name", cpf: "cad-cpf", phone: "cad-phone", email: "cad-email", password: "cad-pw", confirm: "cad-pw2", consent: "cad-consent" };

export default function CadastroPage() {
  const router = useRouter();
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [serverFields, setServerFields] = useState({});
  const [formError, setFormError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(null); // primeiro nome depois de criar a conta

  // erro do servidor (ex.: CPF já cadastrado) vale até a pessoa mexer naquele campo
  const errors = { ...signupErrors(form), ...serverFields };
  const show = (k) => Boolean((submitted || touched[k]) && errors[k]);
  const touch = (k) => setTouched((t) => (t[k] ? t : { ...t, [k]: true }));
  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setFormError("");
    setServerFields((s) => { if (!(k in s)) return s; const n = { ...s }; delete n[k]; return n; });
  };

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    const first = ORDER.find((k) => errors[k]);
    if (first) {
      document.getElementById(FIELD_ID[first])?.focus();
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name, cpf: form.cpf.replace(/\D/g, ""), phone: form.phone.replace(/\D/g, ""),
          email: form.email, password: form.password, confirm: form.confirm, consent: form.consent,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.fields && Object.keys(data.fields).length) {
          setServerFields(data.fields);
          const k = ORDER.find((x) => data.fields[x]);
          if (k) document.getElementById(FIELD_ID[k])?.focus();
        } else {
          setFormError(data.error || "Não foi possível criar a conta. Tente de novo.");
        }
        return;
      }
      setDone(data.name?.split(" ")[0] || "");
      router.replace(data.next || "/catalogo");
      router.refresh();
    } catch {
      setFormError("Sem conexão com o servidor. Verifique a internet e tente de novo.");
    } finally {
      setLoading(false);
    }
  }

  const errCount = submitted ? ORDER.filter((k) => errors[k]).length : 0;
  const field = (k) => ({
    "aria-invalid": show(k) ? "true" : "false",
    "aria-describedby": show(k) ? `${FIELD_ID[k]}-err` : HAS_HINT.has(k) ? `${FIELD_ID[k]}-hint` : undefined,
    onBlur: () => touch(k),
  });
  const err = (k) => (show(k) ? <p className="cad-ferr" id={`${FIELD_ID[k]}-err`} role="alert">{errors[k]}</p> : null);

  return (
    <main className="page cad-page">
      <div className="hero">
        <div className="stripe" aria-hidden="true" />
        <div className="gap" aria-hidden="true" />
        <section className="left">
          <LoginLogo />
        </section>
      </div>
      <section className="right">
        <div className="login-box cad-box">
          <div className="lbox-top"><PageTheme placement="inline" /></div>
          <nav className="ltabs" aria-label="Escolha a área">
            <a href="/catalogo" className="ltab"><IconGrid /><span>Catálogo<span className="long"> de lotes</span></span></a>
            <a href="/login" className="ltab"><IconLock /> Entrar</a>
          </nav>

          <form onSubmit={handleSubmit} noValidate className="login-form cad-form">
            <h1>Crie sua conta</h1>
            <p className="sub">Cadastro para compradores. Leva 1 minuto e você acompanha os lotes dos próximos leilões.</p>

            {errCount > 0 && (
              <div className="cad-sum" role="alert">
                <span aria-hidden="true">!</span>
                Revise {errCount === 1 ? "1 campo" : `${errCount} campos`} destacado{errCount === 1 ? "" : "s"} abaixo.
              </div>
            )}

            <div className="lfld">
              <label htmlFor="cad-name">Nome completo</label>
              <div className="field">
                <span className="ico"><IconUser /></span>
                <input id="cad-name" name="name" autoComplete="name" autoCapitalize="words" maxLength={80} placeholder="Como no seu documento"
                  value={form.name} onChange={(e) => set("name", e.target.value)} {...field("name")} />
              </div>
              {err("name")}
            </div>

            <div className="cad-row">
              <div className="lfld">
                <label htmlFor="cad-cpf">CPF</label>
                <div className="field">
                  <span className="ico"><IconId /></span>
                  <input id="cad-cpf" name="cpf" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" maxLength={14}
                    value={form.cpf} onChange={(e) => set("cpf", formatCpf(e.target.value))} {...field("cpf")} />
                </div>
                {show("cpf") ? err("cpf") : <p className="cad-hint" id="cad-cpf-hint">Você vai usar o CPF para entrar.</p>}
              </div>

              <div className="lfld">
                <label htmlFor="cad-phone">Telefone / WhatsApp</label>
                <div className="field">
                  <span className="ico"><IconPhone /></span>
                  <input id="cad-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(62) 99999-9999" maxLength={15}
                    value={form.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} {...field("phone")} />
                </div>
                {show("phone") ? err("phone") : <p className="cad-hint" id="cad-phone-hint">Com DDD. É por aqui que a equipe fala com você.</p>}
              </div>
            </div>

            <div className="lfld">
              <label htmlFor="cad-email">E-mail <span className="cad-opt">(opcional)</span></label>
              <div className="field">
                <span className="ico"><IconMail /></span>
                <input id="cad-email" name="email" type="email" inputMode="email" autoComplete="email" maxLength={120} placeholder="voce@exemplo.com"
                  value={form.email} onChange={(e) => set("email", e.target.value)} {...field("email")} />
              </div>
              {err("email")}
            </div>

            <div className="cad-row cad-pw">
              <div className="lfld">
                <label htmlFor="cad-pw">Senha</label>
                <div className="field">
                  <span className="ico"><IconLock /></span>
                  <input id="cad-pw" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" maxLength={200}
                    placeholder={`Mínimo de ${PASSWORD_MIN} caracteres`}
                    value={form.password} onChange={(e) => set("password", e.target.value)} {...field("password")} />
                  <button type="button" className="reveal" onClick={() => setShowPassword((v) => !v)}
                    aria-pressed={showPassword} aria-label={showPassword ? "Ocultar senhas" : "Mostrar senhas"}>
                    {showPassword ? "Ocultar" : "Mostrar"}
                  </button>
                </div>
                {show("password") ? err("password") : (
                  <p className="cad-hint" id="cad-pw-hint">
                    {form.password && form.password.length < PASSWORD_MIN ? `Faltam ${PASSWORD_MIN - form.password.length} caracteres.` : `Pelo menos ${PASSWORD_MIN} caracteres.`}
                  </p>
                )}
              </div>

              <div className="lfld">
                <label htmlFor="cad-pw2">Confirmar senha</label>
                <div className="field">
                  <span className="ico"><IconLock /></span>
                  <input id="cad-pw2" name="confirm" type={showPassword ? "text" : "password"} autoComplete="new-password" maxLength={200}
                    placeholder="Digite a senha de novo"
                    value={form.confirm} onChange={(e) => set("confirm", e.target.value)} {...field("confirm")} />
                </div>
                {show("confirm") ? err("confirm") : <p className="cad-hint" id="cad-pw2-hint">{form.confirm && form.confirm === form.password ? "As senhas conferem." : " "}</p>}
              </div>
            </div>

            <div className={`cad-consent${show("consent") ? " invalid" : ""}`}>
              <input id="cad-consent" type="checkbox" checked={form.consent}
                onChange={(e) => { set("consent", e.target.checked); touch("consent"); }}
                aria-invalid={show("consent") ? "true" : "false"} aria-describedby={show("consent") ? "cad-consent-err" : undefined} />
              <label htmlFor="cad-consent">
                Concordo que a Mara Rosa Leilões use meus dados para contato sobre leilões.
                <small>Seus dados ficam guardados com segurança e não são compartilhados com terceiros (LGPD).</small>
              </label>
            </div>
            {err("consent")}

            <div className="err" role="alert">{formError}</div>
            <button type="submit" className="submit" disabled={loading || done !== null}>
              <span>{loading ? "Criando sua conta…" : "Criar minha conta"}</span>
            </button>
            {done !== null && <div className="ok" role="status">Conta criada{done ? `, ${done}` : ""}! Abrindo o catálogo…</div>}

            <p className="cad-alt">Já tem conta? <a href="/login">Entrar com CPF e senha</a></p>
            <p className="cad-staff">Cadastro exclusivo para compradores. Equipe e criadores recebem o acesso da administração.</p>
          </form>
        </div>
      </section>
    </main>
  );
}
