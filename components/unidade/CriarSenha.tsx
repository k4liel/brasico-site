"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { erroDoBanco } from "@/lib/erroDoBanco";
import { forcaDaSenha } from "@/lib/unidade/acessos";
import { CampoSenha, conectar, focar, lembrarUsuario, Pe, Quadro, type Fase } from "./entrada";

// A pessoa cria a própria senha pelo link que recebeu (código de uso único, 3 dias; supabase/franquia_senha.sql) e já entra.
// O banco só confere o código na hora de gravar: link vencido aparece depois da senha escrita.
export default function CriarSenha({ codigo, volta, paraLogin }: { codigo: string; volta: string; paraLogin: (aviso?: string) => void }) {
  const [senha, setSenha] = useState("");
  const [outra, setOutra] = useState("");
  const [passo, setPasso] = useState<1 | 2>(1);
  const [ver, setVer] = useState(false);
  const [caps, setCaps] = useState(false);
  const [erro, setErro] = useState("");
  const [fase, setFase] = useState<Fase>("");
  const [vencido, setVencido] = useState(false);
  const [usuario, setUsuario] = useState("");
  const campo1 = useRef<HTMLInputElement>(null);
  const campo2 = useRef<HTMLInputElement>(null);
  const forca = forcaDaSenha(senha);

  const irPara = (p: 1 | 2, marcar = false) => { setPasso(p); focar(p === 1 ? campo1 : campo2, marcar); };
  useEffect(() => { focar(campo1); }, []);
  const falhou = (t: string, p: 1 | 2) => { setErro(t); setFase(""); irPara(p, true); };

  async function gravar(e: FormEvent) {
    e.preventDefault();
    if (fase) return;
    setErro("");
    if (!forca.nivel) return falhou("A senha precisa ter 10 ou mais caracteres.", 1);
    if (passo === 1 && senha !== outra) return irPara(2); // iguais: o gerenciador de senhas já preencheu as duas
    if (senha !== outra) return falhou(outra ? "As duas senhas estão diferentes. Escreva de novo." : "Escreva a senha mais uma vez.", 2);
    setPasso(2); setVer(false); setFase("indo");
    const sb = createClient();
    await sb.auth.signOut({ scope: "local" }); // o banco só atende este pedido sem ninguém dentro
    const { data, error } = await sb.rpc("franquia_senha_criar", { p_codigo: codigo, p_senha: senha }).abortSignal(AbortSignal.timeout(20_000));
    if (error?.code === "42501") { setFase(""); return setVencido(true); }
    if (error) return falhou(erroDoBanco(error, "Não deu para gravar agora. Confira a internet e tente de novo."), 2);
    const email = (data as { usuario: string }).usuario, u = email.split("@")[0];
    history.replaceState(null, "", location.pathname + location.search); // o código já não vale
    setUsuario(u);
    if (await conectar(email, senha)) { lembrarUsuario(u); return paraLogin("A sua senha foi criada. Agora entre com ela."); }
    lembrarUsuario(u);
    setFase("entrou");
    setTimeout(() => { location.href = volta; }, 1800); // dá tempo de ler o usuário
  }

  if (vencido) return (
    <Quadro quanto={0.12} fase="" titulo="Link sem validade" sub="Ele serve uma vez só, por 3 dias.">
      <div className="en-fim"><p>Se você já criou a sua senha, é só entrar. Se não, peça um link novo ao responsável pela sua unidade.</p><button type="button" className="en-acao" onClick={() => paraLogin()}>Ir para o login</button></div>
    </Quadro>
  );
  return (
    <Quadro quanto={passo === 1 ? 0.12 + forca.nivel * 0.12 : outra ? 0.85 : 0.6} fase={fase} titulo={fase === "entrou" ? "Tudo certo" : "Crie a sua senha"}
      sub={fase === "entrou" ? <>Seu usuário é <b>{usuario}</b></> : passo === 1 ? "Só você vai saber qual é" : "Agora escreva de novo"}
      ajuda={fase ? undefined : <>Já tem senha? <button type="button" className="en-liga" onClick={() => paraLogin()}>Entrar</button></>}>
      <form method="post" onSubmit={gravar} noValidate>
        <input className="en-oculto" name="username" autoComplete="username" value={usuario} readOnly tabIndex={-1} aria-hidden="true" />{/* para o gerenciador guardar a senha com o usuário */}
        <div className="en-janela"><div className="en-fita" data-passo={passo}>
          <CampoSenha campo={campo1} rotulo="Senha nova" nome="new-password" ativo={passo === 1} valor={senha} mudar={setSenha} ver={ver} trocarVer={() => setVer((v) => !v)} caps={setCaps} nova />
          <CampoSenha campo={campo2} rotulo="A mesma senha" nome="new-password-2" ativo={passo === 2} valor={outra} mudar={setOutra} ver={ver} trocarVer={() => setVer((v) => !v)} caps={setCaps} nova />
        </div></div>
        <div className="en-meio">{passo === 1 ? <p className="en-forca" data-n={forca.nivel} role="status"><span aria-hidden="true"><i /><i /><i /></span>{forca.texto}</p>
          : !fase && <button type="button" className="en-troca" onClick={() => { setErro(""); setOutra(""); irPara(1); }}><span>Mudar a senha</span></button>}</div>
        <Pe caps={caps} erro={erro} parado={!!fase} rotulo={fase ? "Gravando" : passo === 1 ? "Continuar" : "Gravar e entrar"} />
      </form>
    </Quadro>
  );
}
