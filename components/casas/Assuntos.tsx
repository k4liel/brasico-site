"use client";
import Link from "next/link";
import { assuntoDa, frase, mesesDoGrafico, nomeDoAssunto, raizDe, redondo, type Assunto, type Item, type MesDoGrafico } from "@/lib/casas/assuntos";
import { numerosDoMes, queVendem } from "@/lib/casas/ficha";
import { dia, diaCurto, juntar, numero, pl, reais } from "@/lib/casas/formato";
import type { EmpresaFiscal, Linha } from "@/lib/casas/tipos";
import { Gente } from "./ficha/Linha";
import { Bloco, Linhas, Numeros, Pontos, Recolhido, useCasa } from "./pecas";
import { Registro, useRegistro } from "./Registro";
import { Seta } from "./ui";

// Um assunto da casa: a resposta em uma frase, o desenho que ajuda a entender, o que resolver e, recolhido, tudo o que se sabe com a fonte.

const CORPO: Record<Exclude<Assunto, "resumo">, () => React.JSX.Element> = { vendas: Vendas, equipe: Equipe, documentos: Documentos, impostos: Impostos, casa: DadosDaCasa };

export function Corpo({ assunto }: { assunto: Exclude<Assunto, "resumo"> }) {
  const { ficha, linhas } = useCasa(), Este = CORPO[assunto];
  return <><h1 tabIndex={-1}>{nomeDoAssunto(assunto)}</h1><p className="ca-frase">{frase(assunto, ficha, linhas)}</p><Este /></>;
}

const doAssunto = (xs: Item[], a: Assunto) => xs.filter((x) => x.assunto === a);

function Resolver({ itens }: { itens: Item[] }) {
  return itens.length > 0 && <Bloco titulo="Para resolver"><Pontos itens={itens} /></Bloco>;
}

// O fim de cada assunto: o que falta e a ficha com as fontes
function Fim({ assunto, detalhes, titulo = "Todos os números e as fontes" }: { assunto: Assunto; detalhes: Linha[]; titulo?: string }) {
  const falta = doAssunto(useCasa().partes.falta, assunto);
  return (<>
    {falta.length > 0 && <Recolhido titulo={pl(falta.length, "informação para completar ou confirmar", "informações para completar ou confirmar")}><Pontos itens={falta} /></Recolhido>}
    {detalhes.length > 0 && <Recolhido titulo={titulo}><Linhas linhas={detalhes} /></Recolhido>}
  </>);
}

// ---------- vendas ----------

function Vendas() {
  const { ficha, linhas, partes } = useCasa(), v = ficha.vendas;
  const numeros = numerosDoMes(ficha).filter((n) => ["hospedagem", "restaurante", "por_pessoa", "ocupacao", "diaria"].includes(n.id));
  const meses = v ? mesesDoGrafico(v) : [];
  return (<>
    {numeros.length > 0 && <Numeros xs={numeros.map((n) => ({ valor: n.unidade === "R$" ? `R$\u00a0${n.valor}` : `${n.valor}${n.unidade ?? ""}`, rotulo: n.rotulo, texto: n.texto }))} />}
    <Resolver itens={doAssunto(partes.casa, "vendas")} />
    {meses.length > 1 && <Bloco titulo="Mês a mês"><Meses meses={meses} /></Bloco>}
    <Fim assunto="vendas" detalhes={linhas.filter((l) => assuntoDa(l) === "vendas")} />
  </>);
}

function Meses({ meses }: { meses: MesDoGrafico[] }) {
  const maior = Math.max(...meses.map((m) => m.total)), hotel = meses.some((m) => m.hotel), restaurante = meses.some((m) => m.restaurante);
  return (<>
    <ul className="ca-meses">
      {meses.map((m) => (
        <li key={m.mes} className={m.incompleto ? "ca-incompleto" : undefined} title={[m.hotel && `Hospedagem ${reais(m.hotel)}`, m.restaurante && `Restaurante ${reais(m.restaurante)}`].filter(Boolean).join(", ")}>
          <b>{redondo(m.total)}</b>
          <span className="ca-coluna-mes" aria-hidden="true">{m.hotel > 0 && <i className="ca-hotel" style={{ height: `${(m.hotel / maior) * 100}%` }} />}{m.restaurante > 0 && <i style={{ height: `${(m.restaurante / maior) * 100}%` }} />}</span>
          <span>{m.nome.slice(0, 3)}{m.incompleto && "*"}</span>
        </li>
      ))}
    </ul>
    <p className="ca-legenda">Em reais.{hotel && restaurante && <><span><i className="ca-hotel" />Hospedagem</span><span><i />Restaurante</span></>}{meses.some((m) => m.incompleto) && <span>* mês incompleto</span>}</p>
  </>);
}

// ---------- equipe ----------

