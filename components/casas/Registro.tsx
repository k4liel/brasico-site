"use client";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import Gaveta from "@/components/Gaveta";
import { nomeProprio } from "@/lib/casas/ficha";
import { dia, pl } from "@/lib/casas/formato";
import { cnpjCerto, falta, limparCnpj, mostrarCnpj, type Registrada, type Registro as Dados, type Vinculo } from "@/lib/casas/registro";
import { gravando, pedir } from "./dados";
import { Campo, Foco } from "./Editar";
import { Bloco, useCasa } from "./pecas";
import { abrirNoHistorico, useSaida } from "./saida";
import { Etiqueta, SemResposta } from "./ui";

// Registro da equipe: quem trabalha na casa, o vínculo e a empresa de cada um. Só para quem o banco liberar (unidade_registro.sql);
// para os outros a leitura volta vazia e a tela continua como era.

export function useRegistro(casa: string) {
  const [dados, setDados] = useState<Dados | null>(null), [erro, setErro] = useState(false);
  const vez = useRef(0);
  const reler = useCallback(async () => {
    const esta = ++vez.current;
    try {
      const d = await pedir<Dados | null>("unidade_registro_lista", { p_unidade: casa });
      if (esta === vez.current) { setDados(d); setErro(false); }
    } catch { if (esta === vez.current) setErro(true); }
  }, [casa]);
  useEffect(() => { reler(); return () => { vez.current++; }; }, [reler]);
  return { dados, erro, reler };
}

const nomeDe = (p: Pick<Registrada, "nome">) => (p.nome === p.nome.toUpperCase() ? nomeProprio(p.nome) : p.nome);
const FILTROS = [["todos", "Todos"], ["falta", "Falta completar"], ["saiu", "Saíram"]] as const;
type Aberta = { pessoa: Registrada | null } | { varias: Registrada[] };

export function Registro({ casa, r, reler, erro }: { casa: string; r: Dados; reler: () => Promise<void>; erro: boolean }) {
  const { reler: relerFicha, avisar } = useCasa();
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number][0]>("todos"), [escolhendo, setEscolhendo] = useState(false);
  const [marcadas, setMarcadas] = useState<string[]>([]), [aberta, setAberta] = useState<Aberta | null>(null);
  const botao = useRef<Element | null>(null);

  const equipe = r.pessoas.filter((p) => !p.saiu), faltam = equipe.filter((p) => falta(p));
  const grupos = { todos: equipe, falta: faltam, saiu: r.pessoas.filter((p) => p.saiu) };
  const vale = grupos[filtro].length ? filtro : "todos", vistas = grupos[vale];
  const podeVarias = equipe.filter((p) => p.origem === "digitado").length > 1;
  const setores = [...new Set([...r.setores, ...vistas.map((p) => p.setor)])].map((s) => [s, vistas.filter((p) => p.setor === s)] as const).filter(([, ps]) => ps.length);
  const abrir = (a: Aberta) => { botao.current = document.activeElement; abrirNoHistorico(); setAberta(a); };
  const parar = () => { setEscolhendo(false); setMarcadas([]); };
  const fechar = (salvo?: string) => {
    setAberta(null);
    if (botao.current instanceof HTMLElement) botao.current.focus({ preventScroll: true });
    if (salvo) { avisar(salvo); parar(); }
    reler();
    if (salvo) relerFicha();
  };
  const escolhidas = equipe.filter((p) => marcadas.includes(p.id));

  return (
    <Bloco titulo="Registro da equipe">
      <p className="rg-frase">{!equipe.length ? "Ninguém na equipe ainda." : !faltam.length ? "O registro de todos está completo." : `${equipe.length - faltam.length} de ${equipe.length} com o registro completo.`}</p>
      {erro && <p className="cs-aviso" role="status">Não deu para atualizar esta lista agora. <button type="button" className="cs-link" onClick={reler}>Tentar de novo</button></p>}
      <div className="rg-ferr">
        <div className="rg-filtros" role="group" aria-label="Quem mostrar">
          {FILTROS.filter(([id]) => id === "todos" || grupos[id].length).map(([id, nome]) => <button type="button" key={id} aria-pressed={vale === id} onClick={() => { setFiltro(id); parar(); }}>{nome} <i>{grupos[id].length}</i></button>)}
        </div>
        {podeVarias && vale !== "saiu" && <button type="button" className="cs-botao" onClick={() => (escolhendo ? parar() : setEscolhendo(true))}>{escolhendo ? "Cancelar a escolha" : "Mesma empresa para várias"}</button>}
        <button type="button" className="cs-botao cs-cheio" onClick={() => abrir({ pessoa: null })}>Incluir pessoa</button>
      </div>
      {escolhendo && (
        <div className="rg-escolha" role="status">
          <span>{escolhidas.length ? pl(escolhidas.length, "pessoa escolhida", "pessoas escolhidas") : "Marque as pessoas da mesma empresa."}</span>
          <button type="button" className="cs-link" onClick={() => setMarcadas(vistas.filter((p) => p.origem === "digitado" && !p.empresa_cnpj).map((p) => p.id))}>Marcar quem está sem empresa</button>
          <button type="button" className="cs-botao cs-cheio" disabled={!escolhidas.length} onClick={() => abrir({ varias: escolhidas })}>Definir a empresa</button>
        </div>
      )}
      {setores.map(([setor, ps]) => (
        <section className="rg-setor" key={setor}>
          <h3>{setor || "Sem setor"} <i>{ps.length}</i></h3>
          <ul>{ps.map((p) => <Pessoa key={p.id} p={p} marcada={escolhendo ? marcadas.includes(p.id) : null}
            aoClicar={p.origem === "esocial" ? undefined : escolhendo ? () => setMarcadas((m) => (m.includes(p.id) ? m.filter((x) => x !== p.id) : [...m, p.id])) : () => abrir({ pessoa: p })} />)}</ul>
        </section>
      ))}
      {aberta && <Formulario casa={casa} r={r} aberta={aberta} aoFechar={fechar} />}
    </Bloco>
  );
}

