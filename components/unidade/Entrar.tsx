"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { codigoDoEndereco } from "@/lib/unidade/acessos";
import CriarSenha from "./CriarSenha";
import { CampoSenha, conectar, focar, lerUsuario, Pe, Pontos, Quadro, type Fase } from "./entrada";
import { IC, Icone } from "./ui";

// Em aparelho lento o login aparecia antes de virar "Crie a sua senha": com o link, o formulário espera a tela carregar (entrar.css)
const ESPERAR = 'if(location.hash.indexOf("#criar=")===0)document.documentElement.dataset.criar=""';

// Login da franquia (21/12/2026): só o Cicchetti na tela, nada da Brasico. Usuário e senha; quem cria os logins é o administrador
// (Equipe > Acessos), que manda um link: /entrar#criar=<código> abre a tela de criar a senha no mesmo quadro.
export default function Entrar({ volta }: { volta: string }) {
  const [codigo, setCodigo] = useState<string | null>(null);
  const [aviso, setAviso] = useState("");
  useEffect(() => {
    const ler = () => { setCodigo(codigoDoEndereco(location.hash)); delete document.documentElement.dataset.criar; };
    ler();
    addEventListener("hashchange", ler); // o link aberto numa aba que já estava no login
    return () => removeEventListener("hashchange", ler);
  }, []);
  const paraLogin = (a = "") => { history.replaceState(null, "", location.pathname + location.search); setAviso(a); setCodigo(null); };
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: ESPERAR }} />
      {codigo === null ? <Login volta={volta} aviso={aviso} /> : <CriarSenha key={codigo} codigo={codigo} volta={volta} paraLogin={paraLogin} />}
    </>
  );
}

// Os dois campos ficam sempre no formulário, para o gerenciador de senhas do aparelho preencher; quem já entrou neste aparelho cai direto na senha.
function Login({ volta, aviso }: { volta: string; aviso: string }) {
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [passo, setPasso] = useState<1 | 2>(1);
  const [ver, setVer] = useState(false);
  const [caps, setCaps] = useState(false);
  const [erro, setErro] = useState("");
  const [fase, setFase] = useState<Fase>("");
  const [pronto, setPronto] = useState(false); // antes de a tela carregar, o botão não envia nada
  const campoSenha = useRef<HTMLInputElement>(null);
  const campoUsuario = useRef<HTMLInputElement>(null);

  const irPara = (p: 1 | 2, marcar = false) => { setPasso(p); focar(p === 1 ? campoUsuario : campoSenha, marcar); };
  useEffect(() => {
    // o aparelho pode ter preenchido os campos antes de a tela carregar: fica o que está lá
    const u = campoUsuario.current?.value || lerUsuario();
    if (u) setUsuario(u);
    if (campoSenha.current?.value) setSenha(campoSenha.current.value);
    irPara(u ? 2 : 1);
    setPronto(true);
  }, []);

  const falhou = (t: string, p: 1 | 2 = 2) => { setErro(t); setFase(""); irPara(p, p === 2); };
  async function entrar(e: FormEvent) {
    e.preventDefault();
    if (fase) return;
    setErro("");
    // o navegador pode ter preenchido sem avisar a tela
    const u = (campoUsuario.current?.value ?? usuario).trim(), s = campoSenha.current?.value ?? senha;
    if (!u) return falhou("Escreva o seu usuário.", 1);
    if (!s) return passo === 1 ? irPara(2) : falhou("Escreva a sua senha.");
    setPasso(2); setFase("indo");
    const deuErrado = await conectar(u, s);
    if (deuErrado) return falhou(deuErrado);
    setFase("entrou");
    setTimeout(() => { location.href = volta; }, 450);
  }

  return (
    <Quadro quanto={passo === 1 ? (usuario ? 0.35 : 0.12) : senha ? 0.85 : 0.5} fase={fase} titulo={fase === "entrou" ? "Tudo certo" : "Cicchetti"} sub={fase === "entrou" ? "Abrindo a sua unidade" : "Gestão da unidade"}
      ajuda="Esqueceu a senha? Peça ao responsável pela sua unidade.">
      <form method="post" onSubmit={entrar} noValidate>{/* post: a senha nunca vai para o endereço */}
        {aviso && !erro && <p className="en-aviso" role="status">{aviso}</p>}
        <div className="en-janela"><div className="en-fita" data-passo={passo}>
          <div className="en-campo" aria-hidden={passo !== 1}>
            <Icone d={IC.pessoa} />
            <label>Usuário<input ref={campoUsuario} value={usuario} onChange={(e) => setUsuario(e.target.value)} name="username" tabIndex={passo === 1 ? 0 : -1} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" /></label>
          </div>
          <CampoSenha campo={campoSenha} rotulo="Senha" nome="password" ativo={passo === 2} valor={senha} mudar={setSenha} ver={ver} trocarVer={() => setVer((v) => !v)} caps={setCaps} />
        </div></div>
        <div className="en-meio">{passo === 2 && !fase ? <button type="button" className="en-troca" onClick={() => { setErro(""); irPara(1); }}><b>{usuario.trim() || "Usuário"}</b><span>Trocar</span></button> : <Pontos passo={passo} />}</div>
        <Pe caps={caps} erro={erro} parado={!!fase || !pronto} rotulo={fase ? "Entrando" : passo === 1 ? "Continuar" : "Entrar"} />
      </form>
    </Quadro>
  );
}
