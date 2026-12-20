"use client";
import { useRef } from "react";
import { daEmpresaToda, hojeDa, nomeDeQuem, queVendem } from "@/lib/casas/ficha";
import { dia, diasEntre, mesCurto, mesNome, numero, pl, reais, reaisCurto } from "@/lib/casas/formato";
import { lerSemana, type DiaSemana } from "@/lib/casas/horario";
import type { EmpresaFiscal, Federal, Feriado, Linha } from "@/lib/casas/tipos";
import { Etiqueta, Ponto, useLargura } from "../ui";
import { Bloco, doCapitulo, Item, Itens, MaisItens, Meta, ondeLido, porUrgencia, quemDeTodos, useAltura, useCasa } from "./pecas";

// Os blocos do Painel que não são os prazos nem as vendas. Cada um mostra o essencial do capítulo de mesmo nome da Ficha.

// ---------- situação fiscal ----------

type Lida = Extract<Federal, { lida: true }>;
function NaReceita({ l, r, jaDisse }: { l: Linha; r: Lida; jaDisse: string | null }) {
  const { aoAbrir } = useCasa();
  const maiores = [...r.por_imposto].filter((i) => i.total > 0).sort((a, b) => b.total - a.total).slice(0, 4);
  // "Outros" é o que falta para o total, e leva também o INSS declarado e não pago: a legenda sempre fecha com o número de cima
  const resto = r.total - maiores.reduce((n, i) => n + i.total, 0), partes = [...maiores, ...(resto >= 1 ? [{ nome: "Outros", total: resto }] : [])];
  return (
    <button type="button" className="pc-b pc-receita" onClick={() => aoAbrir({ capitulo: "fiscal", linha: l.id })}>
      <span className="pc-sub">Em aberto na Receita</span>
      <span className="pc-grande"><small>R$</small>{numero(r.total, 2, 2)}</span>
      <span className="pc-etqs">{l.etiqueta && <Etiqueta s={l.situacao}>{l.etiqueta}</Etiqueta>}</span>
      {partes.length > 1 && (
        <>
          <span className="pc-partes" aria-hidden="true">{partes.map((i) => <i key={i.nome} className={i.nome === "Outros" ? "pc-outros" : undefined} style={{ flexGrow: i.total / r.total }} title={`${i.nome}: ${reais(i.total, true)}`} />)}</span>
          <span className="pc-partes-leg">{partes.map((i) => <span key={i.nome}><i className={i.nome === "Outros" ? "pc-outros" : undefined} aria-hidden="true" />{i.nome} <b>{reaisCurto(i.total)}</b></span>)}</span>
        </>
      )}
      <Meta l={l} jaDisse={jaDisse} />
    </button>
  );
}

const devendo = (e: EmpresaFiscal) => (e.federal.lida ? e.federal.total : 0);
const DA_RECEITA = /^(federal|parcelamento|divida_ativa|mensagem|rescindido):/;
export function Fiscal() {
  const { ficha, linhas, porId, celular } = useCasa();
  const maior = [...ficha.fiscal!.empresas].sort((a, b) => devendo(b) - devendo(a))[0];
  const daReceita = maior && devendo(maior) > 0 ? porId.get(`federal:${maior.raiz}`) : undefined;
  const outras = porUrgencia(doCapitulo(linhas, "fiscal").filter((l) => l !== daReceita)), cabem = celular ? 4 : 5;
  // Dito uma vez em cima: de quem é a dívida da Receita e quem resolve. Na linha, só a exceção
  const quem = quemDeTodos(doCapitulo(linhas, "fiscal")), toda = daReceita?.empresaToda && daEmpresaToda(queVendem(maior.compartilhada_com));
  const nota = [toda && `A dívida na Receita é da empresa inteira${toda.replace("É da empresa inteira", "")}.`, quem && `Quem resolve: ${quem}${outras.some((l) => l.pendencias.length && nomeDeQuem(l.quem) !== quem) ? ", menos onde aparece outro nome" : ""}.`].filter(Boolean).join(" ");
  return (
    <Bloco capitulo="fiscal">
      {nota && <p className="pc-sub">{nota}</p>}
      {daReceita && maior.federal.lida && <NaReceita l={daReceita} r={maior.federal} jaDisse={quem} />}
      {outras.length > 0 && <Itens corte={!!daReceita}>{outras.slice(0, cabem).map((l) => <Item key={l.id} l={l} jaDisse={quem} semEmpresa={!!toda && DA_RECEITA.test(l.id)} />)}</Itens>}
      <MaisItens n={outras.length - cabem} capitulo="fiscal" />
    </Bloco>
  );
}

