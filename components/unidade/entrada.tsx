"use client";
import { useEffect, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { createClient } from "@/lib/supabase/client";
import { DOMINIO_FRANQUIA, paraEmail, traduzErro } from "@/lib/entrada";
import { lerTema, ouvirTema, porTema, type Tema } from "@/lib/tema";
import { IC, Icone } from "./ui";

// O que o login (Entrar.tsx) e a tela de criar a senha (CriarSenha.tsx) têm em comum: o quadro com o selo e o anel, o campo de senha e a entrada.
// Desenho "macio" (vídeo escolhido pelo dono, nas nossas cores): quadro com filete dourado, um campo por vez e o anel dourado em volta
// do selo, que anda com a pessoa, gira enquanto confere e fecha quando entra.
const LEMBRAR = "cicchetti-ultimo-usuario";
const CADEADO = "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3", SETA = "M5 12h14M13 6l6 6-6 6";
const VOLTA = 2 * Math.PI * 60;
export type Fase = "" | "indo" | "entrou";

export const lerUsuario = () => { try { return localStorage.getItem(LEMBRAR) ?? ""; } catch { return ""; } };
export const lembrarUsuario = (u: string) => { try { localStorage.setItem(LEMBRAR, u); } catch {} };
/** Leva o cursor ao campo e deixa à vista o erro, se houver, ou o campo. */
export const focar = (campo: { current: HTMLInputElement | null }, marcar = false) => setTimeout(() => {
  campo.current?.focus({ preventScroll: true });
  if (marcar) campo.current?.select();
  (document.querySelector(".en-erro") ?? document.querySelector(".en-janela"))?.scrollIntoView({ block: "nearest" });
}, 30);

/** Entra com usuário e senha e confere se a pessoa tem casa. Devolve o que deu errado, ou nada. */
export async function conectar(usuario: string, senha: string): Promise<string | undefined> {
  const sb = createClient();
  const NAO_DEU = "Não deu para entrar agora. Confira a internet e tente de novo.";
  const r = await Promise.race([sb.auth.signInWithPassword({ email: paraEmail(usuario, DOMINIO_FRANQUIA), password: senha }).catch(() => null), new Promise<null>((ok) => setTimeout(() => ok(null), 20_000))]);
  if (!r) return NAO_DEU;
  if (r.error) return traduzErro(r.error.message);
  const { data: casas, error } = await sb.rpc("unidades_minhas").abortSignal(AbortSignal.timeout(15_000));
  if (error || !(casas as string[] | null)?.length) {
    await sb.auth.signOut({ scope: "local" });
    return error ? NAO_DEU : "Este usuário ainda não está ligado a nenhuma casa. Fale com o responsável pela sua unidade.";
  }
  lembrarUsuario(usuario);
}

export function Quadro({ quanto, fase, titulo, sub, ajuda, children }: { quanto: number; fase: Fase; titulo: string; sub: ReactNode; ajuda?: ReactNode; children?: ReactNode }) {
  const [tema, setTema] = useState<Tema | null>(null);
  useEffect(() => { setTema(lerTema()); return ouvirTema(setTema); }, []);
  const outro = tema === "dark" ? "claro" : "escuro";
  return (
    <main className="en">
      <div className="en-c">
        <div className="en-cartao">
          <button type="button" className="en-tema" aria-label={`Usar o tema ${outro}`} title={`Tema ${outro}`} onClick={() => porTema(tema === "dark" ? "light" : "dark")}><Icone key={tema ?? ""} d={tema === "dark" ? IC.sol : IC.lua} /></button>
          <div className="en-anel" data-fase={fase || undefined}>
            <svg viewBox="0 0 124 124" aria-hidden="true"><circle cx="62" cy="62" r="60" /><circle cx="62" cy="62" r="60" strokeDasharray={`${VOLTA * (fase === "entrou" ? 1 : fase === "indo" ? 0.28 : quanto)} ${VOLTA}`} /></svg>
            <span className="en-disco">{fase === "entrou" ? <Icone d={IC.ok} /> : <span className="en-selo" role="img" aria-label="Selo do Cicchetti" />}</span>
          </div>
          <h1>{titulo}</h1>
          <p className="en-sub">{sub}</p>
          {children}
        </div>
        {ajuda && <p className="en-ajuda">{ajuda}</p>}
      </div>
    </main>
  );
}

/** Campo de senha com Mostrar. `ativo` = o que está à vista na fita: o outro fica no formulário, para o gerenciador de senhas (com `inert`, o navegador pula o campo). */
export function CampoSenha({ campo, rotulo, nome, ativo, valor, mudar, ver, trocarVer, caps, nova }: { campo: Ref<HTMLInputElement>; rotulo: string; nome: string; ativo: boolean; valor: string; mudar: (v: string) => void; ver: boolean; trocarVer: () => void; caps: (ligado: boolean) => void; nova?: boolean }) {
  const tab = ativo ? 0 : -1;
  return (
    <div className="en-campo" aria-hidden={!ativo}>
      <Icone d={CADEADO} />
      <label>{rotulo}<input ref={campo} type={ver ? "text" : "password"} value={valor} onChange={(e) => mudar(e.target.value)} onKeyUp={(e: KeyboardEvent) => caps(e.getModifierState?.("CapsLock") ?? false)} onBlur={() => caps(false)} name={nome} tabIndex={tab}
        autoComplete={nova ? "new-password" : "current-password"} maxLength={nova ? 72 : undefined} autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go" /></label>
      <button type="button" tabIndex={tab} onClick={trocarVer} aria-pressed={ver} aria-label={ver ? "Esconder a senha" : "Mostrar a senha"}>{ver ? "Esconder" : "Mostrar"}</button>
    </div>
  );
}

/** Embaixo da fita: Caps Lock, o erro e a seta. */
export const Pe = ({ caps, erro, parado, rotulo }: { caps: boolean; erro: string; parado: boolean; rotulo: string }) => (
  <>
    {caps && <p className="en-dica">A tecla Caps Lock está ligada.</p>}
    {erro && <p className="en-erro" role="alert">{erro}</p>}
    <button className="en-ir" disabled={parado} aria-label={rotulo}><Icone d={SETA} /></button>
  </>
);
export const Pontos = ({ passo }: { passo: 1 | 2 }) => <span className="en-pontos" aria-hidden="true"><i data-on={passo === 1 || undefined} /><i data-on={passo === 2 || undefined} /></span>;
