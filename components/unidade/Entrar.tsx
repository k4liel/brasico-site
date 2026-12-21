"use client";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { DOMINIO_FRANQUIA, paraEmail, traduzErro } from "@/lib/entrada";
import { lerTema, ouvirTema, porTema, type Tema } from "@/lib/tema";
import { IC, Icone } from "./ui";

// Login da franquia (21/12/2026): só o Cicchetti na tela, nada da Brasico. Usuário e senha; quem cria os logins é o administrador.
// Desenho "macio" (vídeo escolhido pelo dono, nas nossas cores): quadro com filete dourado, um campo por vez e o anel dourado em volta
// do selo, que anda com a pessoa, gira enquanto confere e fecha quando entra. Os dois campos ficam sempre no formulário, para
// o gerenciador de senhas do aparelho preencher (com `inert`, o navegador pula o campo); quem já entrou neste aparelho cai direto na senha.
const LEMBRAR = "cicchetti-ultimo-usuario";
const CADEADO = "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3", SETA = "M5 12h14M13 6l6 6-6 6";
const VOLTA = 2 * Math.PI * 60;

export default function Entrar({ volta }: { volta: string }) {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [passo, setPasso] = useState<1 | 2>(1);
  const [ver, setVer] = useState(false);
  const [caps, setCaps] = useState(false);
  const [erro, setErro] = useState("");
  const [fase, setFase] = useState<"" | "indo" | "entrou">("");
  const [tema, setTema] = useState<Tema | null>(null);
  const [pronto, setPronto] = useState(false); // antes de a tela carregar, o botão não envia nada
  const campoSenha = useRef<HTMLInputElement>(null);
  const campoUsuario = useRef<HTMLInputElement>(null);

  const irPara = (p: 1 | 2) => { setPasso(p); setTimeout(() => { (p === 1 ? campoUsuario : campoSenha).current?.focus({ preventScroll: true }); (document.querySelector(".en-erro") ?? document.querySelector(".en-janela"))?.scrollIntoView({ block: "nearest" }); }, 30); };
  useEffect(() => {
    // o aparelho pode ter preenchido os campos antes de a tela carregar: fica o que está lá
    let u = campoUsuario.current?.value ?? "";
    if (!u) try { u = localStorage.getItem(LEMBRAR) ?? ""; } catch {}
    if (u) setUsuario(u);
    if (campoSenha.current?.value) setSenha(campoSenha.current.value);
    irPara(u ? 2 : 1);
    setTema(lerTema());
    setPronto(true);
    return ouvirTema(setTema);
  }, []);

  const falhou = (t: string, p: 1 | 2 = 2) => { setErro(t); setFase(""); irPara(p); setTimeout(() => p === 2 && campoSenha.current?.select(), 60); };
  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (fase) return;
    setErro("");
    // o navegador pode ter preenchido sem avisar a tela
    const u = (campoUsuario.current?.value ?? usuario).trim(), s = campoSenha.current?.value ?? senha;
    if (!u) return falhou("Escreva o seu usuário.", 1);
    if (!s) return passo === 1 ? irPara(2) : falhou("Escreva a sua senha.");
    setPasso(2); setFase("indo");
    const sb = createClient();
    const NAO_DEU = "Não deu para entrar agora. Confira a internet e tente de novo.";
    const r = await Promise.race([sb.auth.signInWithPassword({ email: paraEmail(u, DOMINIO_FRANQUIA), password: s }).catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), 20_000))]);
    if (!r) return falhou(NAO_DEU);
    if (r.error) return falhou(traduzErro(r.error.message));
    const { data: casas, error: e2 } = await sb.rpc("unidades_minhas").abortSignal(AbortSignal.timeout(15_000));
    if (e2 || !(casas as string[] | null)?.length) {
      await sb.auth.signOut({ scope: "local" });
      return falhou(e2 ? NAO_DEU : "Este usuário ainda não está ligado a nenhuma casa. Fale com o responsável pela sua unidade.");
    }
    try { localStorage.setItem(LEMBRAR, u); } catch {}
    setFase("entrou");
    setTimeout(() => { location.href = volta; }, 450);
  }
  const verCaps = (e: KeyboardEvent) => setCaps(e.getModifierState?.("CapsLock") ?? false);
  const quanto = fase === "entrou" ? 1 : fase === "indo" ? 0.28 : passo === 1 ? (usuario ? 0.35 : 0.12) : senha ? 0.85 : 0.5;

  return (
    <main className="en">
      <div className="en-c">
        <div className="en-cartao">
          <button type="button" className="en-tema" aria-label={tema === "dark" ? "Usar o tema claro" : "Usar o tema escuro"} title={tema === "dark" ? "Tema claro" : "Tema escuro"} onClick={() => porTema(tema === "dark" ? "light" : "dark")}><Icone key={tema ?? ""} d={tema === "dark" ? IC.sol : IC.lua} /></button>
          <div className="en-anel" data-fase={fase || undefined}>
            <svg viewBox="0 0 124 124" aria-hidden="true"><circle cx="62" cy="62" r="60" /><circle cx="62" cy="62" r="60" strokeDasharray={`${VOLTA * quanto} ${VOLTA}`} /></svg>
            <span className="en-disco">{fase === "entrou" ? <Icone d={IC.ok} /> : <span className="en-selo" role="img" aria-label="Selo do Cicchetti" />}</span>
          </div>
          <h1>{fase === "entrou" ? "Tudo certo" : "Cicchetti"}</h1>
          <p className="en-sub">{fase === "entrou" ? "Abrindo a sua unidade" : "Gestão da unidade"}</p>
          <form method="post" onSubmit={entrar} noValidate>{/* post: a senha nunca vai para o endereço */}
            <div className="en-janela"><div className="en-fita" data-passo={passo}>
              <div className="en-campo" aria-hidden={passo !== 1}>
                <Icone d={IC.pessoa} />
                <label>Usuário<input ref={campoUsuario} value={usuario} onChange={(e) => setUsuario(e.target.value)} name="username" tabIndex={passo === 1 ? 0 : -1} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" /></label>
              </div>
              <div className="en-campo" aria-hidden={passo !== 2}>
                <Icone d={CADEADO} />
                <label>Senha<input ref={campoSenha} type={ver ? "text" : "password"} value={senha} onChange={(e) => setSenha(e.target.value)} onKeyUp={verCaps} onBlur={() => setCaps(false)} name="password" tabIndex={passo === 2 ? 0 : -1} autoComplete="current-password" enterKeyHint="go" /></label>
                <button type="button" tabIndex={passo === 2 ? 0 : -1} onClick={() => setVer((v) => !v)} aria-pressed={ver} aria-label={ver ? "Esconder a senha" : "Mostrar a senha"}>{ver ? "Esconder" : "Mostrar"}</button>
              </div>
            </div></div>
            <div className="en-meio">{passo === 2 && !fase ? <button type="button" className="en-troca" onClick={() => { setErro(""); irPara(1); }}><b>{usuario.trim() || "Usuário"}</b><span>Trocar</span></button> : <span className="en-pontos" aria-hidden="true"><i data-on={passo === 1 || undefined} /><i data-on={passo === 2 || undefined} /></span>}</div>
            {caps && <p className="en-dica">A tecla Caps Lock está ligada.</p>}
            {erro && <p className="en-erro" role="alert">{erro}</p>}
            <button className="en-ir" disabled={!!fase || !pronto} aria-label={fase ? "Entrando" : passo === 1 ? "Continuar" : "Entrar"}><Icone d={SETA} /></button>
          </form>
        </div>
        <p className="en-ajuda">Esqueceu a senha? Peça ao responsável pela sua unidade.</p>
      </div>
    </main>
  );
}