// ---------- equipe ----------

export function Equipe() {
  const { ficha, porId, aoAbrir, hoje } = useCasa(), e = ficha.equipe!;
  const setores = e.setores.filter((s) => s.setor !== "Afastados").sort((a, b) => b.pessoas - a.pessoas), fora = e.setores.find((s) => s.setor === "Afastados");
  // Com muitos setores, os de uma pessoa só vão juntos numa linha
  const sos = setores.length > 8 ? setores.filter((s) => s.pessoas === 1) : [], barras = setores.filter((s) => !sos.includes(s)), maior = Math.max(1, ...barras.map((s) => s.pessoas));
  const linhas = ["equipe:lideres", "equipe:registro", "equipe:escala_ate"].flatMap((id) => porId.get(id) ?? []);
  const frase = e.total ? `${pl(e.total, "pessoa", "pessoas")} em ${pl(setores.length, "setor", "setores")}${fora ? `, ${pl(fora.pessoas, "afastada", "afastadas")}` : ""}` : "Ninguém na escala ainda";
  return (
    <Bloco capitulo="equipe">
      <p className="pc-sub">{frase}. {ondeLido({ fonte: "Escala", data: e.data }, hoje)}</p>
      {barras.length > 0 && (
        <ul className="pc-setores pc-cresce" style={{ maxHeight: barras.length * 50 }}>
          {barras.map((s) => {
            const l = porId.get(`equipe:setor:${s.setor}`), dentro = <><span title={s.setor}>{s.setor.replace("/", "/\u200b")}</span><span className="pc-trilho"><i style={{ width: `${(s.pessoas / maior) * 100}%` }} /></span><b>{s.pessoas}</b></>;
            return <li key={s.setor}>{l ? <button type="button" className="pc-b" title={`Quem trabalha: ${s.setor}`} onClick={() => aoAbrir({ capitulo: "equipe", linha: l.id })}>{dentro}</button> : <div>{dentro}</div>}</li>;
          })}
        </ul>
      )}
      {sos.length > 0 && <p className="pc-sub pc-sos">Com 1 pessoa cada: {sos.map((s) => s.setor).join(", ")}</p>}
      {linhas.length > 0 && <Itens corte={barras.length > 0}>{linhas.map((l) => <Item key={l.id} l={l} semFonte={!l.pendencias.length} />)}</Itens>}
    </Bloco>
  );
}

// ---------- como funciona ----------