function Pessoa({ p, marcada, aoClicar }: { p: Registrada; marcada: boolean | null; aoClicar?: () => void }) {
  const f = falta(p), detalhe = [p.empresa && nomeEmpresa(p.empresa), p.vinculo === "CLT" && p.carteira_em && `${p.origem === "esocial" ? "admissão" : "carteira"} em ${dia(p.carteira_em)}`, p.origem === "esocial" && "lido do eSocial"].filter(Boolean).join(", ");
  const miolo = (<>
    {marcada !== null && <i className="rg-caixa" data-sim={marcada || undefined} aria-hidden="true" />}
    <span><b>{nomeDe(p)}</b><small>{p.cargo ? nomeDe({ nome: p.cargo }) : "Cargo a definir"}</small></span>
    <span className="rg-lado">{p.saiu ? <Etiqueta s="info">saiu</Etiqueta> : f ? <Etiqueta s="vence">{f}</Etiqueta> : <Etiqueta s="ok">{p.vinculo}</Etiqueta>}{detalhe && <small>{detalhe}</small>}</span>
  </>);
  return <li>{aoClicar ? <button type="button" onClick={aoClicar} role={marcada !== null ? "checkbox" : undefined} aria-checked={marcada ?? undefined}>{miolo}</button> : <div data-apagada={marcada !== null || undefined}>{miolo}</div>}</li>;
}
const nomeEmpresa = (s: string) => s.replace(/\s*·\s*/g, ", ");

const VINCULOS: [Vinculo, string, string][] = [["CLT", "CLT", "carteira assinada"], ["PJ", "PJ", "presta serviço com nota"], ["a definir", "A definir", "ainda não se sabe"]];
const OUTRA = "outra";

