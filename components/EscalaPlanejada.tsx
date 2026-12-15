"use client";

// Escala planejada (06/11/2026): a escala que a casa monta, dia a dia e mês a mês, no mesmo visual da escala
// do RH (PontoEscala). Quem pode mexer (sócio, ou líder do grupo) escolhe um "pincel" na paleta — um horário,
// Folga, Folga compensada, Banco de horas, Férias, Atestado, Licença ou Limpar — e arrasta sobre os dias e as
// pessoas. Cada mudança grava na hora (escala_gravar), pode ser desfeita, e é conferida com a lei
// (lib/escala/regras.ts): o que sai do padrão aparece na hora num aviso, no dia, no nome e no painel de avisos.
// Os dados vêm de escala_dados (só os grupos de quem está vendo); a escala se monta só pela janelinha (o "Copiar do RHiD" saiu, pedido do dono).
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useOcupacao } from "./EscalaOcupacao";
import PontoEscala, { AFASTADOS, ordemDaGrade, type OrdemSetores, type Celula, type ColunaExtra, type Detalhe, type DiaEscala, type ModoEscala, type PessoaEscala } from "./PontoEscala";
import { ANTECEDENCIA, CODIGOS, SPLIT_PADRAO, casaDoDia, localDoCodigo, partesSplit, rotuloSplit, setorNoDestino, siglaDoLocal, VINDOS, type Split, avaliar, horasTxt, jornada, type Aviso, type Codigo, type DiaPlano } from "@/lib/escala/regras";
import { dataBR, hoje, somarDias } from "@/lib/esocial/rh";
import { casaDoLocal, casaPorId } from "@/lib/escala/casas";
import EscalaHistorico from "./EscalaHistorico";
import EscalaCompensas, { prazo, type CompDados, type Compensa, type PessoaComp } from "./EscalaCompensas";
import { ChipsLideres, EditorLideres, useLideranca } from "./EscalaLideres";
import AbasCasas, { AbaEventoContexto, casaGuardada, ordenarCasas } from "./EscalaCasas";
import EscalaEvento from "./EscalaEvento";
import { createPortal } from "react-dom";

type Grupo = { id: string; nome: string; local: string; setor: string; fixo?: boolean; postos?: string[]; lideres: { pessoa_id: string; nome: string; usuario: string }[] };
type PessoaDado = {
  cliente_id: number; id: number; nome: string; grupo_id: string; cargo: string; posicao: number | null; saldo_banco: number | null;
  comp_creditos: number; comp_debitos: number; comp_ajuste: number;
  // Afastado hoje (tipo da justificativa do RHiD): vai para a área "Afastados" no fim do local
  afastado?: string | null;
  // Contratado do RH sem cadastro no relógio (escala_extras, cliente_id = 0)
  fora_do_ponto?: boolean;
  // De qual equipe vem (Ponta Negra: Illusion ou Cicchetti; escala_extras.equipe): marca ao lado do nome, com legenda
  equipe?: string | null;
  // Apelido na escala (escala_apelidos): a linha mostra só ele
  apelido?: string | null;
};
type RealDia = DiaEscala & { cliente_id: number; pessoa_id: number };
type PlanoDia = DiaPlano & { cliente_id: number; pessoa_id: number; dia: string };
// Quem vem de outra casa trabalhar numa casa que a pessoa lidera (29/11/2026; supabase/escala_emprestimo.sql)
type Emprestado = { cliente_id: number; pessoa_id: number; destino: string; origem_local: string; origem_setor: string };
type Dados = { socio: boolean; grupos: Grupo[]; pessoas: PessoaDado[]; real: RealDia[]; planejada: PlanoDia[]; feriados: string[]; emprestados?: Emprestado[] };
// Linha de quem vem de outra casa: chave "<cliente>:<pessoa>@<casa de destino>"; a pessoa de verdade é a parte antes do @
const chaveReal = (k: string) => k.split("@")[0];
const eVindo = (k: string) => k.includes("@");
// Para o PDF e para as horas: na linha de quem vem, só os dias daqui (com horário, como trabalho normal)
// Desde 01/12/2026 o dia daqui pode ser também folga, falta, FC… (o que esta casa marcou): vale como está
const paraEstaCasa = (d?: DiaPlano): DiaPlano | undefined => {
  if (!d?.emprestimo) return d;
  if (d.emprestimo.tipo !== "aqui") return undefined;
  if (!localDoCodigo(d.codigo)) return { codigo: d.codigo, entrada: d.entrada, saida: d.saida, intervalo: d.intervalo };
  return d.entrada && d.saida ? { codigo: "T", entrada: d.entrada, saida: d.saida, intervalo: d.intervalo } : undefined;
};
// Horários prontos da janelinha do bloquinho: cada casa tem os seus (12/12/2026, pedido do dono: criar e excluir na
// própria janelinha). Ficam em escala_horarios_prontos (supabase/escala_horarios_prontos.sql); antes eram fixos aqui
// (HORARIOS_FIXOS) e iguais em todas as casas, mais os 8 horários mais usados da tela.
type HorarioPronto = { id: number; casa: string; entrada: string; saida: string; intervalo: string | null };
// O pincel escolhido na paleta
type Pincel = { codigo: Codigo; entrada?: string; saida?: string; intervalo?: string; rotulo: string; posto?: string; compensa_id?: number; pronto_id?: number };
type Toast = { id: number; nivel: "ok" | "aviso" | "erro"; texto: string; detalhes?: string[]; desfazer?: () => void };
// Escala alternativa (13/12/2026, pedido do dono: "na escala de João Pessoa eu possa ter duas escalas, uma subaba
// com escala alternativa; precisamos imprimir as duas, vamos projetar pra ver"). Uma segunda escala só para planejar
// e comparar, guardada à parte (escala_alternativa, supabase/escala_alternativa.sql): mesmas pessoas e setores, mas
// não mexe na escala de verdade, nas compensas, nos empréstimos nem no ponto. Hoje só nas casas abaixo.
// No mesmo dia: "mais uma escala, então serão 3 no total, e deixe os PDFs separados" = principal + alternativas 1 e 2,
// cada uma com o seu PDF (coluna `escala` = 1 ou 2 no banco).
const CASAS_COM_ALTERNATIVA = new Set(["cicchetti-joao-pessoa"]);
type Cenario = "principal" | "alt1" | "alt2";
const CENARIOS: Cenario[] = ["principal", "alt1", "alt2"];
const numeroAlt = (c: Cenario): 0 | 1 | 2 => (c === "alt1" ? 1 : c === "alt2" ? 2 : 0);
const nomeCenario = (c: Cenario) => (c === "alt1" ? "Escala alternativa 1" : c === "alt2" ? "Escala alternativa 2" : "Escala principal");
const CHAVE_CENARIO = "brasico-escala-cenario";