const relogio = (h: number) => `${Math.floor(h) % 24}h${h % 1 ? String(Math.round((h % 1) * 60)).padStart(2, "0") : ""}`;
const MINIMA = 23, MAXIMA = 32, EMBAIXO = 26;
function Semana({ semana, hoje }: { semana: DiaSemana[]; hoje: string }) {
  const ref = useRef<HTMLDivElement>(null), larg = useLargura(ref), altura = useAltura(ref, semana.length * MINIMA + EMBAIXO), linha = (altura - EMBAIXO) / semana.length, meio = linha / 2 + 4;
  const faixas = semana.flatMap((d) => d.linhas), de = Math.floor(Math.min(...faixas.map((f) => f.de)) / 2) * 2, ate = Math.ceil(Math.max(...faixas.map((f) => f.ate)) / 2) * 2;
  // "Serviço" é a casa aberta, como nos dias sem nome; o café da manhã tem sempre a mesma cor em todas as casas
  const nome = (s: string | null) => (!s || /^serviço$/i.test(s) ? "Aberto" : s), cor = (s: string | null) => (nome(s) === "Aberto" ? 0 : /café/i.test(s!) ? 1 : 2);
  const servicos = [...new Set(faixas.map((f) => nome(f.servico)))].sort((a, b) => cor(a) - cor(b));
  const x0 = 40, x1 = larg - 10, x = (h: number) => x0 + ((h - de) / (ate - de)) * (x1 - x0), alto = altura - EMBAIXO;
  const passo = [2, 4, 6].find((p) => ((ate - de) / p) * 44 <= x1 - x0) ?? 6, marcas = Array.from({ length: Math.floor((ate - de) / passo) + 1 }, (_, i) => de + i * passo);
  const deHoje = (new Date(`${hoje}T00:00:00Z`).getUTCDay() + 6) % 7;
  const falado = semana.map((d) => `${d.nome}: ${d.linhas.length ? d.linhas.map((f) => `${f.servico ? `${f.servico.toLowerCase()} ` : ""}das ${relogio(f.de)} às ${relogio(f.ate)}`).join(" e ") : "fechado"}`).join("; ");
  return (
    <>
      <div ref={ref} className="pc-cresce" style={{ flexBasis: semana.length * MINIMA + EMBAIXO, maxHeight: semana.length * MAXIMA + EMBAIXO }} role="img" aria-label={`Semana: ${falado}.`}>
        {larg > 0 && (
          <svg width={larg} height={altura} className="pc-semana" aria-hidden="true">
            {marcas.map((h) => <g key={h}><line className="pc-t-eixo" x1={x(h)} x2={x(h)} y1={0} y2={alto} /><text className="pc-t-mes" x={x(h)} y={alto + 18}>{h === 24 ? "24h" : relogio(h)}</text></g>)}
            {semana.map((d, i) => (
              <g key={d.nome}>
                <text x={0} y={i * linha + meio} className={i === deHoje ? "pc-hoje" : undefined}>{d.nome.slice(0, 3)}</text>
                {!d.linhas.length && <text className="pc-fechado" x={x0 + 8} y={i * linha + meio}>fechado</text>}
                {d.linhas.map((f, k) => (
                  <rect key={k} className={`pc-s-${cor(f.servico)}`} x={x(f.de) + 1} y={i * linha + 3} width={Math.max(4, x(f.ate) - x(f.de) - 2)} height={linha - 7} rx={4}>
                    <title>{`${d.nome}${f.servico ? `, ${f.servico.toLowerCase()}` : ""}: ${relogio(f.de)} às ${relogio(f.ate)}`}</title>
                  </rect>
                ))}
              </g>
            ))}
          </svg>
        )}
      </div>
      {servicos.length > 1 && <p className="pc-leg">{servicos.map((s) => <span key={s}><i className={`pc-q-${cor(s)}`} />{s}</span>)}</p>}
    </>
  );
}

export function Funciona() {
  const { ficha, porId, linhas, hoje } = useCasa();
  const semana = lerSemana(ficha.dados?.find((d) => d.campo === "horario_funcionamento")?.valor ?? null), horario = porId.get("dado:horario_funcionamento");
  return (
    <Bloco capitulo="funciona">
      {semana && <Semana semana={semana} hoje={hoje} />}
      <Itens corte={!!semana}>
        {doCapitulo(linhas, "funciona").map((l) => {
          if (l === horario) return <Item key={l.id} l={l} />; // com as linhas como foram escritas
          // Os grupos vêm um por linha
          return <Item key={l.id} l={l} valor={l.valor?.split("\n").join(", ")} semFonte={!l.pendencias.length && l.id === "dado:whatsapp_grupos"} />;
        })}
      </Itens>
    </Bloco>
  );
}

// ---------- convenção e feriados ----------

