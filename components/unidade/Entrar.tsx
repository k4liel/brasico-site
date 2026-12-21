"use client";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { paraEmail, traduzErro } from "@/lib/entrada";

// Login da franquia (21/12/2026): só o Cicchetti na tela, nada da Brasico. Usuário e senha; quem cria os logins é o administrador.
const LEMBRAR = "cicchetti-ultimo-usuario";

export default function Entrar({ volta }: { volta: string }) {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [ver, setVer] = useState(false);
  const [caps, setCaps] = useState(false);
  const [erro, setErro] = useState("");
  const [indo, setIndo] = useState(false);
  const campoSenha = useRef<HTMLInputElement>(null);
  const campoUsuario = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let u = "";
    try { u = localStorage.getItem(LEMBRAR) ?? ""; } catch {}
    if (u) setUsuario(u);
    (u ? campoSenha : campoUsuario).current?.focus();
  }, []);

  const falhou = (t: string) => { setErro(t); setIndo(false); setTimeout(() => campoSenha.current?.select()); };
  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (indo) return;
    if (!usuario.trim() || !senha) return falhou("Preencha o usuário e a senha.");
    setIndo(true); setErro("");
    const sb = createClient();
    const { error } = await sb.auth.signInWithPassword({ email: paraEmail(usuario), password: senha });
    if (error) return falhou(traduzErro(error.message));
    const { data: casas, error: e2 } = await sb.rpc("unidades_minhas");
    if (e2 || !(casas as string[] | null)?.length) {
      await sb.auth.signOut({ scope: "local" });
      return falhou(e2 ? "Não deu para entrar agora. Tente de novo em instantes." : "Este usuário ainda não está ligado a nenhuma casa. Fale com o responsável pela sua unidade.");
    }
    try { localStorage.setItem(LEMBRAR, usuario.trim()); } catch {}
    location.href = volta;
  }
  const verCaps = (e: KeyboardEvent) => setCaps(e.getModifierState?.("CapsLock") ?? false);

  return (
    <main className="en">
      <div className="en-c">
        <span className="en-selo" role="img" aria-label="Selo do Cicchetti" />
        <h1>Cicchetti</h1>
        <p className="en-sub">Gestão da unidade</p>
        <form onSubmit={entrar} noValidate>
          <label>Usuário
            <input ref={campoUsuario} value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" />
          </label>
          <div className="en-campo">
            <label htmlFor="en-senha">Senha</label>
            <span className="en-senha">
              <input id="en-senha" ref={campoSenha} type={ver ? "text" : "password"} value={senha} onChange={(e) => setSenha(e.target.value)} onKeyUp={verCaps} onBlur={() => setCaps(false)} autoComplete="current-password" enterKeyHint="go" />
              <button type="button" onClick={() => setVer((v) => !v)} aria-pressed={ver} aria-label={ver ? "Esconder a senha" : "Mostrar a senha"}>{ver ? "Esconder" : "Mostrar"}</button>
            </span>
          </div>
          {caps && <p className="en-dica">A tecla Caps Lock está ligada.</p>}
          {erro && <p className="en-erro" role="alert">{erro}</p>}
          <button className="en-ir" disabled={indo}>{indo ? "Entrando…" : "Entrar"}</button>
        </form>
        <p className="en-ajuda">Esqueceu a senha? Peça ao responsável pela sua unidade.</p>
      </div>
    </main>
  );
}