function Formulario({ casa, r, aberta, aoFechar }: { casa: string; r: Dados; aberta: Aberta; aoFechar: (salvo?: string) => void }) {
  const varias = "varias" in aberta ? aberta.varias : null, p = "pessoa" in aberta ? aberta.pessoa : null, cadastro = !varias && (!p || p.muda);
  const [antes] = useState(() => ({
    nome: p ? nomeDe(p) : "", cargo: p?.cargo ?? "", setor: p?.setor ?? "", vinculo: varias ? "" : p?.vinculo ?? "", carteira: p?.carteira_em ?? "",
    empresa: p?.empresa_cnpj ?? (!p || varias ? (r.empresas.length === 1 ? r.empresas[0].cnpj : "") : ""), cnpj: "", razao: "",
  }));
  const [v, setV] = useState(antes), [salvando, setSalvando] = useState(false), [saida, setSaida] = useState(false);
  const [erro, setErro] = useState<{ texto: string; naoSalvou: boolean } | null>(null);
  const mudou = (Object.keys(antes) as (keyof typeof antes)[]).some((k) => antes[k] !== v[k]);
  const { saindo, setSaindo, sair, fechar } = useSaida(mudou, salvando, aoFechar);
  const mudar = (k: keyof typeof antes, valor: string) => { setErro(null); setSaindo(false); setV((a) => ({ ...a, [k]: valor })); };

  // O que o banco também confere, dito antes de mandar
  const recusa = () => cadastro && !/\S\s+\S/.test(v.nome.trim()) ? "Escreva o nome completo." : cadastro && !v.cargo.trim() ? "Escreva o cargo." : cadastro && !v.setor ? "Escolha o setor."
    : !varias && !v.vinculo ? "Escolha o vínculo." : varias && !v.empresa ? "Escolha a empresa."
    : v.empresa === OUTRA && !cnpjCerto(v.cnpj) ? "Este CNPJ não existe. Confira os números." : v.empresa === OUTRA && !v.razao.trim() ? "Escreva o nome da empresa." : null;
  const fazer = async (funcao: string, dados: object, salvo: string) => {
    if (salvando) return;
    setErro(null); setSaindo(false); setSalvando(true);
    try { await gravando(funcao, { p_unidade: casa, ...dados }); } catch (e) {
      setErro({ texto: e instanceof Error && e.message ? e.message : "Tente de novo.", naoSalvou: !(e instanceof SemResposta) });
      return setSalvando(false);
    }
    sair(salvo);
  };
  const salvar = () => {
    const x = recusa();
    if (x) return setErro({ texto: x, naoSalvou: true });
    const cnpj = v.empresa === OUTRA ? limparCnpj(v.cnpj) : v.empresa, empresa = v.empresa === OUTRA ? v.razao.trim() : r.empresas.find((e) => e.cnpj === v.empresa)?.nome ?? "";
    if (varias) return fazer("unidade_registro_varios", { p_ids: varias.map((q) => q.id), p_vinculo: v.vinculo || null, p_cnpj: cnpj, p_empresa: empresa }, pl(varias.length, "pessoa", "pessoas"));
    return fazer("unidade_registro_salvar", { p_dados: { id: p?.id, nome: v.nome.trim(), cargo: v.cargo.trim(), setor: v.setor, vinculo: v.vinculo, empresa_cnpj: cnpj, empresa_nome: empresa, carteira_em: v.vinculo === "CLT" ? v.carteira || null : null } }, v.nome.trim());
  };
  const texto = (k: "nome" | "cargo" | "cnpj" | "razao", rotulo: string, dica?: string) => (
    <Campo rotulo={rotulo} id={k} dica={dica}><input id={`fc-e-${k}`} value={v[k]} maxLength={120} autoComplete="off" aria-describedby={dica && `fc-d-${k}`} onChange={(e) => mudar(k, e.target.value)} onBlur={k === "cnpj" ? () => cnpjCerto(v.cnpj) && mudar("cnpj", mostrarCnpj(v.cnpj)) : undefined} /></Campo>
  );
  const quem = p ? nomeDe(p) : "";

  return (
    <Gaveta titulo={varias ? "Mesma empresa para várias" : p ? quem : "Incluir pessoa"} sub={varias ? pl(varias.length, "pessoa escolhida", "pessoas escolhidas") : p ? undefined : r.ficha ? "Entra também na Escala e em Pessoas, com os passos da admissão." : "Entra também na Escala."} fechar={fechar}>
      <form className="casas fc-form" noValidate onSubmit={(e) => { e.preventDefault(); salvar(); }}>
        <Foco />
        <div className="fc-campos">
          {varias && <p className="rg-nomes">{varias.map(nomeDe).join(", ")}</p>}
          {cadastro && (<>
            {texto("nome", "Nome completo")}
            <div className="fc-dupla">{texto("cargo", "Cargo")}
              <Campo rotulo="Setor" id="setor"><select id="fc-e-setor" value={v.setor} onChange={(e) => mudar("setor", e.target.value)}><option value="">Escolher</option>{r.setores.map((s) => <option key={s}>{s}</option>)}</select></Campo></div>
          </>)}
          <fieldset className="fc-opcoes">
            <legend>Vínculo</legend>
            {(varias ? [["", "Manter", "cada um fica com o que tem"] as const, ...VINCULOS.slice(0, 2)] : VINCULOS).map(([id, nome, quando]) => (
              <label key={id}><input type="radio" name="vinculo" value={id} checked={v.vinculo === id} onChange={() => mudar("vinculo", id)} /><span><b>{nome}</b><small>{quando}</small></span></label>
            ))}
          </fieldset>
          <Campo rotulo={v.vinculo === "PJ" ? "Empresa que contrata" : "Empresa que registra"} id="empresa">
            <select id="fc-e-empresa" value={v.empresa} onChange={(e) => mudar("empresa", e.target.value)}>
              <option value="">{varias ? "Escolher" : "Ainda não sei"}</option>
              {r.empresas.map((e) => <option key={e.cnpj} value={e.cnpj}>{nomeEmpresa(e.nome)} ({mostrarCnpj(e.cnpj)})</option>)}
              <option value={OUTRA}>Outra empresa</option>
            </select>
          </Campo>
          {v.empresa === OUTRA && <div className="fc-dupla">{texto("cnpj", "CNPJ")}{texto("razao", "Nome da empresa")}</div>}
          {!varias && v.vinculo === "CLT" && (
            <Campo rotulo="Carteira assinada em" id="carteira" dica={p?.carteira_da_ficha ? "Esta data vem da ficha da pessoa, em Pessoas." : "Deixe vazio enquanto o registro não sair."}>
              <input id="fc-e-carteira" type="date" value={v.carteira} disabled={p?.carteira_da_ficha} aria-describedby="fc-d-carteira" onChange={(e) => mudar("carteira", e.target.value)} />
            </Campo>
          )}
          {p?.muda && (
            <section className="rg-saida">
              {p.saiu ? <button type="button" className="cs-botao" disabled={salvando} onClick={() => fazer("unidade_registro_saida", { p_id: p.id, p_voltar: true }, `${quem} voltou para a equipe`)}>Voltar para a equipe</button>
                : !saida ? <button type="button" className="cs-botao" onClick={() => setSaida(true)}>Saiu da casa</button>
                : (<><p>{quem} sai da Escala{r.ficha && " e fica como desligado em Pessoas"}. Nada se apaga e dá para voltar.</p>
                    <button type="button" className="cs-botao cs-cheio" disabled={salvando} onClick={() => fazer("unidade_registro_saida", { p_id: p.id }, `${quem} saiu da equipe`)}>Sim, saiu</button>
                    <button type="button" className="cs-botao" onClick={() => setSaida(false)}>Não</button></>)}
            </section>
          )}
        </div>
        <footer>
          {erro && <p className="fc-erro" role="alert">{erro.naoSalvou && <b>Não foi salvo. </b>}{erro.texto}</p>}
          {saindo ? (<Fragment key="sair">
            <p role="alert">Você mudou alguma coisa e ainda não salvou.</p>
            <button type="button" className="cs-botao cs-cheio" autoFocus onClick={() => setSaindo(false)}>Continuar editando</button>
            <button type="button" className="cs-botao" onClick={() => sair()}>Sair sem salvar</button>
          </Fragment>) : (<Fragment key="salvar">
            <button type="submit" className="cs-botao cs-cheio" disabled={salvando || !mudou && !varias}>{salvando ? "Salvando…" : p || varias ? "Salvar" : "Incluir"}</button>
            <button type="button" className="cs-botao" onClick={fechar} disabled={salvando}>Cancelar</button>
          </Fragment>)}
        </footer>
      </form>
    </Gaveta>
  );
}