function Equipe() {
  const { ficha, linhas, partes } = useCasa(), e = ficha.equipe, feriado = ficha.feriados?.proximo;
  const registro = useRegistro(ficha.unidade);
  const setores = [...(e?.setores ?? [])].sort((a, b) => b.pessoas - a.pessoas), maior = Math.max(1, ...setores.map((s) => s.pessoas));
  const daqui = linhas.filter((l) => assuntoDa(l) === "equipe"), convencao = daqui.filter((l) => l.capitulo === "convencao");
  return (<>
    {e && <Numeros xs={[
      { valor: numero(e.total), rotulo: e.total === 1 ? "pessoa na escala" : "pessoas na escala" }, { valor: numero(e.com_ponto), rotulo: "batem ponto" },
      ...(e.escala_ate ? [{ valor: diaCurto(e.escala_ate), rotulo: "escala montada até" }] : []), ...(feriado ? [{ valor: diaCurto(feriado.dia), rotulo: `próximo feriado: ${feriado.nome}` }] : []),
    ]} />}
    <Resolver itens={doAssunto(partes.casa, "equipe")} />
    {registro.dados ? <Registro casa={ficha.unidade} r={registro.dados} reler={registro.reler} erro={registro.erro} /> : setores.length > 0 && (
      <Bloco titulo="Por setor">
        <ul className="ca-setores">
          {setores.map((s) => {
            const gente = daqui.find((l) => l.id === `equipe:setor:${s.setor}`)?.detalhe, barra = <><span>{s.setor}</span><i aria-hidden="true"><i style={{ width: `${(s.pessoas / maior) * 100}%` }} /></i><b>{s.pessoas}</b></>;
            return <li key={s.setor}>{gente ? <details><summary>{barra}</summary><Gente texto={gente} /></details> : <div>{barra}</div>}</li>;
          })}
        </ul>
      </Bloco>
    )}
    {e && (
      <Bloco titulo="Quem lidera">
        {e.lideres.length ? <ul className="ca-lideres">{e.lideres.map((l) => <li key={`${l.nome} ${l.onde}`}><b>{l.nome}</b><span>{l.onde}</span></li>)}</ul> : <p className="ca-nada">Ninguém marcado como líder na Escala.</p>}
      </Bloco>
    )}
    <Fim assunto="equipe" titulo="Registro, escala e fontes" detalhes={daqui.filter((l) => l.capitulo === "equipe" && l.id !== "equipe:lideres" && l.id !== "equipe:setores" && !l.id.startsWith("equipe:setor:"))} />
    {convencao.length > 0 && <Recolhido titulo="Convenção coletiva e feriados"><Linhas linhas={convencao} /></Recolhido>}
  </>);
}

// ---------- documentos ----------

// A cor de cada documento é a que o banco deu; aqui só se agrupa: o que pede atenção, o que está em dia e o que ainda não se sabe
function Documentos() {
  const { linhas } = useCasa(), porData = (a: Linha, b: Linha) => (a.ate ?? "9999").localeCompare(b.ate ?? "9999");
  const daqui = linhas.filter((l) => assuntoDa(l) === "documentos").sort(porData);
  const atencao = daqui.filter((l) => l.situacao === "acao" || l.situacao === "vence"), emDia = daqui.filter((l) => l.situacao === "ok"), resto = daqui.filter((l) => !atencao.includes(l) && !emDia.includes(l));
  return (<>
    {atencao.length > 0 && <Bloco titulo="Vencidos ou perto de vencer"><Linhas linhas={atencao} semSecao /></Bloco>}
    {emDia.length > 0 && <Bloco titulo="Em dia"><Linhas linhas={emDia} semSecao /></Bloco>}
    {resto.length > 0 && <Bloco titulo="Em andamento, a confirmar ou em falta"><Linhas linhas={resto} semSecao /></Bloco>}
    <NovaLicenca />
  </>);
}

function NovaLicenca() {
  const { ficha, podeEditar, editar } = useCasa();
  if (!ficha.licencas || !podeEditar) return null;
  const aqui = ficha.licencas.onde_se_edita === "ficha";
  return (
    <div className="ca-nova">
      {!aqui && <p>As licenças desta casa ficam na página da unidade: mude por lá. <Link href={`/restaurantes/${ficha.unidade}`} className="fc-abrir">Abrir a página da unidade<Seta /></Link></p>}
      <button type="button" className="cs-botao" onClick={() => editar({ nova: aqui ? ["licenca", "certidao"] : ["certidao"] }, null)}>+ {aqui ? "Licença ou certidão" : "Certidão"}</button>
    </div>
  );
}

// ---------- impostos ----------

