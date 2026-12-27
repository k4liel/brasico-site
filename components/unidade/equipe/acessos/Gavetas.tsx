"use client";
import { useEffect, useRef, useState } from "react";
import { linkDaSenha, siteDaFranquia, sugerirUsuario, textoDoConvite, TIPOS, USUARIO_OK, type Acesso, type TipoAcesso } from "@/lib/unidade/acessos";
import { CASAS_DA_AREA } from "@/lib/unidade/mapa";
import { useArea } from "../../contexto";
import { useGravar } from "../../estoque/gravar";
import { Gaveta } from "../../ui";
import { diaDe, situacao } from "./situacao";

const aVista = (e: HTMLElement | null) => { e?.scrollIntoView({ block: "nearest" }); }; // a gaveta é comprida: o erro não pode ficar fora da tela
type Convite = { nome: string; usuario: string; codigo: string; novo: boolean };

function OQueFaz({ valor, mudar }: { valor: string; mudar: (t: TipoAcesso) => void }) {
  return (
    <fieldset><legend>O que a pessoa faz</legend>{TIPOS.map((t) => (
      <label key={t.id} className="un-opc"><input type="radio" name="tipo" checked={valor === t.id} onChange={() => mudar(t.id)} /><span><b>{t.nome}</b><small>{t.ve}</small></span></label>
    ))}</fieldset>
  );
}

/** O link de uso único. O código só existe aqui: o banco guarda só a conferência dele. */
function Link({ c, fechar }: { c: Convite; fechar: () => void }) {
  const { casa } = useArea();
  const campo = useRef<HTMLInputElement>(null);
  const [copia, setCopia] = useState<"" | "ok" | "nao">("");
  const site = siteDaFranquia(location), link = linkDaSenha(site, c.codigo);
  const { nome, cidade } = CASAS_DA_AREA[casa];
  const texto = textoDoConvite({ ...c, casa: `${nome} ${cidade}`, site, link });
  const copiar = async () => {
    const certo = await navigator.clipboard.writeText(link).then(() => true, () => false);
    if (!certo) campo.current?.select();
    setCopia(certo ? "ok" : "nao");
  };
  return (
    <div className="un-form">
      <p>Mande este link para {c.nome}. Com ele a pessoa cria a senha e já entra. Vale 3 dias e só uma vez.</p>
      <label>Link<input ref={campo} value={link} readOnly onFocus={(e) => e.target.select()} /></label>
      <p className="un-ac-usuario">Usuário <b>{c.usuario}</b></p>
      <div className="un-botoes">
        <a className="un-bt p" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer">Mandar no WhatsApp</a>
        <button type="button" className="un-bt" onClick={copiar}>{copia === "ok" ? "Copiado" : "Copiar o link"}</button>
      </div>
      {copia === "nao" && <p className="un-nota" role="status">O aparelho não deixou copiar. O link está marcado: segure o dedo nele e copie.</p>}
      <p className="un-nota">O link só aparece agora. Se ele se perder, gere outro tocando no nome da pessoa.</p>
      <button type="button" className="un-bt un-largo" onClick={fechar}>Pronto</button>
    </div>
  );
}

export function NovoAcesso({ usados, mudou, fechar }: { usados: string[]; mudou: () => void; fechar: () => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const [nome, setNome] = useState("");
  const [escrito, setEscrito] = useState<string | null>(null); // nulo = vale a sugestão
  const [tipo, setTipo] = useState<TipoAcesso | "">("");
  const [convite, setConvite] = useState<Convite | null>(null);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { const t = setTimeout(() => campo.current?.focus(), 60); return () => clearTimeout(t); }, []); // depois que a gaveta abre: ela põe o foco no Fechar
  const usuario = escrito ?? sugerirUsuario(nome, usados);
  const recado = !usuario ? "É com ele que a pessoa entra." : usados.includes(usuario) ? "Já existe. Escolha outro." : !USUARIO_OK.test(usuario) ? "Só letras sem acento, números, ponto ou traço, com 2 ou mais." : "É com ele que a pessoa entra.";
  const falta = nome.trim().length < 2 || !tipo || !USUARIO_OK.test(usuario) || usados.includes(usuario);
  const criar = async () => {
    const r = await g.gravar<{ codigo: string; usuario: string }>("unidade_acesso_criar", { p_unidade: casa, p_nome: nome.trim(), p_usuario: usuario, p_tipo: tipo });
    if (r) setConvite({ nome: nome.trim(), usuario: r.ok.usuario, codigo: r.ok.codigo, novo: true });
    mudou(); // mesmo com erro: se só a resposta se perdeu, a pessoa já está na lista
  };
  return (
    <Gaveta titulo={convite ? "Acesso criado" : "Novo acesso"} sub={convite?.nome} fechar={fechar}>
      {convite ? <Link c={convite} fechar={fechar} /> : (
        <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (!falta && !g.indo) criar(); }}>
          <label>Nome da pessoa<input ref={campo} value={nome} onChange={(e) => setNome(e.target.value)} maxLength={60} autoComplete="off" autoCapitalize="words" /></label>
          <label>Usuário<input value={usuario} onChange={(e) => setEscrito(e.target.value.trim().toLowerCase() || null)} maxLength={40} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} /><small role="status">{recado}</small></label>
          <OQueFaz valor={tipo} mudar={setTipo} />
          {g.erro && <p ref={aVista} className="un-erro" role="alert">{g.erro}</p>}
          <button className="un-bt p un-largo" disabled={falta || g.indo}>{g.indo ? "Criando…" : "Criar e gerar o link"}</button>
        </form>
      )}
    </Gaveta>
  );
}