const MINUSCULAS = new Set(["de", "da", "do", "das", "dos", "e", "di", "del", "von", "van"]);
const nomeProprio = (s: string) =>
  s.toLowerCase().split(/\s+/).map((p, i) => (i > 0 && MINUSCULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
const chaveDe = (c: number, id: number) => `${c}:${id}`;
const horas = (min: number) => `${min < 0 ? "−" : min > 0 ? "+" : ""}${Math.floor(Math.abs(min) / 60)}h${String(Math.abs(min) % 60).padStart(2, "0")}`;
const SEM_GRUPO = "";
const br = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
// Avisos iguais da mesma pessoa (mesma regra e título, em dias diferentes) viram uma linha só
type Grupo_Aviso = Aviso & { vezes: number; todos: string[] };
function agrupar(lista: Aviso[]): Grupo_Aviso[] {
  const m = new Map<string, Grupo_Aviso>();
  for (const a of lista) {
    const k = `${a.chave}|${a.regra}|${a.titulo}`;
    const g = m.get(k);
    if (!g) m.set(k, { ...a, vezes: 1, todos: [...a.dias] });
    else {
      g.vezes++;
      g.todos.push(...a.dias);
      if (a.nivel === "erro") g.nivel = "erro";
    }
  }
  return [...m.values()].map((g) => ({ ...g, todos: [...new Set(g.todos)].sort() }));
}
const resumo = (g: Grupo_Aviso) => (g.vezes > 1 ? `${g.vezes} vezes (${g.todos.slice(0, 6).map(br).join(", ")}${g.todos.length > 6 ? "…" : ""}) — ${g.texto}` : g.texto);

export const MODOS: { id: ModoEscala; nome: string; texto: string }[] = [
  { id: "real", nome: "Ponto (RHiD)", texto: "a escala do relógio e o que foi batido, ao vivo" },
  { id: "planejada", nome: "Planejada", texto: "a escala que a casa monta, com os avisos de lei" },
];
// O modo "comparar" (planejada × batido) saiu da tela em 09/11/2026, a pedido do dono; o código dele continua no PontoEscala

// Troca rápida entre as escalas (topo da aba Escala e da página do líder)
export function ModosEscala({ modo, onMudar, avisos }: { modo: ModoEscala; onMudar: (m: ModoEscala) => void; avisos?: number }) {
  return (
    <div className="ep-modos" role="tablist" aria-label="Qual escala">
      {MODOS.map((m) => (
        <button key={m.id} role="tab" aria-selected={modo === m.id} className={modo === m.id ? "on" : ""} onClick={() => onMudar(m.id)}>
          <span className={`ep-modo-icone m-${m.id}`} aria-hidden="true" />
          <span className="ep-modo-texto"><b>{m.nome}{m.id === "planejada" && avisos ? <i className="ep-modo-n">{avisos}</i> : null}</b><small>{m.texto}</small></span>
        </button>
      ))}
    </div>
  );
}

export default function EscalaPlanejada({ supabase, modo, casa, sincronizar, onAbrirPessoa, cabecalho, recarga = 0, soVer = false }: {
  supabase: SupabaseClient; modo: ModoEscala;
  // Só os grupos desta casa (lib/escala/casas.ts); sem casa = todos os grupos de quem está vendo
  casa?: string;
  // Página do RH (sócio): o local e o setor de cada pessoa, para os grupos acompanharem a escala do RH
  sincronizar?: { cliente_id: number; pessoa_id: number; local: string; setor: string }[];
  onAbrirPessoa?: (chave: string) => void; cabecalho?: ReactNode;
  // Muda quando a organização do Ponto mudou (grupos sincronizados): relê o período da tela
  recarga?: number;
  // Só consulta (o RH, operacao_pessoas.escala_so_ver): sem editar os dias, sem compensas e sem apelido; PDF e avisos ficam
  soVer?: boolean;
}) {
  const aba = useContext(AbaEventoContexto);
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  // Filtro do topo: um botão por local (os setores ficam dentro da grade); "" = todos
  const [grupo, setGrupo] = useState(SEM_GRUPO);
  // Edição no bloquinho: clicar (ou arrastar sobre vários dias) abre a janelinha para escolher o que eles viram
  // emprestimo: os dias são de quem vem de outra casa (só o horário se muda; a casa de origem vem junto)
  const [editor, setEditor] = useState<{ celulas: Celula[]; x: number; y: number; emprestimo?: string } | null>(null);
  const ponteiro = useRef({ x: 0, y: 0 });
  const [outro, setOutro] = useState({ entrada: "08:00", saida: "16:20", intervalo: "12:00-13:00" });
  const [periodo, setPeriodo] = useState<string[]>([]);
  // Dias que as horas e os avisos contam (na visão Mês, o mês que está no meio da tela)
  const [foco, setFoco] = useState<string[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [verAvisos, setVerAvisos] = useState(false);
  // Banco de compensas (escala_compensas_dados): saldo de cada pessoa, feriados a confirmar
  const [comp, setComp] = useState<CompDados | null>(null);
  // Horários prontos de cada casa (escala_horarios_prontos)
  const [prontos, setProntos] = useState<HorarioPronto[]>([]);
  const lerProntos = useCallback(async () => {
    const { data, error } = await supabase.rpc("escala_horarios_prontos_lista");
    if (!error) setProntos((data ?? []) as HorarioPronto[]);
  }, [supabase]);
  useEffect(() => { if (modo === "planejada" && !soVer) lerProntos(); }, [modo, soVer, lerProntos]);
  // Líderes direto na grade: bolinhas no cabeçalho da casa e do setor (só sócios)
  const lid = useLideranca(supabase, !!dados?.socio && modo === "planejada");
  const [lidEditor, setLidEditor] = useState<{ local: string; setor: string | null; x: number; y: number } | null>(null);
  // Apelido: clicar no nome abre a caixinha para escrever
  const [apelidoDe, setApelidoDe] = useState<{ chave: string; nome: string; apelido: string; x: number; y: number } | null>(null);
  const lidos = useRef<{ de: string; ate: string } | null>(null);
  const sincronizado = useRef(false);
  // Escala alternativa: qual está aberta (lembrada no aparelho) e os dias dela. Só é lida depois de aberta uma vez.
  const [cenario, setCenarioEstado] = useState<Cenario>("principal");
  useEffect(() => { try { const c = localStorage.getItem(CHAVE_CENARIO); if (c === "alt1" || c === "alt2") setCenarioEstado(c); } catch {} }, []);
  const setCenario = (c: Cenario) => { setCenarioEstado(c); try { localStorage.setItem(CHAVE_CENARIO, c); } catch {} };
  // Os dias de cada alternativa (1 e 2); cada uma só é lida depois de aberta uma vez
  const [alts, setAlts] = useState<Record<1 | 2, PlanoDia[]>>({ 1: [], 2: [] });
  const altLido = useRef(new Set<1 | 2>());
  const agora = hoje();

  // ---------- Dados ----------
  const juntar = useCallback((novo: Dados, de: string, ate: string) => {
    setDados((v) => {
      if (!v) return novo;
      const fora = (d: string) => d < de || d > ate;
      // Lido em trechos: quem vem de outra casa num trecho não pode sumir quando o trecho seguinte chega
      const chaveP = (p: PessoaDado) => chaveDe(p.cliente_id, p.id);
      const chaveE = (e: Emprestado) => `${e.cliente_id}:${e.pessoa_id}@${e.destino}`;
      const novasP = new Set(novo.pessoas.map(chaveP));
      const novosE = new Set((novo.emprestados ?? []).map(chaveE));
      return {
        ...novo,
        pessoas: [...novo.pessoas, ...v.pessoas.filter((p) => !novasP.has(chaveP(p)) && (v.emprestados ?? []).some((e) => chaveDe(e.cliente_id, e.pessoa_id) === chaveP(p)))],
        emprestados: [...(novo.emprestados ?? []), ...(v.emprestados ?? []).filter((e) => !novosE.has(chaveE(e)))],
        real: [...v.real.filter((x) => fora(x.dia)), ...novo.real],
        planejada: [...v.planejada.filter((x) => fora(x.dia)), ...novo.planejada],
        feriados: [...new Set([...v.feriados.filter(fora), ...novo.feriados])],
      };
    });
  }, []);
  // Banco ocupado (13/12/2026): quando ele cancela a leitura por tempo (57014), tenta de novo duas vezes; a
  // atualização ao vivo (silenciosa) não troca a tela por um erro — fica a última leitura boa.
  const ler = useCallback(async (de: string, ate: string, silencioso = false) => {
    for (let tentativa = 0; ; tentativa++) {
      const { data, error } = await supabase.rpc("escala_dados", { p_de: de, p_ate: ate });
      if (!error) {
        setErro("");
        juntar(data as Dados, de, ate);
        return;
      }
      const tempo = error.code === "57014" || /statement timeout/i.test(error.message);
      if (tempo && tentativa < 2) { await new Promise((r) => setTimeout(r, 1500 * (tentativa + 1))); continue; }
      if (!silencioso) setErro(tempo ? "O banco está ocupado e a escala não carregou. Tente de novo em instantes." : error.message);
      return;
    }
  }, [supabase, juntar]);
  const lerAlt = useCallback(async (de: string, ate: string, n: 1 | 2) => {
    const { data, error } = await supabase.rpc("escala_alternativa_dados", { p_de: de, p_ate: ate, p_escala: n });
    if (error) return;
    setAlts((v) => ({ ...v, [n]: [...v[n].filter((x) => x.dia < de || x.dia > ate), ...((data ?? []) as PlanoDia[])] }));
  }, [supabase]);
  // Ontem e hoje ao vivo: no máximo uma vez por minuto e só com a aba visível (antes cada leitura do RHiD e o
  // relógio de 1 minuto liam cada um por conta, em toda aba aberta)
  const ultimaViva = useRef(0);
  const lerAoVivo = useCallback(() => {
    if (typeof document !== "undefined" && document.hidden) return;
    if (Date.now() - ultimaViva.current < 55000) return;
    ultimaViva.current = Date.now();
    ler(somarDias(hoje(), -1), hoje(), true);
  }, [ler]);

  // Lê o período da tela com 2 semanas antes e 1 depois (as regras olham os dias vizinhos)
  const garantir = useCallback(async (de: string, ate: string) => {
    const a = somarDias(de, -14), b = somarDias(ate, 7);
    const l = lidos.current;
    if (l && a >= l.de && b <= l.ate) return;
    if (sincronizar && !sincronizado.current) {
      sincronizado.current = true;
      await supabase.rpc("escala_membros_sincronizar", { p_itens: sincronizar });
    }
    lidos.current = l ? { de: a < l.de ? a : l.de, ate: b > l.ate ? b : l.ate } : { de: a, ate: b };
    // Lê em trechos de até 31 dias (a função aceita 75, mas um trecho grande passava do tempo do banco quando ele está ocupado)
    for (let x = a; x <= b; x = somarDias(x, 31)) {
      const y = somarDias(x, 30) < b ? somarDias(x, 30) : b;
      await ler(x, y);
      for (const n of altLido.current) await lerAlt(x, y, n);
    }
  }, [ler, lerAlt, supabase, sincronizar]);

  // Ordem dos setores de cada casa (escala_setores_ordem), a mesma do Ponto
  const [ordemSetores, setOrdemSetores] = useState<OrdemSetores>(new Map());
  useEffect(() => {
    supabase.from("escala_setores_ordem").select("local,setor,posicao").then(({ data }) =>
      setOrdemSetores(new Map(((data ?? []) as { local: string; setor: string; posicao: number }[]).map((o) => [`${o.local}|${o.setor}`, o.posicao]))));
  }, [supabase, recarga]);
  const lerComp = useCallback(async () => {
    const { data } = await supabase.rpc("escala_compensas_dados");
    if (data) setComp(data as CompDados);
  }, [supabase]);
  useEffect(() => { lerComp(); }, [lerComp, recarga]);

  // A organização do Ponto mudou: relê o período que está na tela
  const periodoRef = useRef<string[]>([]);
  const mudarPeriodo = useCallback((ds: string[]) => { periodoRef.current = ds; setPeriodo(ds); }, []);
  useEffect(() => {
    if (!recarga) return;
    const ps = periodoRef.current;
    lidos.current = null;
    if (ps.length) garantir(ps[0], ps[ps.length - 1]);
  }, [recarga]); // eslint-disable-line react-hooks/exhaustive-deps

  // Onde o dedo/mouse soltou (a janelinha abre ali)
  useEffect(() => {
    const f = (e: PointerEvent) => { ponteiro.current = { x: e.clientX, y: e.clientY }; };
    window.addEventListener("pointerup", f, true);
    return () => window.removeEventListener("pointerup", f, true);
  }, []);

  // A leitura do RHiD a cada minuto: recarrega ontem e hoje quando termina
  useEffect(() => {
    const ch = supabase.channel("escala-planejada")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rhid_execucoes" }, (m) => {
        if ((m.new as { status?: string }).status === "ok") lerAoVivo();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [supabase, lerAoVivo]);

  // Ponto ao vivo para quem não é sócio (o aviso do RHiD acima só chega para sócios): relê ontem e hoje a cada minuto;
  // ao voltar para a aba, relê se a última leitura ficou velha
  useEffect(() => {
    const voltar = () => { if (!document.hidden) lerAoVivo(); };
    document.addEventListener("visibilitychange", voltar);
    const t = modo === "real" ? setInterval(lerAoVivo, 60000) : undefined;
    return () => { document.removeEventListener("visibilitychange", voltar); if (t) clearInterval(t); };
  }, [modo, lerAoVivo]);

  // ---------- Montagem ----------
  const grupos = useMemo(() => (dados?.grupos ?? []).filter((g) => !casa || casaDoLocal(g.local) === casa), [dados?.grupos, casa]);
  const grupoDe = useMemo(() => new Map(grupos.map((g) => [g.id, g])), [grupos]);
  const daCasa = (dados?.pessoas ?? []).filter((p) => grupoDe.has(p.grupo_id));
  // Um botão por local no topo (antes era um por local + setor: ficava comprido demais)
  const locais = useMemo(() => {
    const m = new Map<string, { local: string; pessoas: number; lideres: string[] }>();
    for (const g of grupos) if (!m.has(g.local)) m.set(g.local, { local: g.local, pessoas: 0, lideres: [] });
    for (const p of daCasa) { const l = m.get(grupoDe.get(p.grupo_id)?.local ?? ""); if (l) l.pessoas++; }
    for (const g of grupos) for (const l of g.lideres) { const x = m.get(g.local)!; if (!x.lideres.includes(l.nome)) x.lideres.push(l.nome); }
    // Ordem das abas e escolha guardada: as mesmas do ponto oficial (components/EscalaCasas.tsx)
    // Casa nova ainda sem ninguém (Ponta Negra) aparece pelos grupos fixos, para receber a equipe
    return ordenarCasas([...m.values()].filter((l) => l.pessoas > 0 || grupos.some((g) => g.fixo && g.local === l.local)));
  }, [grupos, grupoDe, daCasa]);
  const abaPronta = useRef(false);
  useEffect(() => {
    if (abaPronta.current || locais.length < 2) return;
    abaPronta.current = true;
    setGrupo(casaGuardada(locais.map((l) => l.local)));
  }, [locais]);
  const vistas = daCasa.filter((p) => !grupo || grupoDe.get(p.grupo_id)?.local === grupo)
    .slice().sort((a, b) => (a.posicao ?? 1e6) - (b.posicao ?? 1e6) || a.nome.localeCompare(b.nome));
  const realDe = useMemo(() => {
    const m = new Map<string, Map<string, DiaEscala>>();
    for (const d of dados?.real ?? []) {
      const k = chaveDe(d.cliente_id, d.pessoa_id);
      if (!m.has(k)) m.set(k, new Map());
      m.get(k)!.set(d.dia, d);
    }
    return m;
  }, [dados?.real]);
  // Subaba Principal | Alternativa: só na escala editável e com a aba de uma casa que tem a alternativa aberta
  const temAlternativa = modo === "planejada" && !!grupo && CASAS_COM_ALTERNATIVA.has(casaDoLocal(grupo));
  const numAlt = temAlternativa ? numeroAlt(cenario) : 0;
  const usaAlt = numAlt !== 0;
  // Abriu uma alternativa: lê os dias dela no período já lido (daqui em diante o garantir lê junto)
  useEffect(() => {
    if (!numAlt || altLido.current.has(numAlt) || !lidos.current) return;
    altLido.current.add(numAlt);
    const { de, ate } = lidos.current;
    (async () => { for (let x = de; x <= ate; x = somarDias(x, 31)) await lerAlt(x, somarDias(x, 30) < ate ? somarDias(x, 30) : ate, numAlt); })();
  }, [numAlt, lerAlt, dados]);
  const plano = useMemo(() => {
    const m = new Map<string, Map<string, DiaPlano>>();
    for (const d of (numAlt ? alts[numAlt] : dados?.planejada) ?? []) {
      const k = chaveDe(d.cliente_id, d.pessoa_id);
      if (!m.has(k)) m.set(k, new Map());
      m.get(k)!.set(d.dia, { codigo: d.codigo, entrada: d.entrada, saida: d.saida, intervalo: d.intervalo, obs: d.obs, posto: d.posto, emprestado_para: usaAlt ? null : d.emprestado_para ?? null });
    }
    return m;
  }, [dados?.planejada, alts, numAlt, usaAlt]);
  const feriados = useMemo(() => new Set(dados?.feriados ?? []), [dados?.feriados]);
  // Ocupação do hotel no cabeçalho dos dias (aba Filha da Lua ou Sempre Vivo; components/EscalaOcupacao.ts)
  // Quem lidera uma casa só não tem abas (grupo fica vazio): vale a casa dele
  const ocupacao = useOcupacao(supabase, grupo || (locais.length === 1 ? locais[0].local : ""), periodo);
  const pessoaDe = useMemo(() => new Map((dados?.pessoas ?? []).map((p) => [chaveDe(p.cliente_id, p.id), p])), [dados?.pessoas]);

  const proprias: PessoaEscala[] = vistas.map((p) => {
    const g = grupoDe.get(p.grupo_id);
    return {
      chave: chaveDe(p.cliente_id, p.id), nome: p.apelido || nomeProprio(p.nome), completo: nomeProprio(p.nome), cargo: p.cargo ? nomeProprio(p.cargo) : "",
      // Espelho do Ponto: quem o RHiD afasta hoje fica na área "Afastados" no fim do local
      local: g?.local ?? "", setor: p.afastado ? AFASTADOS : g?.setor ?? "", dias: realDe.get(chaveDe(p.cliente_id, p.id)) ?? new Map(),
      hoje: p.afastado ? { texto: `Afastado (${p.afastado})`, classe: "afastado" } : undefined,
      // Quem tem equipe (Ponta Negra, casa ainda sem ponto) mostra a equipe no lugar do "fora do ponto"
      obs: p.fora_do_ponto && !p.equipe ? "fora do ponto" : undefined,
      equipe: p.equipe ?? undefined,
    };
  });

  // Quem vem de outra casa (29/11/2026, pedido do dono): nos dias marcados com o código desta casa na escala de
  // origem, a pessoa aparece aqui — no mesmo setor, se esta casa tiver um com o mesmo nome, senão em "Vindos de
  // outras casas" — para o líder daqui pôr o horário. Só aparece se tiver dia emprestado no período da tela.
  const vindos = useMemo(() => {
    const setores = new Set(grupos.map((g) => `${g.local}|${g.setor}`));
    const vistos = new Set<string>();
    // Na escala alternativa só a equipe da casa (os empréstimos são da escala de verdade)
    if (usaAlt) return [];
    return (dados?.emprestados ?? []).filter((e) => {
      const k = `${e.cliente_id}:${e.pessoa_id}@${e.destino}`;
      if (vistos.has(k)) return false;
      vistos.add(k);
      if (casa && casaDoLocal(e.destino) !== casa) return false;
      if (grupo && e.destino !== grupo) return false;
      if (!grupos.some((g) => g.local === e.destino)) return false;
      const dias = plano.get(chaveDe(e.cliente_id, e.pessoa_id));
      return periodo.some((d) => casaDoDia(dias?.get(d)) === e.destino);
    }).map((e) => ({
      ...e, chave: `${e.cliente_id}:${e.pessoa_id}@${e.destino}`, real: chaveDe(e.cliente_id, e.pessoa_id),
      setor: setorNoDestino(e.origem_setor, pessoaDe.get(chaveDe(e.cliente_id, e.pessoa_id))?.cargo ?? "",
        [...setores].filter((s) => s.startsWith(`${e.destino}|`)).map((s) => s.slice(e.destino.length + 1))),
    }));
  }, [dados?.emprestados, grupos, casa, grupo, plano, periodo, pessoaDe, usaAlt]);
  const linhasVindos: PessoaEscala[] = vindos.flatMap((v) => {
    const p = pessoaDe.get(v.real);
    if (!p) return [];
    return [{
      chave: v.chave, nome: p.apelido || nomeProprio(p.nome), completo: nomeProprio(p.nome), cargo: p.cargo ? nomeProprio(p.cargo) : "",
      local: v.destino, setor: v.setor, dias: realDe.get(v.real) ?? new Map(), obs: `vem de ${v.origem_local}`,
    }];
  });
  const pessoas: PessoaEscala[] = [...proprias, ...linhasVindos];
  // O plano da tela: o de sempre + a linha de quem vem (os dias daqui com o horário; os outros, apagados)
  const planoTela = useMemo(() => {
    if (!vindos.length) return plano;
    const m = new Map(plano);
    for (const v of vindos) {
      const emp = { sigla: siglaDoLocal(v.origem_local), casa: v.origem_local };
      const n = new Map<string, DiaPlano>();
      for (const [d, x] of plano.get(v.real) ?? []) n.set(d, { ...x, emprestimo: { ...emp, tipo: casaDoDia(x) === v.destino ? "aqui" : "fora" } });
      for (const d of periodo) if (!n.has(d)) n.set(d, { codigo: "", emprestimo: { ...emp, tipo: "fora" } });
      m.set(v.chave, n);
    }
    return m;
  }, [plano, vindos, periodo]);

  // Grupos criados à mão ainda sem ninguém (Reservas, Financeiro…): aparecem vazios, como no Ponto
  const gruposVazios = grupos.filter((g) => g.fixo && !daCasa.some((p) => p.grupo_id === g.id) && (!grupo || g.local === grupo))
    .map((g) => ({ local: g.local, setor: g.setor }));

  // Avisos de lei de cada pessoa (só os que tocam o período da tela contam no painel)
  const avisos = useMemo(() => {
    const m = new Map<string, Aviso[]>();
    for (const p of pessoas) m.set(p.chave, avaliar(p.chave, p.nome, planoTela.get(p.chave) ?? new Map(), feriados));
    return m;
  }, [pessoas, planoTela, feriados]);
  const diasTela = foco.length ? foco : periodo;
  const naTela = new Set(diasTela);
  const avisosTela = [...avisos.values()].flat().filter((a) => a.dias.some((d) => naTela.has(d)));
  const agrupados = agrupar(avisosTela.filter((a) => a.nivel !== "info"));
  const erros = agrupados.filter((a) => a.nivel === "erro");
  const atencoes = agrupados.filter((a) => a.nivel === "aviso");
  const planejadosTela = pessoas.reduce((t, p) => t + diasTela.filter((d) => paraEstaCasa(planoTela.get(p.chave)?.get(d))?.codigo).length, 0);

  // Horários prontos da janelinha: os da casa de cada dia escolhido (quem vem de outra casa: a casa onde trabalha no dia)
  const casaDaChave = (k: string) => casaDoLocal(eVindo(k) ? k.split("@")[1] : grupoDe.get(pessoaDe.get(k)?.grupo_id ?? "")?.local ?? "");
  function casasDe(celulas: Celula[]) {
    return [...new Set(celulas.map((c) => casaDaChave(c.chave)))];
  }
  function horariosDe(celulas: Celula[]): Pincel[] {
    const casas = new Set(casasDe(celulas));
    const vistos = new Set<string>();
    return prontos.filter((h) => casas.has(h.casa)).filter((h) => {
      const k = `${h.entrada}-${h.saida}|${h.intervalo ?? ""}`;
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    }).map((h) => ({ codigo: "T" as Codigo, entrada: h.entrada, saida: h.saida, intervalo: h.intervalo ?? undefined, rotulo: `${h.entrada}–${h.saida}`,
      pronto_id: casas.size === 1 ? h.id : undefined }))
      .sort((a, b) => (a.entrada ?? "").localeCompare(b.entrada ?? "") || (a.saida ?? "").localeCompare(b.saida ?? ""));
  }
  async function criarPronto(casaId: string, h: { entrada: string; saida: string; intervalo?: string }) {
    const { error } = await supabase.rpc("escala_horario_pronto_criar", { p_casa: casaId, p_entrada: h.entrada, p_saida: h.saida, p_intervalo: h.intervalo ?? null });
    if (error) return avisar({ nivel: "erro", texto: `Não guardou: ${error.message}` });
    await lerProntos();
    avisar({ nivel: "ok", texto: `Horário ${h.entrada}–${h.saida} guardado nos prontos de ${casaPorId(casaId)?.nome ?? "a casa"}` });
  }
  async function excluirPronto(id: number) {
    const h = prontos.find((x) => x.id === id);
    const { error } = await supabase.rpc("escala_horario_pronto_arquivar", { p_id: id });
    if (error) return avisar({ nivel: "erro", texto: `Não excluiu: ${error.message}` });
    setProntos((v) => v.filter((x) => x.id !== id));
    avisar({ nivel: "ok", texto: `Horário ${h ? `${h.entrada}–${h.saida} ` : ""}tirado dos prontos${h ? ` de ${casaPorId(h.casa)?.nome ?? "a casa"}` : ""}` });
  }

  // ---------- Avisos na tela ----------
  const toastId = useRef(0);
  function avisar(t: Omit<Toast, "id">) {
    const id = ++toastId.current;
    setToasts((v) => [...v.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((v) => v.filter((x) => x.id !== id)), t.nivel === "ok" ? 5000 : 12000);
  }

  // ---------- Gravar ----------
  async function gravar(itens: { cliente_id: number; pessoa_id: number; dia: string; codigo: Codigo; entrada?: string | null; saida?: string | null; intervalo?: string | null; posto?: string | null; compensa_id?: number | null; emprestado_para?: string | null }[], naAlternativa: 0 | 1 | 2 = numAlt) {
    // Escala alternativa (1 ou 2): grava à parte, sem compensa nem empréstimo
    if (naAlternativa) {
      const n = naAlternativa;
      const limpos = itens.map(({ compensa_id: _c, emprestado_para: _e, ...i }) => i);
      setAlts((v) => ({ ...v, [n]: [
        ...v[n].filter((x) => !limpos.some((i) => i.cliente_id === x.cliente_id && i.pessoa_id === x.pessoa_id && i.dia === x.dia)),
        ...limpos.filter((i) => i.codigo).map((i) => ({ ...i, obs: "" })),
      ] }));
      const { error } = await supabase.rpc("escala_alternativa_gravar", { p_itens: limpos, p_escala: n });
      if (error) {
        avisar({ nivel: "erro", texto: `Não salvou na ${nomeCenario(n === 1 ? "alt1" : "alt2").toLowerCase()}: ${error.message}` });
        const dias = limpos.map((i) => i.dia).sort();
        if (dias.length) lerAlt(dias[0], dias[dias.length - 1] < somarDias(dias[0], 75) ? dias[dias.length - 1] : somarDias(dias[0], 75), n);
        return false;
      }
      return true;
    }
    // Na tela na hora; no banco em seguida
    setDados((v) => v && {
      ...v,
      planejada: [
        ...v.planejada.filter((x) => !itens.some((i) => i.cliente_id === x.cliente_id && i.pessoa_id === x.pessoa_id && i.dia === x.dia)),
        ...itens.filter((i) => i.codigo).map((i) => ({ ...i, obs: "" })),
      ],
    });
    const { data: gravados, error } = await supabase.rpc("escala_gravar", { p_itens: itens });
    lerComp();
    // Relê só os dias que tentou gravar (o resto da tela não mudou)
    const reler = () => {
      const dias = itens.map((i) => i.dia).sort();
      if (dias.length) ler(dias[0], dias[dias.length - 1] < somarDias(dias[0], 75) ? dias[dias.length - 1] : somarDias(dias[0], 75));
    };
    if (error) {
      avisar({ nivel: "erro", texto: `Não salvou: ${error.message}` });
      reler();
      return false;
    }
    // Trava do empréstimo (14/12/2026): o banco mantém o horário ou a folga que a outra casa montou
    const mantidos = typeof gravados === "number" ? itens.length - gravados : 0;
    if (mantidos > 0) {
      avisar({ nivel: "aviso", texto: `${mantidos === 1 ? "1 dia ficou" : `${mantidos} dias ficaram`} como a outra casa montou: quem está emprestado tem o horário e a folga feitos lá. Para trazer a pessoa de volta, marque o dia aqui com horário ou folga.` });
      reler();
    }
    return true;
  }

  const compDe = useMemo(() => new Map((comp?.pessoas ?? []).map((x) => [chaveDe(x.cliente_id, x.id), x] as [string, PessoaComp])), [comp]);
  // FC só com compensa em aberto: quantas FC novas cada pessoa ganharia × quantas compensas ela tem
  // Conta só as compensas que valem nos dias escolhidos (feriado até 30 dias depois do primeiro dia)
  function fcSemSaldo(celulas: Celula[]) {
    const novas = new Map<string, { n: number; dia: string }>();
    for (const c of celulas) if (plano.get(chaveReal(c.chave))?.get(c.dia)?.codigo !== "FC") {
      const x = novas.get(chaveReal(c.chave));
      novas.set(chaveReal(c.chave), { n: (x?.n ?? 0) + 1, dia: !x || c.dia < x.dia ? c.dia : x.dia });
    }
    const faltam = [...novas].filter(([k, x]) => x.n > abertasNoDia(k, x.dia).length);
    return faltam.map(([k]) => pessoas.find((p) => chaveReal(p.chave) === k)?.nome.split(" ")[0] ?? "");
  }
  // Compensa que a FC deste dia usa, e as que a pessoa pode usar no dia: em aberto, de feriado até 30 dias depois do
  // dia (a folga pode vir até 30 dias antes do feriado; 30/11/2026, caso da Camila) ou saldo lançado
  const usadaNoDia = (chave: string, dia: string) => compDe.get(chaveReal(chave))?.compensas.find((x) => x.situacao === "usada" && x.usada_dia === dia) ?? null;
  const abertasNoDia = (chave: string, dia: string) => compDe.get(chaveReal(chave))?.compensas.filter((x) => x.situacao === "aberta" && (!x.feriado || x.feriado <= somarDias(dia, 30))) ?? [];
  // Feriados entre os dias escolhidos: o que já se disse (trabalhou → compensa) de cada um
  function feriadosDe(celulas: Celula[]) {
    return celulas.filter((c) => feriados.has(c.dia)).map((c) => {
      const x = compDe.get(chaveReal(c.chave))?.compensas.find((k) => k.origem === "feriado" && k.feriado === c.dia);
      return { celula: c, passou: c.dia <= agora, compensa: x && x.situacao !== "cancelada" ? x : null, naoTrabalhou: x?.situacao === "cancelada" };
    });
  }
  async function marcarFeriado(celulas: Celula[], trabalhou: boolean) {
    setEditor(null);
    for (const c of celulas) {
      const p = pessoaDe.get(chaveReal(c.chave));
      if (!p) continue;
      const { error } = await supabase.rpc("escala_compensa_feriado", { p_cliente: p.cliente_id, p_pessoa: p.id, p_feriado: c.dia, p_trabalhou: trabalhou });
      if (error) { avisar({ nivel: "erro", texto: error.message }); break; }
    }
    await lerComp();
    avisar({ nivel: "ok", texto: trabalhou ? `${celulas.length === 1 ? "Compensa lançada" : `${celulas.length} compensas lançadas`}: vale 60 dias` : "Marcado: não trabalhou no feriado" });
  }

  // Onde a pessoa fica no dia, nos grupos que revezam (escala_grupos.postos): só quando todos os escolhidos têm postos
  // Split só no Cicchetti Centro (pedido do dono): todos os escolhidos precisam ser de lá
  function splitDe(celulas: Celula[]) {
    const ks = [...new Set(celulas.map((c) => c.chave))];
    // Quem vem de outra casa: vale a casa onde trabalha no dia (a parte depois do @)
    return ks.length > 0 && ks.every((k) => casaDaChave(k) === "cicchetti-centro");
  }
  // Treinamento só no Cicchetti João Pessoa (12/12/2026, pedido do dono)
  function treinoDe(celulas: Celula[]) {
    const ks = [...new Set(celulas.map((c) => c.chave))];
    return ks.length > 0 && ks.every((k) => casaDaChave(k) === "cicchetti-joao-pessoa");
  }
  function postosDe(celulas: Celula[]) {
    const listas = [...new Set(celulas.map((c) => c.chave))].map((k) => grupoDe.get(pessoaDe.get(k)?.grupo_id ?? "")?.postos ?? []);
    if (!listas.length || listas.some((l) => !l.length)) return [];
    return [...new Set(listas.flat())];
  }

  function pintar(celulas: Celula[]) {
    if (!celulas.length) return;
    const { x, y } = ponteiro.current;
    // Quem vem de outra casa: aqui se edita tudo nos dias emprestados (01/12/2026); os outros são da escala de origem
    const vindas = celulas.filter((c) => eVindo(c.chave));
    if (vindas.length) {
      const aqui = vindas.filter((c) => planoTela.get(c.chave)?.get(c.dia)?.emprestimo?.tipo === "aqui");
      const origem = planoTela.get(vindas[0].chave)?.get(vindas[0].dia)?.emprestimo?.casa ?? "a casa de origem";
      if (!aqui.length) return avisar({ nivel: "aviso", texto: `Neste dia a pessoa está na escala de ${origem}: só lá se muda.` });
      if (aqui.length < celulas.length) avisar({ nivel: "aviso", texto: `Só os dias em que a pessoa trabalha aqui foram escolhidos (${aqui.length} de ${celulas.length}).` });
      return setEditor({ celulas: aqui, x, y, emprestimo: origem });
    }
    setEditor({ celulas, x, y });
  }

  async function aplicar(celulas: Celula[], pincel: Pincel) {
    setEditor(null);
    // A escala onde se mexeu (o Desfazer volta nela, mesmo que a subaba mude depois)
    const naAlt = numAlt;
    const antes = new Map<string, Aviso[]>();
    for (const c of celulas) if (!antes.has(c.chave)) antes.set(c.chave, avisos.get(c.chave) ?? []);
    const itens = celulas.map((c) => {
      const p = pessoaDe.get(chaveReal(c.chave))!;
      // Dia de quem vem de outra casa (01/12/2026): esta casa escolhe tudo e o dia continua dela (emprestado_para).
      // "Trabalha" vira o código desta casa com o horário (FL 08:00–16:20); "Deixar sem escala" volta a "falta pôr
      // o horário" (o código da casa, sem horário): só a escala de origem devolve a pessoa.
      const vem = eVindo(c.chave);
      const destino = vem ? c.chave.split("@")[1] : null;
      const hora = pincel.codigo === "T";
      return {
        cliente_id: p.cliente_id, pessoa_id: p.id, dia: c.dia,
        codigo: destino ? (hora || !pincel.codigo ? siglaDoLocal(destino) as Codigo : pincel.codigo) : pincel.codigo,
        emprestado_para: destino,
        entrada: hora ? pincel.entrada ?? null : null, saida: hora ? pincel.saida ?? null : null,
        intervalo: hora ? pincel.intervalo ?? null : null,
        posto: hora && !vem ? pincel.posto ?? "" : "",
        // FC com a compensa escolhida no bloquinho (sem escolha, o banco usa a mais antiga)
        compensa_id: pincel.codigo === "FC" ? pincel.compensa_id ?? null : null,
      };
    }).filter((i) => {
      // Não grava o que já está igual
      const d = plano.get(chaveDe(i.cliente_id, i.pessoa_id))?.get(i.dia);
      const trocaCompensa = i.codigo === "FC" && i.compensa_id != null && usadaNoDia(chaveDe(i.cliente_id, i.pessoa_id), i.dia)?.id !== i.compensa_id;
      const comHora = i.codigo === "T" || !!localDoCodigo(i.codigo);
      return (d?.codigo ?? "") !== i.codigo || trocaCompensa || (casaDoDia(d) ?? null) !== (casaDoDia(i) ?? null) || (comHora && ((d?.entrada ?? null) !== i.entrada || (d?.saida ?? null) !== i.saida || (d?.intervalo ?? null) !== i.intervalo || (d?.posto ?? "") !== i.posto));
    });
    if (!itens.length) return;
    const desfazer = itens.map((i) => {
      const d = plano.get(chaveDe(i.cliente_id, i.pessoa_id))?.get(i.dia);
      return { cliente_id: i.cliente_id, pessoa_id: i.pessoa_id, dia: i.dia, codigo: (d?.codigo ?? "") as Codigo, entrada: d?.entrada ?? null, saida: d?.saida ?? null, intervalo: d?.intervalo ?? null, posto: d?.posto ?? "",
        emprestado_para: d?.emprestado_para ?? null,
        compensa_id: d?.codigo === "FC" ? usadaNoDia(chaveDe(i.cliente_id, i.pessoa_id), i.dia)?.id ?? null : null };
    });
    const ok = await gravar(itens, naAlt);
    if (!ok) return;

    // Conferir de novo só quem mudou e avisar o que apareceu de novo
    const novoPlano = new Map(plano);
    for (const i of itens) {
      const k = chaveDe(i.cliente_id, i.pessoa_id);
      const m = new Map(novoPlano.get(k) ?? []);
      m.set(i.dia, { codigo: i.codigo, entrada: i.entrada, saida: i.saida, intervalo: i.intervalo, emprestado_para: i.emprestado_para });
      novoPlano.set(k, m);
    }
    const novos: Aviso[] = [];
    for (const [k, velhos] of antes) {
      const p = pessoas.find((x) => x.chave === k);
      if (!p) continue;
      const agoraAv = avaliar(k, p.nome, novoPlano.get(chaveReal(k)) ?? new Map(), feriados).filter((a) => a.nivel !== "info");
      novos.push(...agoraAv.filter((a) => !velhos.some((v) => v.regra === a.regra && v.texto === a.texto)));
    }
    const curtos = itens.some((i) => i.dia >= agora && i.dia < somarDias(agora, ANTECEDENCIA.dias));
    const grupos_ = agrupar(novos);
    const detalhes = [
      ...grupos_.slice(0, 4).map((a) => `${a.nome.split(" ")[0]} — ${a.titulo}: ${resumo(a)} (${a.lei})`),
      ...(grupos_.length > 4 ? [`e mais ${grupos_.length - 4} no painel de avisos`] : []),
      ...(curtos ? [`Mudança com menos de ${ANTECEDENCIA.dias} dias: combine com a pessoa e registre o aceite (${ANTECEDENCIA.lei}).`] : []),
    ];
    const n = itens.length;
    avisar({
      nivel: novos.some((a) => a.nivel === "erro") ? "erro" : novos.length || curtos ? "aviso" : "ok",
      texto: grupos_.length ? `Salvo, mas ${grupos_.length === 1 ? "apareceu 1 aviso" : `apareceram ${grupos_.length} avisos`}` : `${n} ${n === 1 ? "dia salvo" : "dias salvos"}`,
      detalhes, desfazer: () => gravar(desfazer, naAlt).then((x) => x && avisar({ nivel: "ok", texto: "Desfeito" })),
    });
  }





  // Esc fecha a janelinha
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setEditor(null);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  // ---------- Colunas a mais ----------
  // Comp. e Banco vêm do RHiD: só para sócios (o líder não vê nada do RHiD)
  // Comp. = compensas em aberto do banco de compensas (todos veem); Banco = banco de horas do RHiD (só sócios)
  const colunas: ColunaExtra[] = modo === "real" ? [] : [
    {
      titulo: "Comp.", dica: "Compensas em aberto: feriados trabalhados ainda sem a folga compensada (FC)",
      valor: (p) => {
        const c = compDe.get(chaveReal(p.chave));
        const ab = c?.compensas.filter((x) => x.situacao === "aberta") ?? [];
        if (!ab.length) return <span className="muted">0</span>;
        const pior = ab.some((x) => prazo(x, comp!.hoje) === "vencida") ? " vencida" : ab.some((x) => prazo(x, comp!.hoje) === "vencendo") ? " vencendo" : "";
        return <span className={`ep-comp deve${pior}`}>{ab.length}</span>;
      },
      // Ao passar o mouse: cada compensa em aberto, de qual feriado (ou saldo lançado) e até quando vale
      detalhe: (p) => (compDe.get(chaveReal(p.chave))?.compensas.filter((x) => x.situacao === "aberta") ?? []).map((x) => ({
        rotulo: x.feriado ? "Feriado" : "Saldo",
        texto: `${descreverCompensa(x)}${x.vence_em ? ` · ${prazo(x, comp!.hoje) === "vencida" ? "venceu em" : "vale até"} ${dataBR(x.vence_em)}` : ""}`,
      })),
    },
    ...(dados?.socio ? [{
      titulo: "Banco", dica: "Saldo do banco de horas no RHiD",
      valor: (p: PessoaEscala) => {
        const sb = pessoaDe.get(p.chave)?.saldo_banco;
        return sb == null ? <span className="muted">—</span> : <span className={sb < 0 ? "es-ruim" : ""}>{horas(sb)}</span>;
      },
    }] : []),
  ];

  // De onde vem uma compensa: o feriado (com o nome) ou o saldo lançado à mão (com o motivo)
  const nomeDoFeriado = (d: string) => comp?.feriados.find((f) => f.dia === d)?.nome ?? "feriado";
  const descreverCompensa = (x: Compensa) => (x.feriado ? `${nomeDoFeriado(x.feriado)} (${dataBR(x.feriado)})` : `lançado à mão${x.motivo ? `: ${x.motivo}` : ""}`);
  // Linhas a mais no balão de cada dia: o feriado e o que foi marcado nele, e de qual compensa é a folga FC
  const detalheDia = (k: string, dia: string): Detalhe[] => {
    const out: Detalhe[] = [];
    // Empréstimo entre as casas: de onde a pessoa vem, ou para onde vai
    const pd = planoTela.get(k)?.get(dia);
    const destino = localDoCodigo(pd?.codigo);
    if (pd?.emprestimo?.tipo === "aqui") out.push({ rotulo: "Vem de", texto: `${pd.emprestimo.casa} · este dia é da escala daqui; para devolver, a escala de lá muda o dia` });
    else if (pd?.emprestimo?.tipo === "fora") out.push({ rotulo: "Neste dia", texto: `na escala de ${pd.emprestimo.casa}` });
    else if (destino) out.push({ rotulo: "Outra casa", texto: pd?.entrada ? `trabalha em ${destino}; horário posto pela escala de lá` : `trabalha em ${destino}; a escala de lá põe o horário` });
    // Dia emprestado que a casa de destino marcou como folga, falta, FC… (mexer aqui traz o dia de volta)
    else if (pd?.emprestado_para) out.push({ rotulo: "Outra casa", texto: `marcado pela escala de ${pd.emprestado_para}; mudar aqui traz o dia de volta` });
    // A compensa é da pessoa (vai com ela para outra casa): a linha de quem vem usa a pessoa de verdade
    const c = compDe.get(chaveReal(k));
    if (feriados.has(dia)) {
      const doFeriado = c?.compensas.find((x) => x.origem === "feriado" && x.feriado === dia);
      out.push({ rotulo: "Feriado", texto: nomeDoFeriado(dia) });
      if (doFeriado) out.push({ rotulo: "Compensa", texto: doFeriado.situacao === "aberta" ? `trabalhou · compensa em aberto${doFeriado.vence_em ? ` até ${dataBR(doFeriado.vence_em)}` : ""}`
        : doFeriado.situacao === "usada" ? `trabalhou · folga compensada dada em ${doFeriado.usada_dia ? dataBR(doFeriado.usada_dia) : "—"}` : "compensa cancelada" });
      else if (c?.a_confirmar.some((a) => a.dia === dia)) out.push({ rotulo: "Compensa", texto: "falta marcar se trabalhou (clique no dia)" });
    }
    if (plano.get(chaveReal(k))?.get(dia)?.codigo === "FC") {
      const usada = c?.compensas.find((x) => x.situacao === "usada" && x.usada_dia === dia);
      out.push({ rotulo: "Compensa", texto: usada ? `folga do ${usada.feriado ? "feriado " : ""}${descreverCompensa(usada)}` : "folga compensada" });
    }
    return out;
  };

  const horasPlanejadas = (k: string) => diasTela.reduce((t, d) => t + (jornada(paraEstaCasa(planoTela.get(k)?.get(d)))?.liquido ?? 0), 0);
  if (modo !== "real") colunas.unshift({
    titulo: "Horas", dica: "Horas de trabalho planejadas no período da tela (sem o intervalo)",
    valor: (p) => { const h = horasPlanejadas(p.chave); return h ? horasTxt(h) : <span className="muted">—</span>; },
  });

  // ---------- Mandar para a equipe ----------
  const tituloEnvio = grupo || casaPorId(casa ?? "")?.nome || "";
  const cabecaEnvio = tituloEnvio ? `Escala · ${tituloEnvio}` : "Escala";
  // Visão Semana = a semana; visão Mês = o mês inteiro que está no meio da tela
  const pdfDoMes = periodo.length !== 7;
  const diasPdf = pdfDoMes ? diasTela : periodo;
  const faixa = diasPdf.length ? `${br(diasPdf[0])} a ${br(diasPdf[diasPdf.length - 1])}` : "";
  // PDF de verdade (lib/escala/pdf.ts, pdf-lib): cada casa numa folha, com cores e título (09/11/2026)
  const [gerandoPdf, setGerandoPdf] = useState(false);
  // Setores que dá para imprimir sozinhos (na ordem da grade), com quantos dias planejados cada um tem na semana
  const [menuPdf, setMenuPdf] = useState<{ x: number; y: number } | null>(null);
  const setoresPdf = useMemo(() => {
    const m = new Map<string, { local: string; setor: string; pessoas: number; dias: number }>();
    for (const p of ordemDaGrade(pessoas, ordemSetores)) {
      const k = `${p.local}|${p.setor}`;
      if (!m.has(k)) m.set(k, { local: p.local, setor: p.setor, pessoas: 0, dias: 0 });
      const x = m.get(k)!;
      x.pessoas++;
      x.dias += diasPdf.filter((d) => paraEstaCasa(planoTela.get(p.chave)?.get(d))?.codigo).length;
    }
    return [...m.values()];
  }, [pessoas, ordemSetores, diasPdf, planoTela]);
  // so = um setor só ({local, setor}); sem = todos os setores da tela
  // Casa com alternativas: cada escala sai no seu PDF (pedido do dono: "deixe os PDFs separados"), com o nome dela
  async function baixarPdf(so?: { local: string; setor: string }) {
    setMenuPdf(null);
    const doPdf = so ? pessoas.filter((p) => p.local === so.local && p.setor === so.setor) : pessoas;
    const variantes: { variante?: string; mapa: Map<string, Map<string, DiaPlano>> }[] =
      [{ variante: temAlternativa ? nomeCenario(cenario) : undefined, mapa: planoTela }];
    const tem = (mapa: Map<string, Map<string, DiaPlano>>) => doPdf.some((p) => diasPdf.some((d) => paraEstaCasa(mapa.get(p.chave)?.get(d))?.codigo));
    if (!variantes.some((v) => tem(v.mapa)))
      return avisar({ nivel: "aviso", texto: so ? `Nada planejado em ${so.setor || so.local} ${pdfDoMes ? "neste mês" : "nesta semana"}.` : "Nada planejado no período da tela para mandar." });
    setGerandoPdf(true);
    try {
      const { gerarPdfEscala } = await import("@/lib/escala/pdf");
      const nomesFeriado = new Map([...feriados].map((d) => [d, comp?.feriados.find((f) => f.dia === d)?.nome ?? "Feriado"]));
      const partes: Uint8Array[] = [];
      for (const v of variantes) {
        partes.push(await gerarPdfEscala({
          titulo: tituloEnvio || undefined, variante: v.variante, periodo: diasPdf, feriados: nomesFeriado,
          logo: async (arquivo) => {
            const r = await fetch(`/escala/logos/${arquivo}.png`);
            return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
          },
          // PDF impresso: só o apelido, sem cargo nem nome completo (15/11/2026, pedido do dono). Sem apelido,
          // o primeiro nome; se dois da mesma casa têm o mesmo primeiro nome, o primeiro e o último.
          linhas: ordemDaGrade(doPdf, ordemSetores).map((p) => ({
            nome: nomeNoPdf(p, doPdf), local: p.local, setor: p.setor,
            dias: Object.fromEntries(diasPdf.map((d) => [d, paraEstaCasa(v.mapa.get(p.chave)?.get(d))])),
            minutos: diasTela.reduce((t, d) => t + (jornada(paraEstaCasa(v.mapa.get(p.chave)?.get(d)))?.liquido ?? 0), 0),
          })),
        }));
      }
      const bytes = partes[0];
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      const qual = variantes[0].variante ? ` - ${variantes[0].variante.toLowerCase()}` : "";
      a.download = `${so ? `Escala · ${[so.local, so.setor].filter(Boolean).join(" · ")}` : cabecaEnvio}${qual} ${faixa}.pdf`.replace(/\//g, "-").replace(/·/g, "-");
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      avisar({ nivel: "erro", texto: `Não deu para gerar o PDF: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setGerandoPdf(false);
    }
  }

  // Começar a alternativa da principal: copia a escala de verdade do período da tela (o que já havia ali é trocado)
  const [copiando, setCopiando] = useState(false);
  async function copiarDaPrincipal() {
    if (!grupo || !diasPdf.length) return;
    const de = diasPdf[0], ate = diasPdf[diasPdf.length - 1];
    if (!numAlt) return;
    const n = numAlt, nome = nomeCenario(cenario).toLowerCase();
    if (!window.confirm(`Copiar a escala principal de ${grupo} (${br(de)} a ${br(ate)}) para a ${nome}?\n\nO que já estiver na ${nome} nesses dias será trocado (fica no histórico).`)) return;
    setCopiando(true);
    const { data, error } = await supabase.rpc("escala_alternativa_copiar", { p_local: grupo, p_de: de, p_ate: ate, p_escala: n });
    setCopiando(false);
    if (error) return avisar({ nivel: "erro", texto: `Não copiou: ${error.message}` });
    await lerAlt(de, ate, n);
    avisar({ nivel: "ok", texto: data ? `${data} ${data === 1 ? "dia copiado" : "dias copiados"} da escala principal` : "A alternativa já era igual à principal nesses dias" });
  }

  if (erro && !dados) return <section className="es-bloco"><p className="tv-alerta">{erro}</p></section>;
  const abas = (
    <AbasCasas casas={locais.map((l) => ({ local: l.local, pessoas: l.pessoas, dica: l.lideres.length ? `Líderes: ${l.lideres.join(", ")}` : "Sem líder" }))}
      valor={grupo} onMudar={setGrupo} total={daCasa.length} />
  );
  // Aba do evento aberta (só sócios, EscalaCasas.tsx): as mesmas abas e a escala do evento no lugar da grade
  if (aba?.ativo) return (
    <section className="es-bloco pt-escala-bloco ep">
      {cabecalho}
      {abas}
      <EscalaEvento supabase={supabase} />
    </section>
  );
  const barra = modo !== "real";
  const podeEditar = barra && !soVer;

  return (
    <section className="es-bloco pt-escala-bloco ep">
      {cabecalho}
      {erro && <p className="tv-alerta">{erro}</p>}

      {/* Cada local numa aba (14/11/2026, pedido do dono); "Todas" fica por último. A aba escolhida fica guardada no aparelho */}
      {abas}

      {/* Subaba da casa com escala alternativa (João Pessoa): a principal e uma segunda só para planejar e comparar */}
      {temAlternativa && (
        <div className="ep-cenarios" role="tablist" aria-label={`Qual escala de ${grupo}`}>
          {CENARIOS.map((c) => (
            <button key={c} role="tab" aria-selected={cenario === c} className={`${cenario === c ? "on" : ""} c-${c === "principal" ? "principal" : `alternativa c-${c}`}`} onClick={() => setCenario(c)}>
              <b>{nomeCenario(c)}</b>
              <small>{c === "principal" ? "a que vale para a equipe" : "para planejar e comparar · não muda a principal"}</small>
            </button>
          ))}
          {usaAlt && podeEditar && (
            <button className="ep-cenario-copiar" onClick={copiarDaPrincipal} disabled={copiando}
              title="Copia a escala principal do período da tela para a alternativa (o que já estiver nela é trocado)">
              {copiando ? "Copiando…" : "Começar da principal"}
            </button>
          )}
        </div>
      )}

      {!barra && (
        <div className="ep-ferramentas">
          <span className="ep-ferramentas-dica">Horário do relógio e as batidas de cada dia. Passe o mouse num dia para ver o previsto e o batido.</span>
          <div className="ep-ferramentas-dir"><span className="ep-ao-vivo"><i aria-hidden="true" />Ao vivo · atualiza a cada minuto</span></div>
        </div>
      )}
      {barra && (
        <div className="ep-ferramentas">
          <span className="ep-ferramentas-dica">{usaAlt ? `${nomeCenario(cenario)}: o que mudar aqui não mexe na escala principal, nas compensas nem no ponto.` : soVer ? "Passe o mouse (ou toque) num dia para ver os detalhes." : "Clique num dia para mudar; arraste sobre vários para mudar todos de uma vez."}</span>
          <div className="ep-ferramentas-dir">
            {/* PDF da semana (visão Semana) ou do mês inteiro (visão Mês: o mês no meio da tela; 09/12/2026, pedido do dono) */}
            {diasPdf.length > 0 && (
              <span className="ep-enviar" role="group" aria-label="Mandar para a equipe">
                <button className="ep-icone-botao" onClick={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); setMenuPdf((v) => (v ? null : { x: r.left, y: r.bottom + 6 })); }} disabled={gerandoPdf} aria-expanded={!!menuPdf}
                  title={pdfDoMes ? "Gera o PDF do mês inteiro: todos os setores ou um só" : "Gera o PDF da semana para mandar no grupo: todos os setores ou um só"}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14" /></svg>
                  {gerandoPdf ? "Gerando…" : pdfDoMes ? "PDF do mês" : "PDF da semana"}
                </button>
                {menuPdf && (
                  <MenuPdf quando={pdfDoMes ? "neste mês" : "nesta semana"} setores={setoresPdf} x={menuPdf.x} y={menuPdf.y} onFechar={() => setMenuPdf(null)} onTodos={() => baixarPdf()} onSetor={(x) => baixarPdf(x)}
                    qual={temAlternativa ? nomeCenario(cenario) : undefined} />
                )}
              </span>
            )}
            {comp && !soVer && !usaAlt && (
              <EscalaCompensas supabase={supabase} dados={comp} local={grupo} onMudou={lerComp}
                nomeDe={(c, id, nome) => pessoas.find((p) => chaveReal(p.chave) === chaveDe(c, id))?.nome ?? nomeProprio(nome)} />
            )}
            {dados?.socio && <EscalaHistorico supabase={supabase} local={grupo} />}
            <button className={`ep-avisos-botao${erros.length ? " erro" : atencoes.length ? " aviso" : " ok"}`} onClick={() => setVerAvisos((v) => !v)} aria-expanded={verAvisos}>
              {erros.length + atencoes.length ? <><b>{erros.length}</b> fora da lei · <b>{atencoes.length}</b> atenção</> : "✓ Dentro da lei"}
            </button>
          </div>
        </div>
      )}


      {barra && verAvisos && (
        <PainelAvisos avisos={agrupados} onIr={(k) => {
          const tr = document.querySelector(`tr[data-chave="${k}"]`) as HTMLElement | null;
          tr?.scrollIntoView({ block: "center", behavior: "smooth" });
          tr?.classList.add("ep-piscar");
          setTimeout(() => tr?.classList.remove("ep-piscar"), 1800);
        }} />
      )}

      {!dados ? <div className="es-esqueleto" aria-hidden="true"><i /><i /><i /></div> : pessoas.length === 0 ? (
        <p className="muted tv-nada">{gruposVazios.length > 0 && grupo
          ? `Ainda ninguém na escala de ${grupo} (setores: ${gruposVazios.map((g) => g.setor).join(", ")}).${dados.socio ? " Para pôr a equipe, abra o botão Sem ponto: quem já está no RH, escolha a casa e Incluir; quem ainda não está, use Pessoa nova." : ""}`
          : dados.socio ? "Ninguém desta casa nos grupos da escala ainda. Os grupos seguem a escala do RH (local e setor de cada pessoa): abra RH › Escala uma vez para montá-los." : "Nenhuma pessoa no seu grupo."}</p>
      ) : null}
      {dados && pessoas.length > 0 && (
        <PontoEscala modo={modo} pessoas={pessoas} plano={planoTela} avisos={avisos} feriados={feriados} garantir={garantir} detalheDia={modo === "real" ? undefined : detalheDia}
          onPeriodo={mudarPeriodo} onFoco={setFoco} ocupacao={ocupacao} pintar={podeEditar ? pintar : undefined} colunasExtras={colunas}
          gruposVazios={gruposVazios} ordemSetores={ordemSetores}
          extraLocal={lid.dados ? (local) => (
            <ChipsLideres titulo={`${local} inteiro`} lideres={lid.dados!.lideres.filter((l) => l.local === local && l.tudo)}
              onAbrir={(x, y) => setLidEditor({ local, setor: null, x, y })} />
          ) : undefined}
          extraSetor={lid.dados ? (local, setor) => (
            <ChipsLideres titulo={setor} lideres={lid.dados!.lideres.filter((l) => l.local === local && !l.tudo && l.setores.includes(setor))}
              onAbrir={(x, y) => setLidEditor({ local, setor, x, y })} />
          ) : undefined}
          onAbrir={modo === "real" ? onAbrirPessoa : soVer ? undefined : (k) => {
            const d = pessoaDe.get(chaveReal(k));
            if (d) setApelidoDe({ chave: chaveReal(k), nome: nomeProprio(d.nome), apelido: d.apelido ?? "", x: ponteiro.current.x, y: ponteiro.current.y });
          }} />
      )}
      {!dados && <PontoEscala modo={modo} pessoas={[]} garantir={garantir} onPeriodo={setPeriodo} />}

      <div className="ep-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`ep-toast ${t.nivel}`}>
            <div className="ep-toast-cabeca">
              <b>{t.texto}</b>
              {t.desfazer && <button onClick={() => { t.desfazer!(); setToasts((v) => v.filter((x) => x.id !== t.id)); }}>Desfazer</button>}
              <button className="ep-toast-x" onClick={() => setToasts((v) => v.filter((x) => x.id !== t.id))} aria-label="Fechar">×</button>
            </div>
            {t.detalhes?.map((d, i) => <p key={i}>{d}</p>)}
          </div>
        ))}
      </div>

      {lidEditor && lid.dados && (
        <EditorLideres supabase={supabase} dados={lid.dados} local={lidEditor.local} setor={lidEditor.setor} x={lidEditor.x} y={lidEditor.y}
          onFechar={() => setLidEditor(null)} onMudou={lid.ler} />
      )}

      {apelidoDe && (
        <CaixaApelido {...apelidoDe} onFechar={() => setApelidoDe(null)} onSalvar={async (apelido) => {
          const d = pessoaDe.get(apelidoDe.chave);
          if (!d) return;
          const { error } = await supabase.rpc("escala_apelido_definir", { p_cliente: d.cliente_id, p_pessoa: d.id, p_apelido: apelido });
          if (error) return avisar({ nivel: "erro", texto: error.message });
          setDados((v) => v && { ...v, pessoas: v.pessoas.map((x) => (x.cliente_id === d.cliente_id && x.id === d.id ? { ...x, apelido: apelido.trim() || null } : x)) });
          setApelidoDe(null);
          avisar({ nivel: "ok", texto: apelido.trim() ? `Na escala: ${apelido.trim()}` : "Apelido tirado: volta o nome" });
        }} />
      )}

      {editor && (
        <EditorDia celulas={editor.celulas} x={editor.x} y={editor.y} horarios={horariosDe(editor.celulas)} outro={outro}
          casaProntos={(() => { const cs = casasDe(editor.celulas); return cs.length === 1 ? { id: cs[0], nome: casaPorId(cs[0])?.nome ?? cs[0] } : null; })()}
          onCriarPronto={criarPronto} onExcluirPronto={excluirPronto} setOutro={setOutro} emprestimo={editor.emprestimo}
          postos={editor.emprestimo ? [] : postosDe(editor.celulas)} split={splitDe(editor.celulas)} treino={treinoDe(editor.celulas)} fcSemSaldo={usaAlt ? [] : fcSemSaldo(editor.celulas)} feriadosDia={usaAlt ? [] : feriadosDe(editor.celulas)}
          nomeFeriado={(d) => comp?.feriados.find((f) => f.dia === d)?.nome ?? "Feriado"} onFeriado={(cs, t) => marcarFeriado(cs, t)}
          atual={editor.celulas.length === 1 ? (editor.emprestimo ? paraEstaCasa(planoTela.get(editor.celulas[0].chave)?.get(editor.celulas[0].dia)) ?? { codigo: "" } : plano.get(editor.celulas[0].chave)?.get(editor.celulas[0].dia)) : undefined}
          compensas={!usaAlt && editor.celulas.length === 1 ? abertasNoDia(editor.celulas[0].chave, editor.celulas[0].dia) : undefined}
          compensaUsada={!usaAlt && editor.celulas.length === 1 ? usadaNoDia(editor.celulas[0].chave, editor.celulas[0].dia) : null}
          hojeComp={comp?.hoje ?? agora}
          nome={editor.celulas.length === 1 ? pessoas.find((p) => p.chave === editor.celulas[0].chave)?.nome ?? "" : ""}
          onEscolher={(p) => aplicar(editor.celulas, p)} onFechar={() => setEditor(null)} />
      )}

    </section>
  );
}

const SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
// Menu do "Baixar PDF": todos os setores da tela ou um setor só (09/11/2026, pedido do dono)
function MenuPdf({ quando, setores, x, y, onTodos, onSetor, onFechar, qual }: {
  quando: string; x: number; y: number;
  setores: { local: string; setor: string; pessoas: number; dias: number }[];
  onTodos: () => void; onSetor: (x: { local: string; setor: string }) => void; onFechar: () => void;
  // Casa com escalas alternativas: qual está aberta (cada uma sai no seu PDF)
  qual?: string;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fora = (e: PointerEvent) => { if (caixa.current && !caixa.current.contains(e.target as Node)) onFechar(); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onFechar();
    const t = setTimeout(() => window.addEventListener("pointerdown", fora, true), 0);
    window.addEventListener("keydown", esc);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", fora, true); window.removeEventListener("keydown", esc); };
  }, [onFechar]);
  const locais = [...new Set(setores.map((s) => s.local))];
  const comAlgo = setores.filter((s) => s.dias > 0).length;
  // Vai direto no <body> (dentro da barra da escala ficava cortado), preso à tela abaixo do botão
  const left = Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 1000) - 328));
  return createPortal(
    <div ref={caixa} className="ep-menu-pdf" role="menu" aria-label="O que imprimir" style={{ left, top: y }}>
      <button role="menuitem" className="ep-menu-pdf-todos" onClick={onTodos} disabled={!comAlgo}>
        <b>{qual ? `Só a ${qual.toLowerCase()}` : "Todos os setores"}</b><small>{comAlgo} {comAlgo === 1 ? "setor" : "setores"} com escala {quando} · cada casa numa folha</small>
      </button>
      {locais.map((l) => (
        <div key={l} className="ep-menu-pdf-casa">
          {locais.length > 1 && <span>{l}</span>}
          {setores.filter((s) => s.local === l).map((s) => (
            <button key={s.setor} role="menuitem" onClick={() => onSetor(s)} disabled={!s.dias} title={s.dias ? "" : `Nada planejado ${quando}`}>
              <b>{s.setor || l}</b><small>{s.dias ? `${s.pessoas} ${s.pessoas === 1 ? "pessoa" : "pessoas"}` : `sem escala ${quando}`}</small>
            </button>
          ))}
        </div>
      ))}
    </div>, document.body);
}

// A janelinha do bloquinho: o que o dia (ou os dias escolhidos) vira
// Caixinha do apelido (clicar no nome na escala)
type NomePdf = { nome: string; completo?: string; local: string };
function nomeNoPdf(p: NomePdf, todos: NomePdf[]) {
  const completo = p.completo || p.nome;
  if (p.nome !== completo) return p.nome; // tem apelido
  const partes = completo.trim().split(/\s+/);
  const primeiro = partes[0] ?? completo;
  const repete = todos.some((o) => o !== p && o.local === p.local && o.nome === (o.completo || o.nome) && o.nome.trim().split(/\s+/)[0] === primeiro);
  return repete && partes.length > 1 ? `${primeiro} ${partes[partes.length - 1]}` : primeiro;
}

function CaixaApelido({ nome, apelido, x, y, onSalvar, onFechar }: { nome: string; apelido: string; x: number; y: number; onSalvar: (a: string) => void; onFechar: () => void }) {
  const [valor, setValor] = useState(apelido);
  const left = Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 1000) - 300));
  return (
    <div className="ep-editor ep-apelido" role="dialog" aria-label="Apelido na escala" style={{ left, top: y + 10 }}>
      <div className="ep-editor-cabeca"><b>Apelido na escala</b><button onClick={onFechar} aria-label="Fechar">×</button></div>
      <p className="muted small">{nome}</p>
      <form onSubmit={(e) => { e.preventDefault(); onSalvar(valor); }} className="ep-apelido-form">
        <input autoFocus value={valor} maxLength={30} onChange={(e) => setValor(e.target.value)} placeholder="Ex.: Dani, Zé, Tio Paulo" />
        <button className="small" type="submit">Salvar</button>
      </form>
      <p className="muted small">A escala e o PDF mostram só o apelido. Deixe em branco para voltar o nome.</p>
    </div>
  );
}

type FeriadoDia = { celula: Celula; passou: boolean; compensa: { situacao: string; vence_em: string | null; usada_dia: string | null } | null; naoTrabalhou: boolean };
// Como a compensa aparece no bloquinho: de onde veio (feriado ou saldo lançado, com a data), o motivo e o prazo
function textoCompensa(c: Compensa, nomeFeriado?: (d: string) => string) {
  const titulo = c.origem === "feriado" && c.feriado
    ? `Feriado ${br(c.feriado)} · ${nomeFeriado?.(c.feriado) ?? "Feriado"}`
    : `Saldo lançado${c.criado_em ? ` em ${br(c.criado_em.slice(0, 10))}` : ""}`;
  const motivo = (c.motivo ?? "").trim();
  return { titulo, motivo, prazo: c.vence_em ? `vale até ${br(c.vence_em)}` : "sem prazo" };
}

function EditorDia({ celulas, x, y, horarios, outro, setOutro, atual, nome, onEscolher, onFechar, postos = [], split = false, treino = false, fcSemSaldo = [], feriadosDia = [], nomeFeriado, onFeriado,
  compensas, compensaUsada = null, hojeComp, emprestimo, casaProntos = null, onCriarPronto, onExcluirPronto }: {
  celulas: Celula[]; x: number; y: number; horarios: Pincel[];
  // Horários prontos: a casa dos dias escolhidos (só quando é uma casa só) e criar/excluir
  casaProntos?: { id: string; nome: string } | null;
  onCriarPronto?: (casa: string, h: { entrada: string; saida: string; intervalo?: string }) => void;
  onExcluirPronto?: (id: number) => void; split?: boolean; treino?: boolean; postos?: string[];
  // Dias de quem vem de outra casa (o nome da casa de origem): aqui se escolhe tudo, menos mandar para outra casa
  emprestimo?: string;
  compensas?: Compensa[]; compensaUsada?: Compensa | null; hojeComp?: string;
  fcSemSaldo?: string[]; feriadosDia?: FeriadoDia[]; nomeFeriado?: (d: string) => string; onFeriado?: (cs: Celula[], trabalhou: boolean) => void;
  outro: { entrada: string; saida: string; intervalo: string }; setOutro: (o: { entrada: string; saida: string; intervalo: string }) => void;
  atual?: DiaPlano; nome: string; onEscolher: (p: Pincel) => void; onFechar: () => void;
}) {
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  // FC num dia só: antes de gravar, escolher qual compensa da pessoa está sendo dada
  const [escolherFC, setEscolherFC] = useState(false);
  // Grupos que revezam: onde a pessoa fica (vai junto com o horário escolhido)
  const [posto, setPosto] = useState(atual?.posto && postos.includes(atual.posto) ? atual.posto : postos[0] ?? "");
  // Horário do dia para ajustar (entrada, saída e descanso): começa com o do dia, se já tiver, ou com o último usado
  const [h, setH] = useState(() => {
    const [di, df] = (atual?.codigo === "T" && atual.intervalo ? atual.intervalo : outro.intervalo).split("-");
    return atual?.codigo === "T" && atual.entrada && atual.saida
      ? { entrada: atual.entrada, saida: atual.saida, desc: !!atual.intervalo, di: di ?? "12:00", df: df ?? "13:00" }
      : { entrada: outro.entrada, saida: outro.saida, desc: /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(outro.intervalo), di: di ?? "12:00", df: df ?? "13:00" };
  });
  // Fica dentro da tela
  useEffect(() => {
    const r = caixa.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(x - r.width / 2, window.innerWidth - r.width - 8));
    const top = y + r.height + 16 > window.innerHeight ? Math.max(8, y - r.height - 12) : y + 12;
    setPos({ left, top });
  }, [x, y]);
  useEffect(() => {
    const fora = (e: PointerEvent) => { if (caixa.current && !caixa.current.contains(e.target as Node)) onFechar(); };
    const t = setTimeout(() => window.addEventListener("pointerdown", fora, true), 0);
    return () => { clearTimeout(t); window.removeEventListener("pointerdown", fora, true); };
  }, [onFechar]);
  const dias = [...new Set(celulas.map((c) => c.dia))].sort();
  const soDomingos = dias.every((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0);
  const pessoasN = new Set(celulas.map((c) => c.chave)).size;
  const titulo = celulas.length === 1
    ? `${nome.split(" ")[0]} · ${SEMANA[new Date(`${dias[0]}T12:00:00Z`).getUTCDay()]} ${br(dias[0])}`
    : `${celulas.length} dias · ${pessoasN} ${pessoasN === 1 ? "pessoa" : "pessoas"} · ${br(dias[0])}${dias.length > 1 ? ` a ${br(dias[dias.length - 1])}` : ""}`;
  // Split: começa com o do dia (se já for split) ou com o padrão
  const atualSplit = partesSplit(atual);
  const [sp, setSp] = useState<Split>(atualSplit ?? SPLIT_PADRAO);
  const pincelSplit = (s: Split): Pincel => ({ codigo: "T", entrada: s.e1, saida: s.s2, intervalo: `${s.s1}-${s.e2}`, rotulo: `Split ${rotuloSplit(s)}`, posto: posto || undefined });
  const igual = (h: Pincel) => atual?.codigo === "T" && atual.entrada === h.entrada && atual.saida === h.saida && (atual.intervalo ?? undefined) === h.intervalo && (atual.posto ?? "") === posto;
  // Abas da janelinha (14/11/2026, pedido do dono: "organizar, deixar mais fluido"): abre na do que o dia já é
  const foraCodigos = new Set(CODIGOS.filter((c) => c.trabalha && !c.flexivel).map((c) => c.codigo as string));
  const [aba, setAba] = useState<"trabalha" | "fora" | "nao">(
    !atual?.codigo || atual.codigo === "T" || atual.codigo === "FX" || atual.codigo === "TR" ? "trabalha" : foraCodigos.has(atual.codigo) ? "fora" : "nao");
  const normais = horarios.filter((x) => !partesSplit(x));
  // Editar os horários prontos da casa: cada cartão ganha um × para tirar
  const [gerindo, setGerindo] = useState(false);
  const jaPronto = (e: string, s: string, i?: string) => normais.some((x) => x.entrada === e && x.saida === s && (x.intervalo ?? "") === (i ?? ""));
  // O editor de horário abre sozinho quando o horário do dia não está entre os prontos
  const mesmoHorario = (x: Pincel) => atual?.codigo === "T" && atual.entrada === x.entrada && atual.saida === x.saida && (atual.intervalo ?? undefined) === x.intervalo;
  const naLista = !atual?.codigo || atual.codigo !== "T" || normais.some(mesmoHorario) || (!!atualSplit && rotuloSplit(atualSplit) === rotuloSplit(SPLIT_PADRAO));
  const [editando, setEditando] = useState(!naLista);
  const [tipo, setTipo] = useState<"normal" | "split">(split && atualSplit ? "split" : "normal");
  const descSplit = `${sp.s1}–${sp.e2}`;
  const minutos2 = (a: string, b: string) => { const m = (Number(b.slice(0, 2)) * 60 + Number(b.slice(3, 5)) - Number(a.slice(0, 2)) * 60 - Number(a.slice(3, 5)) + 1440) % 1440; return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };
  const agoraTexto = !atual?.codigo ? (emprestimo ? "falta pôr o horário" : "sem escala") : atualSplit ? `split ${rotuloSplit(atualSplit)} · desc. ${atualSplit.s1}–${atualSplit.e2}`
    : atual.codigo === "T" ? `${atual.entrada}–${atual.saida}${atual.intervalo ? ` · desc. ${atual.intervalo.replace("-", "–")}` : ""}`
    : `${CODIGOS.find((c) => c.codigo === atual.codigo)?.nome.replace(" (feriado)", "") ?? atual.codigo}${atual.entrada && atual.saida ? ` · ${atual.entrada}–${atual.saida} (horário posto lá)` : ""}`;

  return (
    <div ref={caixa} className="ep-editor" role="dialog" aria-label="Escolher o que o dia vira" style={{ left: pos.left, top: pos.top }}>
      <div className="ep-editor-cabeca">
        <span className="ep-ed-titulo"><b>{titulo}</b>{celulas.length === 1 && <small>Agora: {agoraTexto}</small>}</span>
        <button onClick={onFechar} aria-label="Fechar">×</button>
      </div>
      {compensaUsada && atual?.codigo === "FC" && !escolherFC && (() => {
        const t = textoCompensa(compensaUsada, nomeFeriado);
        return (
          <div className="ep-editor-grupo ep-fc-usada">
            <span>Compensa dada neste dia</span>
            <div className="ep-fc-cartao">
              <b>{t.titulo}</b>
              {t.motivo && <small>{t.motivo}</small>}
            </div>
            {(compensas?.length ?? 0) > 0 && <button className="ghost small" onClick={() => setEscolherFC(true)}>Trocar a compensa</button>}
          </div>
        );
      })()}
      {escolherFC && compensas && (
        <div className="ep-editor-grupo ep-fc-escolha">
          <span>{atual?.codigo === "FC" ? "Trocar por qual compensa?" : "Qual compensa está dando?"}</span>
          <div className="ep-fc-lista" role="list">
            {compensas.map((c) => {
              const t = textoCompensa(c, nomeFeriado);
              const p = hojeComp ? prazo(c, hojeComp) : "ok";
              return (
                <button key={c.id} role="listitem" className={`ep-fc-cartao ep-fc-${p}`}
                  onClick={() => onEscolher({ codigo: "FC", rotulo: "Folga compensada", compensa_id: c.id })}>
                  <b>{t.titulo}</b>
                  {t.motivo && <small>{t.motivo}</small>}
                  <small className="ep-fc-prazo">{p === "vencida" ? "vencida · " : p === "vencendo" ? "vencendo · " : ""}{t.prazo}</small>
                </button>
              );
            })}
          </div>
          <button className="ghost small" onClick={() => setEscolherFC(false)}>Voltar</button>
        </div>
      )}
      {!escolherFC && feriadosDia.length > 0 && (() => {
        const um = feriadosDia.length === 1 ? feriadosDia[0] : null;
        const passados = feriadosDia.filter((f) => f.passou);
        const semResposta = passados.filter((f) => !f.compensa && !f.naoTrabalhou).map((f) => f.celula);
        return (
          <div className="ep-editor-grupo ep-editor-feriado">
            <span>Feriado{um ? ` · ${nomeFeriado?.(um.celula.dia) ?? ""}` : "s"}</span>
            {um && !um.passou ? <p className="muted small">A compensa se lança depois do feriado, dizendo se a pessoa trabalhou.</p>
              : um?.compensa ? (
                <p className="small">{um.compensa.situacao === "usada"
                  ? <>✓ Trabalhou. Compensa já dada: folga em {um.compensa.usada_dia ? br(um.compensa.usada_dia) : "—"}.</>
                  : <>✓ Trabalhou. Compensa em aberto{um.compensa.vence_em ? <> até {br(um.compensa.vence_em)}</> : null}.
                    <button className="ghost small" onClick={() => onFeriado?.([um.celula], false)}>Não trabalhou</button></>}</p>
              ) : um?.naoTrabalhou ? (
                <p className="small muted">Marcado: não trabalhou. <button className="ghost small" onClick={() => onFeriado?.([um.celula], true)}>Trabalhou</button></p>
              ) : semResposta.length > 0 ? (
                <div className="ep-editor-opcoes">
                  <button className="small" onClick={() => onFeriado?.(semResposta, true)}>{semResposta.length === 1 ? "Trabalhou no feriado (gera compensa)" : `Trabalharam (${semResposta.length} compensas)`}</button>
                  <button className="ghost small" onClick={() => onFeriado?.(semResposta, false)}>Não trabalhou</button>
                </div>
              ) : <p className="muted small">Feriados já respondidos.</p>}
          </div>
        );
      })()}
      {!escolherFC && emprestimo && (
        <p className="ep-ed-vem">Vem de <b>{emprestimo}</b>. Estes dias são da escala daqui: horário, folga, falta… Para devolver a pessoa, quem muda é a escala de {emprestimo}.</p>
      )}
      {!escolherFC && (<>
      {postos.length > 0 && (
        <div className="ep-editor-grupo">
          <span>Onde trabalha</span>
          <div className="ep-casas ep-editor-postos" role="radiogroup" aria-label="Onde trabalha">
            {postos.map((p) => <button key={p} role="radio" aria-checked={posto === p} className={posto === p ? "on" : ""} onClick={() => setPosto(p)}>{p}</button>)}
          </div>
        </div>
      )}

      <div className="ep-ed-abas" role="tablist" aria-label="O que o dia vira">
        {([["trabalha", "Trabalha"], ["fora", "Outro lugar"], ["nao", "Não trabalha"]] as const).map(([id, rot]) => (
          <button key={id} role="tab" aria-selected={aba === id} className={aba === id ? "on" : ""} onClick={() => setAba(id)}>{rot}</button>
        ))}
      </div>

      {aba === "trabalha" && (
        <div className="ep-ed-painel">
          {casaProntos && (
            <div className="ep-ed-prontos-cabeca">
              <span>Horários prontos · {casaProntos.nome}</span>
              {onExcluirPronto && normais.length > 0 && (
                <button className={`ghost small${gerindo ? " on" : ""}`} onClick={() => setGerindo((v) => !v)}>{gerindo ? "Pronto" : "Editar"}</button>
              )}
            </div>
          )}
          {gerindo && <p className="muted small ep-ed-prontos-dica">Toque no × para tirar o horário da lista desta casa. Para criar, use Outro horário › Guardar nos prontos.</p>}
          {!normais.length && !split && <p className="muted small ep-ed-prontos-dica">Nenhum horário pronto{casaProntos ? ` em ${casaProntos.nome}` : ""}. Abra Outro horário, monte o horário e guarde nos prontos.</p>}
          <div className="ep-ed-cartoes">
            {split && !gerindo && (
              <button className={`ep-ed-cartao split${atualSplit && rotuloSplit(atualSplit) === rotuloSplit(SPLIT_PADRAO) ? " on" : ""}`}
                onClick={() => onEscolher(pincelSplit(SPLIT_PADRAO))} title="Duas jornadas no mesmo dia, com o descanso no meio">
                <em>Split</em>
                <b>{SPLIT_PADRAO.e1}–{SPLIT_PADRAO.s1}</b>
                <b>{SPLIT_PADRAO.e2}–{SPLIT_PADRAO.s2}</b>
                <small>desc. {SPLIT_PADRAO.s1}–{SPLIT_PADRAO.e2}</small>
              </button>
            )}
            {normais.map((x) => gerindo ? (
              <button key={`${x.entrada}${x.saida}${x.intervalo}`} className="ep-ed-cartao ep-ed-cartao-tirar" disabled={!x.pronto_id}
                title={`Tirar ${x.rotulo} dos horários prontos de ${casaProntos?.nome ?? "a casa"}`}
                onClick={() => {
                  if (x.pronto_id && window.confirm(`Tirar o horário ${x.rotulo} dos horários prontos de ${casaProntos?.nome ?? "a casa"}? Os dias já marcados com ele não mudam.`)) onExcluirPronto?.(x.pronto_id);
                }}>
                <i aria-hidden>×</i>
                <b>{x.rotulo}</b>
                <small>{x.intervalo ? `desc. ${x.intervalo.replace("-", "–")}` : "sem descanso"}</small>
              </button>
            ) : (
              <button key={`${x.entrada}${x.saida}${x.intervalo}`} className={`ep-ed-cartao${igual(x) ? " on" : ""}`} onClick={() => onEscolher({ ...x, posto: posto || undefined })}>
                <b>{x.rotulo}</b>
                <small>{x.intervalo ? `desc. ${x.intervalo.replace("-", "–")}` : "sem descanso"}</small>
              </button>
            ))}
          </div>

          {/* Flexível (23/11/2026, pedido do dono): trabalha no dia, mas sem horário certo */}
          <button className={`ep-ed-codigo ep-ed-flex c-FX${atual?.codigo === "FX" ? " on" : ""}`} onClick={() => onEscolher({ codigo: "FX", rotulo: "Flexível", posto: posto || undefined })}>
            <b>FX</b><span>Flexível</span><small>Trabalha, sem horário certo</small>
          </button>
          {/* Treinamento (12/12/2026, pedido do dono): só em João Pessoa */}
          {(treino || atual?.codigo === "TR") && (
            <button className={`ep-ed-codigo ep-ed-flex c-TR${atual?.codigo === "TR" ? " on" : ""}`} onClick={() => onEscolher({ codigo: "TR", rotulo: "Treinamento", posto: posto || undefined })}>
              <b>TR</b><span>Treinamento</span><small>Dia de treinamento</small>
            </button>
          )}

          <button className={`ep-ed-outro-botao${editando ? " on" : ""}`} onClick={() => setEditando((v) => !v)} aria-expanded={editando}>
            <span>{editando ? "▾" : "▸"}</span> Outro horário
          </button>
          {editando && (
            <div className="ep-ed-outro">
              {split && (
                <div className="ep-ed-tipo" role="radiogroup" aria-label="Tipo de horário">
                  <button role="radio" aria-checked={tipo === "normal"} className={tipo === "normal" ? "on" : ""} onClick={() => setTipo("normal")}>Normal</button>
                  <button role="radio" aria-checked={tipo === "split"} className={tipo === "split" ? "on" : ""} onClick={() => setTipo("split")}>Split · duas jornadas</button>
                </div>
              )}
              {tipo === "normal" || !split ? (
                <>
                  <div className="ep-ed-linha"><span>Trabalha</span>
                    <input type="time" value={h.entrada} onChange={(e) => setH({ ...h, entrada: e.target.value })} aria-label="Entra" />
                    <i>até</i>
                    <input type="time" value={h.saida} onChange={(e) => setH({ ...h, saida: e.target.value })} aria-label="Sai" />
                  </div>
                  <div className={`ep-ed-linha${h.desc ? "" : " apagada"}`}>
                    <label className="ep-ed-check"><input type="checkbox" checked={h.desc} onChange={(e) => setH({ ...h, desc: e.target.checked })} /> Descanso</label>
                    <input type="time" value={h.di} disabled={!h.desc} onChange={(e) => setH({ ...h, di: e.target.value })} aria-label="Descanso começa" />
                    <i>até</i>
                    <input type="time" value={h.df} disabled={!h.desc} onChange={(e) => setH({ ...h, df: e.target.value })} aria-label="Descanso termina" />
                  </div>
                  <button className="small ep-ed-salvar" disabled={!h.entrada || !h.saida || (h.desc && (!h.di || !h.df))} onClick={() => {
                    const intervalo = h.desc ? `${h.di}-${h.df}` : undefined;
                    setOutro({ entrada: h.entrada, saida: h.saida, intervalo: intervalo ?? "" });
                    onEscolher({ codigo: "T", entrada: h.entrada, saida: h.saida, intervalo, rotulo: `${h.entrada}–${h.saida}`, posto: posto || undefined });
                  }}>Salvar horário</button>
                  {casaProntos && onCriarPronto && (
                    <button className="ghost small ep-ed-guardar" disabled={!h.entrada || !h.saida || (h.desc && (!h.di || !h.df)) || jaPronto(h.entrada, h.saida, h.desc ? `${h.di}-${h.df}` : undefined)}
                      title={`Este horário passa a aparecer nos prontos de ${casaProntos.nome}`}
                      onClick={() => onCriarPronto(casaProntos.id, { entrada: h.entrada, saida: h.saida, intervalo: h.desc ? `${h.di}-${h.df}` : undefined })}>
                      {jaPronto(h.entrada, h.saida, h.desc ? `${h.di}-${h.df}` : undefined) ? "Já está nos prontos" : `Guardar nos prontos de ${casaProntos.nome}`}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <div className="ep-ed-linha"><span>1ª jornada</span>
                    <input type="time" value={sp.e1} onChange={(e) => setSp({ ...sp, e1: e.target.value })} aria-label="1ª jornada entra" />
                    <i>até</i>
                    <input type="time" value={sp.s1} onChange={(e) => setSp({ ...sp, s1: e.target.value })} aria-label="1ª jornada sai" />
                  </div>
                  {/* O descanso é o tempo entre a 2ª e a 3ª batida: mexer aqui muda o fim da 1ª e o começo da 2ª jornada */}
                  <div className="ep-ed-linha ep-ed-desc"><span>Descanso</span>
                    <input type="time" value={sp.s1} onChange={(e) => setSp({ ...sp, s1: e.target.value })} aria-label="Descanso começa" />
                    <i>até</i>
                    <input type="time" value={sp.e2} onChange={(e) => setSp({ ...sp, e2: e.target.value })} aria-label="Descanso termina" />
                    <small>{sp.s1 && sp.e2 ? minutos2(sp.s1, sp.e2) : ""}</small>
                  </div>
                  <div className="ep-ed-linha"><span>2ª jornada</span>
                    <input type="time" value={sp.e2} onChange={(e) => setSp({ ...sp, e2: e.target.value })} aria-label="2ª jornada entra" />
                    <i>até</i>
                    <input type="time" value={sp.s2} onChange={(e) => setSp({ ...sp, s2: e.target.value })} aria-label="2ª jornada sai" />
                  </div>
                  <button className="small ep-ed-salvar" disabled={!sp.e1 || !sp.s1 || !sp.e2 || !sp.s2 || !partesSplit(pincelSplit(sp))}
                    title={!partesSplit(pincelSplit(sp)) ? "O descanso entre as jornadas precisa passar de 2 h" : `Split com descanso ${descSplit}`}
                    onClick={() => onEscolher(pincelSplit(sp))}>Salvar split</button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {aba === "fora" && (
        <div className="ep-ed-painel">
          <div className="ep-ed-codigos">
            {/* Quem vem de outra casa não vai daqui para uma terceira casa: isso é da escala de origem */}
            {CODIGOS.filter((c) => c.trabalha && !c.flexivel && !(emprestimo && localDoCodigo(c.codigo))).map((c) => (
              <button key={c.codigo} className={`ep-ed-codigo c-${c.codigo}${atual?.codigo === c.codigo ? " on" : ""}`} onClick={() => onEscolher({ codigo: c.codigo, rotulo: c.nome })}>
                <b>{c.curto}</b><span>{c.nome}</span>
              </button>
            ))}
          </div>
          <p className="ep-ed-nota">Conta como dia trabalhado, sem horário.</p>
        </div>
      )}

      {aba === "nao" && (
        <div className="ep-ed-painel">
          <div className="ep-ed-codigos">
            {CODIGOS.filter((c) => !c.trabalha).map((c) => {
              const bloqueado = (c.codigo === "FC" && fcSemSaldo.length > 0) || (c.codigo === "DM" && !soDomingos);
              return (
                <button key={c.codigo} className={`ep-ed-codigo c-${c.codigo}${atual?.codigo === c.codigo ? " on" : ""}`}
                  onClick={() => (c.codigo === "FC" && compensas?.length ? setEscolherFC(true) : onEscolher({ codigo: c.codigo, rotulo: c.nome }))}
                  disabled={bloqueado}
                  title={c.codigo === "FC" && fcSemSaldo.length ? `Sem compensa que valha neste dia: ${fcSemSaldo.join(", ")}. A folga vale de até 30 dias antes do feriado a 60 dias depois; marque antes o feriado trabalhado.`
                    : c.codigo === "DM" && !soDomingos ? "Domingo do mês só num domingo" : c.nome}>
                  <b>{c.curto}</b><span>{c.nome.replace(" (feriado)", "")}</span>
                  {bloqueado && <small>{c.codigo === "DM" ? "só em domingo" : "sem compensa"}</small>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="ep-editor-rodape">
        <button className="ghost small" onClick={() => onEscolher({ codigo: "", rotulo: "Limpar" })}>{emprestimo ? "Deixar sem horário" : "Deixar sem escala"}</button>
      </div>
      </>)}
    </div>
  );
}

function PainelAvisos({ avisos, onIr }: { avisos: Grupo_Aviso[]; onIr: (chave: string) => void }) {
  const porPessoa = new Map<string, Grupo_Aviso[]>();
  for (const a of avisos) porPessoa.set(a.chave, [...(porPessoa.get(a.chave) ?? []), a]);
  const ordem = [...porPessoa.entries()].sort((a, b) => b[1].filter((x) => x.nivel === "erro").length - a[1].filter((x) => x.nivel === "erro").length || a[1][0].nome.localeCompare(b[1][0].nome));
  return (
    <div className="ep-painel">
      {ordem.length === 0 ? <p className="muted">Nada fora do padrão no período da tela. As regras: até 10 h por dia, 11 h entre jornadas, intervalo de 30 min a 2 h, nunca 7 dias seguidos, folgas e horas da semana, domingos, feriados e férias.</p> : (
        <ul>
          {ordem.map(([k, lista]) => (
            <li key={k}>
              <button className="ep-painel-nome" onClick={() => onIr(k)}>{lista[0].nome}</button>
              <ul>
                {lista.map((a, i) => (
                  <li key={i} className={a.nivel}><b>{a.titulo}</b> {resumo(a)} <small>{a.lei}</small></li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <p className="muted ep-painel-nota">Regras da CLT, da convenção de Pipa (RN000194/2026 e aditivo RN000207/2026) e da EC 141/2026, como no capítulo 16 do RH Inteligente. O RHiD não informa o sexo: a regra do domingo das mulheres (a cada 2 semanas) aparece como atenção.</p>
    </div>
  );
}