const local = (f: Feriado) => f.esfera !== "federal";
function Ano({ lista, hoje }: { lista: Feriado[]; hoje: string }) {
  const meses = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(+hoje.slice(0, 4), +hoje.slice(5, 7) - 1 + i, 1)).toISOString().slice(0, 7));
  const depois = lista.filter((f) => f.dia.slice(0, 7) > meses[11]);
  const chamar = (f: Feriado) => `${+f.dia.slice(8, 10)} de ${mesNome(f.dia)}, ${f.nome}${local(f) ? ", do estado ou da cidade" : ", nacional"}`;
  return (
    <>
      <ul className="pc-ano pc-cresce">
        {meses.map((m, i) => {
          const dias = lista.filter((f) => f.dia.startsWith(m));
          return (
            <li key={m}>
              <span>{mesCurto(`${m}-01`)}{i > 0 && m.endsWith("-01") ? ` ${m.slice(2, 4)}` : ""}</span>
              <div>{dias.map((f) => <abbr key={f.dia + f.nome} className={local(f) ? "pc-daqui" : undefined} title={chamar(f)} aria-label={chamar(f)}>{+f.dia.slice(8, 10)}</abbr>)}</div>
            </li>
          );
        })}
      </ul>
      <p className="pc-leg"><span><i className="pc-q-nacional" />Nacional</span>{lista.some(local) && <span><i className="pc-q-daqui" />Do estado ou da cidade</span>}</p>
      {depois.length > 0 && <p className="pc-sub">Depois: {depois.map((f) => `${dia(f.dia)}, ${f.nome}`).join("; ")}</p>}
    </>
  );
}

export function Convencao() {
  const { ficha, linhas, porId } = useCasa(), f = ficha.feriados;
  const daqui = doCapitulo(linhas, "convencao"), proximo = porId.get("feriados:proximo");
  // A convenção (a que vale, ou a que falta dizer qual vale) e o que mais estiver pendente
  const principal = daqui.find((l) => l.id === "convencao") ?? daqui.find((l) => l.id.startsWith("convencao:"));
  const convencao = daqui.filter((l) => l === principal || (l.pendencias.length > 0 && l !== proximo));
  return (
    <Bloco capitulo="convencao" titulo={ficha.convencao ? undefined : "Feriados"}>
      <Itens>
        {convencao.map((l) => <Item key={l.id} l={l} />)}
        {proximo && <Item l={proximo} semFonte detalhe={proximo.detalhe} />}
      </Itens>
      {f && f.lista.length > 0 && <div className="pc-separa"><h3>Próximos 12 meses em {f.cidade.split("/")[0]}</h3><Ano lista={f.lista} hoje={hojeDa(ficha)} /></div>}
    </Bloco>
  );
}

// ---------- avaliações e menus ----------