export function UmAcesso({ a, mudou, fechar }: { a: Acesso; mudou: () => void; fechar: () => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const [tipo, setTipo] = useState<string>(a.tipo);
  const [tirar, setTirar] = useState(false);
  const [convite, setConvite] = useState<Convite | null>(null);
  const cortado = a.tipo === "cortado", temSenha = a.senha || !!a.entrou_em;
  const mudar = async (p_tipo: string) => { const r = await g.gravar("unidade_acesso_papel", { p_unidade: casa, p_user: a.user_id, p_tipo }); if (r) mudou(); return !!r; };
  const gerar = async () => {
    const r = await g.gravar<{ codigo: string }>("unidade_acesso_codigo", { p_unidade: casa, p_user: a.user_id });
    if (r) { setConvite({ nome: a.nome, usuario: a.usuario, codigo: r.ok.codigo, novo: !temSenha }); mudou(); }
  };
  // quem nunca criou a senha precisa de um link para voltar
  const gravar = async () => { if (await mudar(tipo)) { if (cortado && !temSenha) await gerar(); else fechar(); } };
  return (
    <Gaveta titulo={convite ? "Link novo" : a.nome} sub={convite ? a.nome : `${a.usuario} · ${situacao(a).texto}`} fechar={fechar}>
      {convite ? <Link c={convite} fechar={fechar} /> : (
        <form className="un-form" onSubmit={(e) => { e.preventDefault(); if (tipo !== a.tipo && !g.indo) gravar(); }}>
          {a.ate && !cortado && <p className="un-aviso">Este acesso termina sozinho em {diaDe(a.ate)}.</p>}
          {!cortado && <section><h3>{temSenha ? "Esqueceu a senha?" : "Link para criar a senha"}</h3>
            <p className="un-nota">{temSenha ? "Gere um link para a pessoa criar outra. A senha de hoje vale até ela trocar." : a.link_ate ? `O link enviado vale até ${diaDe(a.link_ate)}. Se gerar outro, o anterior deixa de valer.` : "O link enviado venceu. Gere outro e mande de novo."}</p>
            <button type="button" className="un-bt" disabled={g.indo} onClick={gerar}>Gerar link novo</button></section>}
          <OQueFaz valor={tipo} mudar={setTipo} />
          {(cortado || tipo !== a.tipo) && <button className="un-bt p un-largo" disabled={g.indo || tipo === a.tipo}>{g.indo ? "Gravando…" : cortado ? "Devolver o acesso" : "Gravar"}</button>}
          {cortado && <p className="un-nota">{temSenha ? "A pessoa volta a entrar com a senha que já tinha." : "Ao devolver, sai um link novo para a pessoa criar a senha."}</p>}
          {!cortado && <section className="un-ac-parte"><h3>Tirar o acesso</h3>
            <p className="un-nota">{tirar ? `${a.nome} deixa de ver a casa na hora. Tirar mesmo?` : "Para quem saiu da casa. Dá para devolver depois."}</p>
            {tirar ? <div className="un-botoes"><button type="button" className="un-bt p" disabled={g.indo} onClick={async () => { if (await mudar("cortado")) fechar(); }}>Sim, tirar</button><button type="button" className="un-bt" disabled={g.indo} onClick={() => setTirar(false)}>Não</button></div>
              : <button type="button" className="un-bt" onClick={() => setTirar(true)}>Tirar o acesso</button>}</section>}
          {g.erro && <p ref={aVista} className="un-erro" role="alert">{g.erro}</p>}
        </form>
      )}
    </Gaveta>
  );
}