function Impostos() {
  const { ficha, linhas, partes } = useCasa(), empresas = ficha.fiscal?.empresas ?? [], daqui = linhas.filter((l) => assuntoDa(l) === "impostos");
  // Estado, prefeitura e FGTS são do CNPJ da casa; Receita e dívida ativa são da empresa
  const daCasa = empresas.flatMap((e) => e.dividas.filter((d) => d.da_casa && !["Receita", "PGFN"].includes(d.orgao)));
  const pendencias = [...partes.casa, ...partes.empresa], usadas = new Set<Item>();
  const dividas = daCasa.map((d) => {
    const i = pendencias.find((x) => x.p.chave === `divida:${d.cnpj}:${d.orgao}`);
    if (i) usadas.add(i);
    return { d, i };
  });
  const daEmpresa = empresas.map((e) => {
    const itens = pendencias.filter((x) => !usadas.has(x) && (raizDe(x.p) === e.raiz || (x.p.empresa_toda && empresas.length === 1)) && (x.p.empresa_toda || x.p.bloco === "fiscal"));
    itens.forEach((x) => usadas.add(x));
    return { e, itens };
  });
  const soltas = pendencias.filter((x) => !usadas.has(x) && (x.assunto === "impostos" || x.p.empresa_toda));
  return (<>
    {ficha.fiscal && (
      <Bloco titulo="Só desta casa">
        {dividas.length ? (
          <ul className="ca-dividas">
            {dividas.map(({ d, i }) => (
              <li key={`${d.cnpj} ${d.orgao}`}>
                <div><b>{d.orgao}</b><p>{i?.detalhe ?? `Lido em ${d.data ? dia(d.data) : "data não informada"}.`}{d.parcelado_em_dia > 0 && ` Mais ${reais(d.parcelado_em_dia)} parcelados, em dia.`}{d.a_vencer > 0 && ` Mais ${reais(d.a_vencer)} a vencer.`}</p></div>
                <span>{d.vencido + d.parcela_atrasada > 0 ? <><b>{reais(d.vencido + d.parcela_atrasada)}</b>em atraso</> : d.sem_valor ? "pendência sem o valor" : "nada em atraso"}</span>
              </li>
            ))}
          </ul>
        ) : <p className="ca-nada">Nenhuma dívida lida no CNPJ desta casa.</p>}
      </Bloco>
    )}
    {daEmpresa.map(({ e, itens }) => <Empresa key={e.raiz} e={e} itens={itens} />)}
    <Resolver itens={soltas} />
    <Fim assunto="impostos" detalhes={daqui} titulo="Todos os valores, regime e fontes" />
  </>);
}

function Empresa({ e, itens }: { e: EmpresaFiscal; itens: Item[] }) {
  const f = e.federal, outras = queVendem(e.compartilhada_com).filter((c) => c.id).map((c) => c.nome);
  return (
    <section className="ca-empresa">
      <h2>Da empresa {e.apelido.replace(/\s*·\s*/g, ", ")}</h2>
      <p>{outras.length ? `Vale também para ${juntar(outras)}. É uma dívida só.` : "Só esta casa vende por esta empresa."}</p>
      {f.lida ? <Numeros xs={[
        { valor: reais(f.vencido), rotulo: "vencidos na Receita" }, ...(f.divida_ativa ? [{ valor: numero(f.divida_ativa.inscricoes), rotulo: f.divida_ativa.inscricoes === 1 ? "inscrição em dívida ativa" : "inscrições em dívida ativa" }] : []),
        ...(f.parcelamentos ? [{ valor: numero(f.parcelamentos.parcelas_atrasadas), rotulo: f.parcelamentos.parcelas_atrasadas === 1 ? "parcela em atraso" : "parcelas em atraso" }] : []),
      ]} /> : <p>{f.motivo}</p>}
      {itens.length > 0 && <Recolhido titulo={pl(itens.length, "ponto em aberto", "pontos em aberto")}><Pontos itens={itens} /></Recolhido>}
    </section>
  );
}

// ---------- dados da casa ----------

function DadosDaCasa() {
  const { linhas } = useCasa(), daqui = linhas.filter((l) => assuntoDa(l) === "casa"), dos = (...c: Linha["capitulo"][]) => daqui.filter((l) => c.includes(l.capitulo));
  // Campo que ninguém preencheu não ocupa o lugar de quem quer ler: fica junto, no fim
  const vazia = (l: Linha) => !l.valor && l.capitulo !== "sistemas", vazias = daqui.filter(vazia), sistemas = dos("sistemas"), parados = sistemas.filter((l) => l.situacao === "acao").length;
  const casa = dos("identidade", "funciona").filter((l) => !vazia(l)).sort((a, b) => +!!a.interno - +!!b.interno), presenca = dos("presenca").filter((l) => !vazia(l)), empresa = dos("empresa").filter((l) => !vazia(l));
  return (<>
    {casa.length > 0 && <Bloco titulo="A casa"><Linhas linhas={casa} semSecao /></Bloco>}
    {presenca.length > 0 && <Bloco titulo="Avaliações e menus"><Linhas linhas={presenca} semSecao /></Bloco>}
    {vazias.length > 0 && <Recolhido titulo={pl(vazias.length, "campo ainda vazio", "campos ainda vazios")}><Linhas linhas={vazias} semSecao /></Recolhido>}
    {empresa.length > 0 && <Recolhido titulo="Empresa, CNPJ e sócios"><Linhas linhas={empresa} /></Recolhido>}
    {sistemas.length > 0 && <Recolhido titulo={`Sistemas ligados ao Brasico${parados ? ` (${pl(parados, "parado", "parados")})` : ""}`}><div className="ca-sistemas"><Linhas linhas={sistemas} semSecao /></div></Recolhido>}
  </>);
}