export function Presenca() {
  const { ficha, linhas, porId, aoAbrir, hoje } = useCasa(), sites = ficha.avaliacoes?.sites ?? [], menus = ficha.menus;
  const daqui = doCapitulo(linhas, "presenca"), dosSites = daqui.filter((l) => l.secao === "Avaliações"), semPerfil = dosSites.slice(sites.length);
  const ativos = menus?.lista.filter((m) => m.situacao === "ativo") ?? [], menusNoAr = porId.get("menus:ativos"), instagram = porId.get("menus:instagram");
  const titulo = !ficha.avaliacoes ? "Menus" : !menus ? "Avaliações" : undefined;
  return (
    <Bloco capitulo="presenca" titulo={titulo}>
      {sites.length > 0 && (
        <ul className="pc-sites pc-cresce" style={{ maxHeight: sites.length * 84 }}>
          {sites.map((s, i) => {
            const l = dosSites[i];
            return (
              <li key={l.id}>
                <button type="button" className="pc-b" onClick={() => aoAbrir({ capitulo: "presenca", linha: l.id })}>
                  <span>{l.rotulo}{l.etiqueta && <> <Etiqueta s={l.situacao}>{l.etiqueta}</Etiqueta></>}</span>
                  {s.nota === null ? <small>sem nota lida</small> : <b>{numero(s.nota, 1, 1)} <small>de {s.de}</small></b>}
                  {s.nota !== null && <span className="pc-trilho"><i style={{ width: `${(s.nota / s.de) * 100}%` }} /></span>}
                  <span className="pc-meta"><span>{[s.avaliacoes !== null && pl(s.avaliacoes, "avaliação", "avaliações"), ondeLido({ fonte: null, data: l.data }, hoje) && `lido em ${ondeLido({ fonte: null, data: l.data }, hoje)}`].filter(Boolean).join(", ")}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {semPerfil.length > 0 && <Itens corte={sites.length > 0}>{semPerfil.map((l) => <Item key={l.id} l={l} />)}</Itens>}
      {menusNoAr && (
        <div className={dosSites.length ? "pc-separa" : undefined}>
          {ativos.length > 0 ? (
            <button type="button" className="pc-b pc-menus" onClick={() => aoAbrir({ capitulo: "presenca", linha: menusNoAr.id })}>
              <span className="pc-sub">{titulo === "Menus" ? pl(ativos.length, "menu no ar", "menus no ar") : "Menus no ar"}</span>
              <span className="pc-fichas">{ativos.map((m) => <span key={m.codigo}>{m.titulo}</span>)}</span>
            </button>
          ) : <p className="pc-sub">{menusNoAr.valor}</p>}
          {instagram && <p className="pc-insta">Instagram <a href={instagram.link} target="_blank" rel="noreferrer">{instagram.valor}</a></p>}
        </div>
      )}
    </Bloco>
  );
}

// ---------- empresa ----------

const DA_EMPRESA = /^(empresa|cnpj|regime):|^dado:(endereco_operacao|regime_tributario|contador|socios|inscricao_\w+|contrato_franquia)$/;
export function Empresa() {
  const { ficha, linhas, celular } = useCasa(), comEmpresa = !!ficha.empresas?.length, capitulo = comEmpresa ? "empresa" : "identidade";
  const todas = [...doCapitulo(linhas, "empresa"), ...doCapitulo(linhas, "identidade")].filter((l) => !l.interno || l.pendencias.length);
  // Da empresa que vende, o essencial; das outras, só o que pede algo
  const secao = todas.find((l) => l.capitulo === "empresa")?.secao;
  const essencial = comEmpresa ? todas.filter((l) => l.pendencias.length || ((!l.secao || l.secao === secao) && DA_EMPRESA.test(l.id))) : todas;
  const ordem = (l: Linha) => ["empresa:", "cnpj:", "dado:endereco"].findIndex((x) => l.id.startsWith(x));
  const fila = [...essencial.filter((l) => ordem(l) >= 0).sort((a, b) => ordem(a) - ordem(b)), ...porUrgencia(essencial.filter((l) => ordem(l) < 0))], cabem = celular ? 6 : 8;
  return (
    <Bloco capitulo={capitulo} linhas={todas}>
      <Itens>{fila.slice(0, cabem).map((l) => <Item key={l.id} l={l} valor={l.id === "dado:socios" ? l.valor?.replace(/, (?=\d+%)/g, " ") : l.valor} />)}</Itens>
      <MaisItens n={doCapitulo(linhas, capitulo).length - fila.slice(0, cabem).filter((l) => l.capitulo === capitulo).length} capitulo={capitulo} />
    </Bloco>
  );
}

// ---------- sistemas ligados ----------

export const Sistemas = () => <Bloco capitulo="sistemas" largo><ListaDeSistemas /></Bloco>;
function ListaDeSistemas() {
  const { ficha, porId, aoAbrir, hoje } = useCasa(), ordem = { parado: 0, funcionando: 1, manual: 2, nao_tem: 3 };
  const todos = [...(ficha.sistemas ?? [])].sort((a, b) => ordem[a.situacao] - ordem[b.situacao]);
  // Tantas colunas quantas cabem, sem deixar um sistema sozinho na última fileira
  const ref = useRef<HTMLUListElement>(null), larg = useLargura(ref), cabem = Math.max(1, Math.floor((larg + 24) / 224)), porFileira = Math.ceil(todos.length / Math.ceil(todos.length / cabem));
  const faz = (n: number) => (n === 0 ? "hoje" : n === 1 ? "ontem" : `há ${n} dias`);
  return (
    <ul className="pc-sistemas" ref={ref} style={{ gridTemplateColumns: `repeat(${porFileira}, minmax(0, 1fr))` }}>
      {todos.map((s) => {
        const l = porId.get(`sistema:${s.sistema}`);
        return (
          <li key={s.sistema}>
            <button type="button" className="pc-b" onClick={() => aoAbrir({ capitulo: "sistemas", linha: l?.id })}>
              <strong><Ponto s={l?.situacao ?? "info"} />{l?.rotulo ?? s.nome}</strong>
              <span>{s.situacao === "funcionando" && l?.data ? `Funcionando, lido ${faz(diasEntre(l.data, hoje))}` : s.texto}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
