"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { lerSitfis, type Sitfis } from "@/lib/receita/sitfis";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Topo from "./Topo";
import Gaveta from "./Gaveta";
import PainelDividas, { type Divida, ORGAOS, SITUACOES, DicaGrafico } from "./PainelDividas";
import "@/app/receita/fiscal.css";
import { Acervo, type Capitulo, type Fonte, SITUACAO_FONTE } from "./ReceitaGuia";

// Fiscal do grupo numa tela só: o que pede atenção, as inscrições do grupo e o detalhe de cada uma num painel ao lado.
// Desde 08/12/2026 (prévia C escolhida pelo dono: "separar por CNPJ, pra vermos o que cada um deve separadamente") o
// topo tem um seletor: "Todas juntas" (a visão do grupo de antes) e uma aba por CNPJ com dívida ou aviso (FocoEmpresa,
// no fim do arquivo), lembrada no endereço (?cnpj=). CSS no bloco "Fiscal · uma empresa por vez" (fxf-*) de globals.css.
// Empresas desligadas (fiscal_empresas.desligada_em) ficam fora de tudo, num bloco recolhido no fim.
// Dados: cadastro público de todos os CNPJs (fiscal_empresas, BrasilAPI) e, para quem tem contrato do SERPRO
// (Integra Contador), situação fiscal, caixa postal, pagamentos, DCTFWeb, MIT, Simples e parcelamentos
// (receita_execucoes, receita_respostas, receita_mensagens, receita_pagamentos). Custos ao vivo em receita_chamadas.
// Acervo fiscal (o antigo projeto Organograma Fiscal Brasico) em receita_acervo. Esquema em supabase/receita*.sql.

type Tipo = "caixa_postal" | "situacao_fiscal" | "pagamentos" | "eventos" | "servico";
type FiscalEmpresa = {
  cnpj: string; raiz: string; ordem: number; apelido: string; papel: string; grupo: string; unidades: string; observacao: string;
  razao: string | null; fantasia: string | null; situacao: string | null; municipio: string | null; uf: string | null; cnae: string | null;
  natureza: string | null; porte: string | null; capital: number | null; abertura: string | null; simples: boolean | null;
  simples_desde: string | null; simples_exclusao: string | null; regime: string | null; regime_ano: number | null;
  socios: number | null; socios_exterior: number | null; atualizado_em: string | null;
  // Desligada do grupo (sem vínculo): fica só como histórico, fora dos números e alertas.
  // A V6 (Cicchetti Midway) e as sócias dela foram desligadas em 31/10/2026.
  desligada_em: string | null; desligada_motivo: string | null;
};
type Config = { id: string; producao_ligada: boolean; limite_diario_cobradas: number; orcamento_ciclo: number };
type Execucao = { id: string; empresa_id: string; tipo: Tipo; status: string; erro: string; origem: string; created_at: string };
type SitfisExec = { id: string; empresa_id: string; created_at: string; texto: string | null };
type Mensagem = { empresa_id: string; isn: string; assunto: string; remetente: string; enviada_em: string | null; ciencia_em: string | null; lida_na_receita: boolean; corpo: string | null };
type Relatorio = { id: string; empresa_id: string; created_at: string };
type Pagamento = { empresa_id: string; numero_documento: string; tipo_documento: string; codigo_receita: string; descricao_receita: string; periodo_apuracao: string | null; data_arrecadacao: string | null; valor_total: number | null };
type Chamada = { id: number; execucao_id: string; empresa_id: string; id_servico: string; cobrada: boolean; custo: number; created_at: string };
type Resposta = { empresa_id: string; servico: string; pedido: Record<string, unknown> | null; dados: Record<string, unknown> | null; tem_pdf: boolean; execucao_id: string; indice: number; created_at: string };
type Certificado = { cnpj: string; validade: string | null };
type Rotina = { id: string; nome: string; quando: string; ligada: boolean; ultima_vez: string | null };
type Confirmar = { empresa: string; tipo: Tipo; parametros: Record<string, unknown>; titulo: string; custo: string };
// Notas fiscais por CNPJ e mês (notas_meses e nfse_meses) e a leitura de cada CNPJ (notas_empresas e nfse_empresas)
type NotaMes = { mes: string; empresa_cnpj: string; notas: number; canceladas: number; so_resumo: number; valor: number };
type NfseMes = { mes: string; empresa_cnpj: string; papel: "emitida" | "tomada" | "intermediada"; notas: number; canceladas: number; valor: number; iss: number; iss_retido: number };
type LeituraNotas = { cnpj: string; ativa: boolean; ultima_consulta: string | null; ultimo_status: string | null };
type Alerta = { nivel: "erro" | "atencao" | "info"; empresa: string; titulo: string; detalhe: string; data?: string | null };

// ---------- formatos (horário de Brasília) ----------
const TZ = "America/Sao_Paulo";
const diaSP = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
const hojeSP = () => diaSP(new Date().toISOString());
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const dia = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "—");
// Página Fiscal: no máximo uma releitura completa por minuto vinda do "ao vivo"
const INTERVALO_RECARGA = 60_000;
const diaCurto = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "—");
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const reais = (v: number | null | undefined) => (v == null ? "—" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
const reaisCurto = (v: number) => (v >= 1e6 ? `R$ ${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi` : v >= 1e3 ? `R$ ${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : reais(v));
const cnpjFmt = (c: string) => `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
const yyyymmdd = (n: unknown) => { const s = String(n ?? ""); return /^\d{8}/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null; };
const competencia = (n: unknown) => { const s = String(n ?? ""); return /^\d{6}$/.test(s) ? `${s.slice(4, 6)}/${s.slice(0, 4)}` : s; };
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const textoDe = (html: string) => {
  const doc = new DOMParser().parseFromString(html.replace(/<\/p>|<br\s*\/?>/gi, "\n"), "text/html");
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
};
function cicloAtual() {
  const [a, m, d] = hojeSP().split("-").map(Number);
  const ini = d >= 21 ? new Date(Date.UTC(a, m - 1, 21)) : new Date(Date.UTC(a, m - 2, 21));
  const prox = new Date(Date.UTC(ini.getUTCFullYear(), ini.getUTCMonth() + 1, 20));
  return { inicio: ini.toISOString().slice(0, 10), fim: prox.toISOString().slice(0, 10) };
}
// O que o assunto da mensagem diz
const TEMAS: { re: RegExp; rotulo: string; nivel: "erro" | "atencao" }[] = [
  { re: /intima/i, rotulo: "Intimação", nivel: "erro" },
  { re: /exclu|rescis|perder/i, rotulo: "Risco de exclusão", nivel: "erro" },
  { re: /cadin/i, rotulo: "Cadin", nivel: "erro" },
  { re: /malha/i, rotulo: "Malha", nivel: "erro" },
  { re: /parcelamento|negocia|relp/i, rotulo: "Parcelamento", nivel: "atencao" },
  { re: /compensa/i, rotulo: "Compensação", nivel: "atencao" },
];
const temas = (s: string) => TEMAS.filter((t) => t.re.test(s));
const GRUPOS: Record<string, string> = { operacao: "Operação", social: "Social", holding: "Holding", marca: "Marca", parceira: "Parceira", terceiro: "Terceiro" };

// Tudo o que a Receita disse de uma empresa com contrato, já interpretado
type Leitura = {
  sit: Sitfis | null; sitEm: string | null; relatorio: Relatorio | null;
  parcelasAtraso: number; valorAtraso: number;
  // Cada parcelamento com parcela em atraso (do relatório de situação fiscal) e as transações da PGFN com pendência
  atrasos: { sistema: string; numero: string; parcelas: number; valor: number | null }[];
  transacoesPendentes: string[];
  // Inscrições em dívida ativa (PGFN) sem negociação: "Pendência - Inscrição (SIDA)" (não suspensas)
  inscricoesPgfn: { numero: string; receita: string; inscrita: string | null; ajuizada: boolean }[];
  ultimaParcelaPaga: { mes: string; em: string | null } | null;
  // Parcelas do parcelamento do Simples que ainda podem ser emitidas = as que faltam pagar (PARCSN 162)
  parcelasAbertas: { mes: string; valor: number; codigo: number }[];
  naoLidas: Mensagem[]; importantes: Mensagem[]; mensagens: Mensagem[];
  pagamentos: Pagamento[]; pago12m: number; ultimoPagamento: string | null;
  dctf: { mes: string; entregue: boolean; resposta: Resposta }[];
  mit: { periodo: string; valor: number; encerrada: boolean; encerramento: string | null }[];
  simples: { periodo: string; declaracoes: number; dasEmAberto: number }[];
  parcelamentos: { sistema: string; numero: string; situacao: string; desde: string | null; detalhe?: string }[];
  dte: string | null;
};

export default function Receita({ userId, userEmail }: { userId: string; userEmail: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [acesso, setAcesso] = useState<boolean | null>(null);
  const [carregado, setCarregado] = useState(false);
  const [empresas, setEmpresas] = useState<FiscalEmpresa[]>([]);
  // Empresas desligadas do grupo: só histórico, num bloco à parte no fim da página
  const [desligadas, setDesligadas] = useState<FiscalEmpresa[]>([]);
  const [configs, setConfigs] = useState<Config[]>([]);
  const [certs, setCerts] = useState<Certificado[]>([]);
  const [execucoes, setExecucoes] = useState<Execucao[]>([]);
  const [sitfis, setSitfis] = useState<SitfisExec[]>([]);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [relatorios, setRelatorios] = useState<Relatorio[]>([]);
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([]);
  const [respostas, setRespostas] = useState<Resposta[]>([]);
  const [chamadas, setChamadas] = useState<Chamada[]>([]);
  const [rotinas, setRotinas] = useState<Rotina[]>([]);
  const [acervo, setAcervo] = useState<Capitulo[]>([]);
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [levantamento, setLevantamento] = useState<Divida[]>([]);
  // Avisos lidos à mão nos portais sem API (UVT, prefeitura, FGTS Digital, Regularize): supabase/fiscal_alertas.sql
  const [alertasManuais, setAlertasManuais] = useState<{ cnpj: string; orgao: string; nivel: Alerta["nivel"]; titulo: string; detalhe: string; data: string | null; fonte: string }[]>([]);
  const [notasMeses, setNotasMeses] = useState<NotaMes[]>([]);
  const [nfseMeses, setNfseMeses] = useState<NfseMes[]>([]);
  const [leiturasNfe, setLeiturasNfe] = useState<LeituraNotas[]>([]);
  const [leiturasNfse, setLeiturasNfse] = useState<LeituraNotas[]>([]);
  const [aberta, setAberta] = useState<string | null>(null); // cnpj no painel
  const [aba, setAba] = useState("resumo");
  const [leitor, setLeitor] = useState<string | null>(null); // seção do acervo aberta
  const [mostrarTodos, setMostrarTodos] = useState(false);
  const [aviso, setAviso] = useState("");
  const [confirmar, setConfirmar] = useState<Confirmar | null>(null);
  const [aoVivo, setAoVivo] = useState(false);
  // Aba do topo: "grupo" (todas juntas) ou o CNPJ escolhido, lembrada no endereço (?cnpj=)
  const [foco, setFoco] = useState("grupo");

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("receita_acesso").select("user_id").eq("user_id", userId);
      setAcesso(!!data?.length);
    })();
  }, [supabase, userId]);

  const carregar = useCallback(async () => {
    const desde = new Date(Date.now() - 400 * 86400000).toISOString();
    const seisMeses = new Date(Date.now() - 190 * 86400000).toISOString().slice(0, 7);
    const [fe, cf, ce, x, sf, m, rl, pg, rs, ch, ro, dv, nm, sm, ln, ls, fa] = await Promise.all([
      supabase.from("fiscal_empresas").select("cnpj,raiz,ordem,apelido,papel,grupo,unidades,observacao,razao,fantasia,situacao,municipio,uf,cnae,natureza,porte,capital,abertura,simples,simples_desde,simples_exclusao,regime,regime_ano,socios,socios_exterior,atualizado_em,desligada_em,desligada_motivo").order("ordem"),
      supabase.from("receita_empresas").select("id,producao_ligada,limite_diario_cobradas,orcamento_ciclo"),
      supabase.from("certificados").select("cnpj,validade"),
      supabase.from("receita_execucoes").select("id,empresa_id,tipo,status,erro,origem,created_at").eq("ambiente", "producao").order("created_at", { ascending: false }).limit(150),
      supabase.from("receita_execucoes").select("id,empresa_id,created_at,texto:resultado->>texto").eq("ambiente", "producao").eq("tipo", "situacao_fiscal").eq("status", "ok").order("created_at", { ascending: false }).limit(30),
      supabase.from("receita_mensagens").select("empresa_id,isn,assunto,remetente,enviada_em,ciencia_em,lida_na_receita,corpo").eq("ambiente", "producao").order("enviada_em", { ascending: false }).limit(1000),
      supabase.from("receita_relatorios").select("id,empresa_id,created_at").eq("ambiente", "producao").order("created_at", { ascending: false }).limit(60),
      supabase.from("receita_pagamentos").select("empresa_id,numero_documento,tipo_documento,codigo_receita,descricao_receita,periodo_apuracao,data_arrecadacao,valor_total").eq("ambiente", "producao").order("data_arrecadacao", { ascending: false }).limit(2000),
      supabase.from("receita_respostas").select("empresa_id,servico,pedido,dados,tem_pdf,execucao_id,indice,created_at"),
      supabase.from("receita_chamadas").select("id,execucao_id,empresa_id,id_servico,cobrada,custo,created_at").eq("ambiente", "producao").gte("created_at", desde).order("created_at", { ascending: false }).limit(5000),
      supabase.from("receita_rotinas").select("id,nome,quando,ligada,ultima_vez").order("ordem"),
      supabase.from("fiscal_dividas").select("id,cnpj,orgao,categoria,detalhe,competencia,vencimento,principal,multa,juros,total,situacao,sensivel,fonte,data_base").is("arquivado_em", null),
      // Notas fiscais (só para quem vê as notas; sem acesso volta vazio)
      supabase.from("notas_meses").select("mes,empresa_cnpj,notas,canceladas,so_resumo,valor").gte("mes", seisMeses),
      supabase.from("nfse_meses").select("mes,empresa_cnpj,papel,notas,canceladas,valor,iss,iss_retido").gte("mes", seisMeses),
      supabase.from("notas_empresas").select("cnpj,ativa,ultima_consulta,ultimo_status"),
      supabase.from("nfse_empresas").select("cnpj,ativa,ultima_consulta,ultimo_status"),
      supabase.from("fiscal_alertas").select("cnpj,orgao,nivel,titulo,detalhe,data,fonte").is("arquivado_em", null),
    ]);
    setAlertasManuais((fa.data ?? []) as typeof alertasManuais);
    const todas = (fe.data ?? []) as FiscalEmpresa[];
    setEmpresas(todas.filter((e) => !e.desligada_em));
    setDesligadas(todas.filter((e) => e.desligada_em));
    setConfigs(((cf.data ?? []) as Config[]).map((c) => ({ ...c, orcamento_ciclo: Number(c.orcamento_ciclo) })));
    setCerts((ce.data ?? []) as Certificado[]);
    setExecucoes((x.data ?? []) as Execucao[]);
    setSitfis((sf.data ?? []) as SitfisExec[]);
    setMensagens((m.data ?? []) as Mensagem[]);
    setRelatorios((rl.data ?? []) as Relatorio[]);
    setPagamentos((pg.data ?? []) as Pagamento[]);
    setRespostas((rs.data ?? []) as Resposta[]);
    setChamadas(((ch.data ?? []) as Chamada[]).map((k) => ({ ...k, custo: Number(k.custo) })));
    setRotinas((ro.data ?? []) as Rotina[]);
    setNotasMeses(((nm.data ?? []) as NotaMes[]).map((n) => ({ ...n, notas: Number(n.notas), canceladas: Number(n.canceladas), so_resumo: Number(n.so_resumo), valor: Number(n.valor) })));
    setNfseMeses(((sm.data ?? []) as NfseMes[]).map((n) => ({ ...n, notas: Number(n.notas), canceladas: Number(n.canceladas), valor: Number(n.valor), iss: Number(n.iss), iss_retido: Number(n.iss_retido) })));
    setLeiturasNfe((ln.data ?? []) as LeituraNotas[]);
    setLeiturasNfse((ls.data ?? []) as LeituraNotas[]);
    // Guia do levantamento que já passou do vencimento conta como vencida até a Receita dizer o contrário
    const hoje = hojeSP();
    setLevantamento(((dv.data ?? []) as (Omit<Divida, "aoVivo" | "dataBase" | "id"> & { id: number; data_base: string })[]).map((d) => ({
      ...d, id: String(d.id), dataBase: d.data_base, aoVivo: false,
      ...(d.situacao === "a_vencer" && d.vencimento && d.vencimento < hoje
        ? { situacao: "vencido" as const, detalhe: `${d.detalhe} · venceu em ${dia(d.vencimento)}; confirmar se foi pago` } : {}),
      principal: d.principal == null ? null : Number(d.principal), multa: d.multa == null ? null : Number(d.multa),
      juros: d.juros == null ? null : Number(d.juros), total: d.total == null ? null : Number(d.total),
    })));
    setCarregado(true);
  }, [supabase]);

  const carregarAcervo = useCallback(async () => {
    const [a, f] = await Promise.all([
      supabase.from("receita_acervo").select("id,secao,ordem,titulo,conteudo,atualizado_na_origem,titulo_en,conteudo_en,titulo_pl,conteudo_pl,titulo_fr,conteudo_fr,titulo_de,conteudo_de").order("ordem"),
      supabase.from("fiscal_fontes").select("id,area,nome,o_que_da,situacao,como,falta,custo,prioridade,onde,ordem").order("ordem"),
    ]);
    setAcervo((a.data ?? []) as Capitulo[]);
    setFontes(((f.data ?? []) as Fonte[]).filter((x) => x.situacao !== "desligada"));
  }, [supabase]);

  useEffect(() => {
    if (!acesso) return;
    carregar();
    carregarAcervo();
  }, [acesso, carregar, carregarAcervo]);

  // Ao vivo: cada chamada cobrada entra na hora (só o gasto); um pedido que termina relê a página,
  // no máximo uma vez por minuto e só com a aba à vista. Reler as 17 tabelas a cada pedido da varredura
  // derrubou o banco em 13/12/2026 (a aba aberta relia ~13 vezes por minuto).
  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;
  const ultimaRecarga = useRef(0);
  const agendada = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendente = useRef(false);
  const pedirRecarga = useCallback(() => {
    if (document.visibilityState !== "visible") { pendente.current = true; return; }
    if (agendada.current) return;
    const falta = Math.max(0, INTERVALO_RECARGA - (Date.now() - ultimaRecarga.current));
    agendada.current = setTimeout(() => {
      agendada.current = null;
      pendente.current = false;
      ultimaRecarga.current = Date.now();
      carregarRef.current();
    }, falta);
  }, []);
  useEffect(() => {
    if (!acesso) return;
    ultimaRecarga.current = Date.now();
    const canal = supabase
      .channel("fiscal-ao-vivo")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "receita_chamadas" }, (ev) => {
        const k = ev.new as Chamada & { ambiente: string };
        if (k.ambiente === "producao") setChamadas((v) => (v.some((x) => x.id === k.id) ? v : [{ ...k, custo: Number(k.custo) }, ...v]));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "receita_execucoes" }, (ev) => {
        const st = (ev.new as { status?: string }).status;
        if (st === "na_fila" || st === "rodando") return; // só quando o pedido termina
        pedirRecarga();
      })
      .subscribe((s) => setAoVivo(s === "SUBSCRIBED"));
    const volta = () => { if (document.visibilityState === "visible" && pendente.current) pedirRecarga(); };
    document.addEventListener("visibilitychange", volta);
    return () => {
      supabase.removeChannel(canal);
      document.removeEventListener("visibilitychange", volta);
      if (agendada.current) { clearTimeout(agendada.current); agendada.current = null; }
    };
  }, [supabase, acesso, pedirRecarga]);

  // O painel abre pelo endereço (?empresa=<cnpj>), para dar para voltar e compartilhar
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("empresa");
    if (c) setAberta(c);
  }, []);
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("cnpj");
    if (c) setFoco(c);
  }, []);
  function irPara(cnpj: string) {
    setFoco(cnpj);
    const u = new URL(window.location.href);
    if (cnpj === "grupo") u.searchParams.delete("cnpj"); else u.searchParams.set("cnpj", cnpj);
    window.history.replaceState(null, "", u.toString());
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function abrir(cnpj: string | null, novaAba = "resumo") {
    setAberta(cnpj);
    setAba(novaAba);
    const u = new URL(window.location.href);
    if (cnpj) u.searchParams.set("empresa", cnpj); else u.searchParams.delete("empresa");
    window.history.replaceState(null, "", u.toString());
  }

  // ---------- leituras por empresa (raiz) ----------
  const ligadas = new Set(configs.filter((c) => c.producao_ligada).map((c) => c.id));
  const leituras = useMemo(() => {
    const out = new Map<string, Leitura>();
    const um = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    for (const raiz of ligadas) {
      const ultSit = sitfis.find((s) => s.empresa_id === raiz && s.texto);
      const sit = ultSit?.texto ? lerSitfis(ultSit.texto) : null;
      let parcelasAtraso = 0, valorAtraso = 0;
      const atrasos: Leitura["atrasos"] = [];
      const transacoesPendentes: string[] = [];
      const inscricoesPgfn: Leitura["inscricoesPgfn"] = [];
      for (const s of sit?.secoes ?? []) {
        if (s.suspensa) continue;
        if (s.orgao === "PGFN" && /Inscri/i.test(s.titulo)) {
          // Cada inscrição: número 41.x.xx.xxxxxx-xx, receita, data de inscrição e a situação (AJUIZADA ou A SER COBRADA)
          const partes = s.texto.split(/(?=\b\d{2}\.\d\.\d{2}\.\d{6}-\d{2}\b)/);
          for (const t of partes) {
            const n = t.match(/^(\d{2}\.\d\.\d{2}\.\d{6}-\d{2})\s+(.+?)\s+(\d{2}\/\d{2}\/\d{4})/);
            if (!n) continue;
            const d = n[3];
            inscricoesPgfn.push({ numero: n[1], receita: n[2].replace(/^\d{4}-?\s*/, "").trim(), inscrita: `${d.slice(6, 10)}-${d.slice(3, 5)}-${d.slice(0, 2)}`,
              ajuizada: /AJUIZADA/.test(t) && !/A SER AJUIZADA|NAO\s*AJUIZ/i.test(t) });
          }
        }
        for (const m of s.texto.matchAll(/Parcelas em atraso:?\s*(\d+)/gi)) parcelasAtraso += Number(m[1]);
        for (const m of s.texto.matchAll(/Valor em Atraso:\s*([\d.]+,\d{2})/gi)) valorAtraso += Number(m[1].replace(/\./g, "").replace(",", "."));
        if (!/Parcelamento/i.test(s.titulo)) continue;
        if (/SISPAR/i.test(s.titulo)) { for (const m of s.texto.matchAll(/\b(\d{9})\b/g)) transacoesPendentes.push(m[1]); continue; }
        // Parcelamento simplificado (SIEFPAR): número, parcelas e valor de cada um
        for (const m of s.texto.matchAll(/Parcelamento:\s*([\d.-]+)\s+Parcelas em Atraso:\s*(\d+)(?:\s+Valor em Atraso:\s*([\d.]+,\d{2}))?/gi))
          atrasos.push({ sistema: "Parcelamento simplificado", numero: m[1], parcelas: Number(m[2]), valor: m[3] ? Number(m[3].replace(/\./g, "").replace(",", ".")) : null });
        // Parcelamento do Simples (PARCSN/PARCMEI): só a quantidade
        const sn = /PARCSN|PARCMEI/i.test(s.titulo) ? s.texto.match(/Parcelas em atraso\s*(\d+)/i) : null;
        if (sn) atrasos.push({ sistema: "Parcelamento do Simples", numero: "", parcelas: Number(sn[1]), valor: null });
      }
      const msgs = mensagens.filter((m) => m.empresa_id === raiz);
      const pags = pagamentos.filter((p) => p.empresa_id === raiz);
      const resp = respostas.filter((r) => r.empresa_id === raiz);
      const dctf = resp.filter((r) => r.servico === "DCTFWEB/CONSRECIBO32")
        .map((r) => ({ mes: `${(r.pedido as { anoPA?: string })?.anoPA}-${String((r.pedido as { mesPA?: string })?.mesPA ?? "").padStart(2, "0")}`, entregue: r.tem_pdf, resposta: r }))
        .sort((a, b) => b.mes.localeCompare(a.mes));
      const mit = resp.filter((r) => r.servico === "MIT/LISTAAPURACOES317")
        .flatMap((r) => ((r.dados?.Apuracoes as { periodoApuracao: number; valorTotalApurado: number; situacao: number; dataEncerramento?: string }[]) ?? []))
        .map((a) => ({ periodo: String(a.periodoApuracao), valor: Number(a.valorTotalApurado ?? 0), encerrada: a.situacao === 3, encerramento: a.dataEncerramento ? String(a.dataEncerramento) : null }))
        .sort((a, b) => b.periodo.localeCompare(a.periodo));
      type Op = { tipoOperacao: string; indiceDas: { dasPago: boolean } | null; indiceDeclaracao: unknown };
      const simples = resp.filter((r) => r.servico === "PGDASD/CONSDECLARACAO13")
        .flatMap((r) => ((r.dados?.periodos as { periodoApuracao: number; operacoes: Op[] }[]) ?? []))
        .map((p) => ({
          periodo: String(p.periodoApuracao),
          declaracoes: p.operacoes.filter((o) => o.indiceDeclaracao).length,
          dasEmAberto: p.operacoes.some((o) => o.indiceDas?.dasPago) ? 0 : p.operacoes.filter((o) => o.indiceDas && !o.indiceDas.dasPago).length,
        }))
        .sort((a, b) => b.periodo.localeCompare(a.periodo));
      const parcelamentos = resp.filter((r) => /PEDIDOSPARC/.test(r.servico))
        .flatMap((r) => ((r.dados?.parcelamentos as { numero: number; situacao: string; dataDoPedido: number; dataDaSituacao: number }[]) ?? [])
          .map((p) => ({ sistema: r.servico.split("/")[0], numero: String(p.numero), situacao: p.situacao, desde: yyyymmdd(p.dataDaSituacao), detalhe: undefined as string | undefined })));
      const det = resp.find((r) => r.servico === "PARCSN/OBTERPARC164")?.dados as { numero?: number; consolidacaoOriginal?: { parcelaBasica?: number; quantidadeParcelas?: number }; demonstrativoPagamentos?: { mesDaParcela: number; dataDeArrecadacao?: number }[] } | undefined;
      // Última parcela paga do parcelamento do Simples (demonstrativo de pagamentos)
      const pagas = (det?.demonstrativoPagamentos ?? []).slice().sort((a, b) => String(b.mesDaParcela).localeCompare(String(a.mesDaParcela)));
      const ultimaParcelaPaga = pagas[0] ? { mes: competencia(pagas[0].mesDaParcela), em: yyyymmdd(pagas[0].dataDeArrecadacao) } : null;
      const parcelasAbertas = (((resp.find((r) => r.servico === "PARCSN/PARCELASPARAGERAR162")?.dados?.listaParcelas) as { parcela: number; valor: number }[] | undefined) ?? [])
        .slice().sort((a, b) => a.parcela - b.parcela).map((x) => ({ mes: competencia(x.parcela), valor: Number(x.valor ?? 0), codigo: x.parcela }));
      const abertasTexto = parcelasAbertas.length
        ? ` · ${plural(parcelasAbertas.length, "parcela", "parcelas")} em aberto (${parcelasAbertas[0].mes} a ${parcelasAbertas[parcelasAbertas.length - 1].mes}), ${reais(parcelasAbertas.reduce((x, a) => x + a.valor, 0))}`
        : "";
      if (det?.numero) {
        const p = parcelamentos.find((x) => x.sistema === "PARCSN" && x.numero === String(det.numero));
        if (p && det.consolidacaoOriginal) p.detalhe = `${det.consolidacaoOriginal.quantidadeParcelas} parcelas de cerca de ${reais(det.consolidacaoOriginal.parcelaBasica)}${ultimaParcelaPaga ? ` · última parcela paga: ${ultimaParcelaPaga.mes}${ultimaParcelaPaga.em ? ` (em ${dia(ultimaParcelaPaga.em)})` : ""}` : ""}${abertasTexto}`;
      }
      const dte = (resp.find((r) => r.servico === "DTE/CONSULTASITUACAODTE111")?.dados?.statusEnquadramento as string) ?? null;
      const pags12 = pags.filter((p) => (p.data_arrecadacao ?? "") >= um);
      out.set(raiz, {
        sit, sitEm: ultSit?.created_at ?? null, relatorio: relatorios.find((r) => r.empresa_id === raiz) ?? null,
        parcelasAtraso, valorAtraso, atrasos, transacoesPendentes, inscricoesPgfn, ultimaParcelaPaga, parcelasAbertas,
        naoLidas: msgs.filter((m) => !m.lida_na_receita), mensagens: msgs,
        importantes: msgs.filter((m) => temas(m.assunto).some((t) => t.nivel === "erro")),
        pagamentos: pags, pago12m: pags12.reduce((s, p) => s + Number(p.valor_total ?? 0), 0), ultimoPagamento: pags[0]?.data_arrecadacao ?? null,
        dctf, mit, simples, parcelamentos, dte,
      });
    }
    return out;
  }, [ligadas, sitfis, mensagens, pagamentos, respostas, relatorios]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- o que pede atenção ----------
  const alertas = useMemo(() => {
    const a: Alerta[] = [];
    const hoje = hojeSP();
    // Alerta de uma raiz aponta para a matriz (0001)
    const matriz = (raiz: string) => empresas.find((e) => e.raiz === raiz && e.cnpj.slice(8, 12) === "0001") ?? empresas.find((e) => e.raiz === raiz);
    const nome = (raiz: string) => matriz(raiz)?.apelido ?? raiz;
    for (const [r0, l] of leituras) {
      const raiz = matriz(r0)?.cnpj ?? r0;
      const nomeR = nome(r0);
      if (l.sit?.certidao?.vencida) a.push({ nivel: "erro", empresa: raiz, titulo: `Certidão federal vencida desde ${dia(l.sit.certidao.validade)}`, detalhe: `${nomeR} · a última era ${l.sit.certidao.tipo.toLowerCase()}` });
      // Risco de rescisão: a lei rescinde o parcelamento com 3 parcelas em atraso, seguidas ou não
      // (Lei 10.522/2002, art. 14-B, no simplificado; Resolução CGSN 140/2018, art. 55, no do Simples)
      for (const p of l.atrasos) {
        const abertas = p.sistema === "Parcelamento do Simples" && l.parcelasAbertas.length
          ? ` · em aberto: ${l.parcelasAbertas.map((x) => x.mes).join(", ")} (${reais(l.parcelasAbertas.reduce((x, a) => x + a.valor, 0))})` : "";
        const ultima = (p.sistema === "Parcelamento do Simples" && l.ultimaParcelaPaga ? ` · última parcela paga: ${l.ultimaParcelaPaga.mes}${l.ultimaParcelaPaga.em ? ` (em ${dia(l.ultimaParcelaPaga.em)})` : ""}` : "") + abertas;
        const quem = `${nomeR} · ${p.sistema}${p.numero ? ` nº ${p.numero}` : ""}${p.valor ? ` · ${reais(p.valor)} em atraso` : ""}${ultima}`;
        a.push(p.parcelas >= 3
          ? { nivel: "erro", empresa: raiz, titulo: `Parcelamento pode ser rescindido: ${plural(p.parcelas, "parcela", "parcelas")} em atraso`, detalhe: `${quem} · a lei rescinde com 3 em atraso; pagar as atrasadas evita perder o parcelamento` }
          : { nivel: "erro", empresa: raiz, titulo: `${plural(p.parcelas, "parcela", "parcelas")} em atraso no parcelamento`, detalhe: `${quem} · com 3 em atraso o parcelamento é rescindido` });
      }
      if (l.inscricoesPgfn.length) {
        const novas = l.inscricoesPgfn.filter((x) => x.inscrita && diasEntre(x.inscrita, hoje) <= 60);
        const ajuizadas = l.inscricoesPgfn.filter((x) => x.ajuizada).length;
        a.push({ nivel: "erro", empresa: raiz,
          titulo: `Dívida ativa na PGFN sem negociação: ${plural(l.inscricoesPgfn.length, "inscrição", "inscrições")}`,
          detalhe: `${nomeR}${ajuizadas ? ` · ${ajuizadas} já em execução na Justiça` : ""}${novas.length ? ` · ${novas.length} inscrita${novas.length > 1 ? "s" : ""} nos últimos 60 dias (${[...new Set(novas.map((x) => x.receita))].join(", ")})` : ""} · os valores ficam no Regularize da PGFN; negociar (transação) suspende a cobrança`,
          data: novas[0]?.inscrita ?? null });
      }
      if (l.transacoesPendentes.length)
        a.push({ nivel: "atencao", empresa: raiz, titulo: `Transação na PGFN com pendência (${plural(l.transacoesPendentes.length, "conta", "contas")})`, detalhe: `${nomeR} · conta ${l.transacoesPendentes.join(", ")} · conferir as parcelas no Regularize; parcela em atraso pode rescindir a transação` });
      // Simples Nacional recente com débito sem pagar nem parcelar: a Receita pode excluir a empresa do Simples
      const simplesAberto = (l.sit?.debitos ?? []).filter((d) => /SIMPLES/i.test(d.receita) && Number(d.periodo.slice(-4)) >= Number(hoje.slice(0, 4)) - 1);
      if (simplesAberto.length)
        a.push({ nivel: "erro", empresa: raiz, titulo: "Simples Nacional em aberto: risco de exclusão do Simples", detalhe: `${nomeR} · ${plural(simplesAberto.length, "mês", "meses")} sem pagar (${simplesAberto.map((d) => d.periodo).join(", ")}) · ${reais(simplesAberto.reduce((s, d) => s + d.total, 0))} · débito sem pagar nem parcelar pode levar à exclusão de ofício` });
      if (l.sit && l.sit.totalDebitos > 0) a.push({ nivel: "atencao", empresa: raiz, titulo: `${reais(l.sit.totalDebitos)} em débitos em aberto na Receita`, detalhe: `${nomeR} · ${plural(l.sit.debitos.length, "débito", "débitos")}, o mais antigo de ${l.sit.debitos.map((d) => d.periodo).sort((x, y) => x.slice(-4) + x.slice(0, 2) < y.slice(-4) + y.slice(0, 2) ? -1 : 1)[0] ?? "—"}` });
      for (const p of l.parcelamentos.filter((p) => /rescis/i.test(p.situacao) && p.desde && diasEntre(p.desde, hoje) < 120))
        a.push({ nivel: "erro", empresa: raiz, titulo: `${p.sistema} nº ${p.numero} encerrado por rescisão`, detalhe: `${nomeR} · em ${dia(p.desde)}`, data: p.desde });
      for (const m of l.naoLidas.filter((m) => temas(m.assunto).length)) {
        const n = m.ciencia_em ? diasEntre(hoje, m.ciencia_em) : null;
        a.push({
          nivel: temas(m.assunto).some((t) => t.nivel === "erro") ? "erro" : "atencao", empresa: raiz, titulo: m.assunto,
          detalhe: `${nomeR} · caixa postal, sem ler · ${n == null ? "" : n < 0 ? `ciência automática já correu (${diaCurto(m.ciencia_em)})` : `ciência automática em ${plural(n, "dia", "dias")}`}`, data: m.ciencia_em,
        });
      }
    }
    for (const c of certs) {
      if (!c.validade) continue;
      const n = diasEntre(hoje, diaSP(c.validade));
      const e = empresas.find((x) => x.cnpj === c.cnpj);
      if (n <= 45) a.push({ nivel: n < 0 ? "erro" : "atencao", empresa: c.cnpj, titulo: n < 0 ? "Certificado digital vencido" : `Certificado digital vence em ${plural(n, "dia", "dias")}`, detalhe: `${e?.apelido ?? cnpjFmt(c.cnpj)} · ${dia(diaSP(c.validade))}` });
    }
    // Avisos lidos à mão nos portais sem API (críticas da SEFAZ, certidões negadas, acordos em atraso...)
    for (const m of alertasManuais)
      a.push({ nivel: m.nivel, empresa: m.cnpj, titulo: m.titulo, detalhe: `${m.detalhe} · fonte: ${m.fonte}`, data: m.data });
    // Órgão cujo levantamento está velho: os valores podem já ter mudado (pagamentos, parcelas)
    const PORTAL: Record<string, string> = { FGTS: "FGTS Digital", Prefeitura: "portal da prefeitura", Estado: "UVT da SEFAZ-RN", PGFN: "Regularize da PGFN", "Receita Federal": "e-CAC" };
    const porOrgao = new Map<string, { base: string; total: number }>();
    for (const d of levantamento) {
      const o = porOrgao.get(d.orgao) ?? { base: "", total: 0 };
      if (d.dataBase > o.base) o.base = d.dataBase;
      o.total += d.total ?? 0;
      porOrgao.set(d.orgao, o);
    }
    for (const [orgao, o] of porOrgao) {
      const dias = diasEntre(o.base, hoje);
      if (dias > 21 && orgao !== "Receita Federal")
        a.push({ nivel: "atencao", empresa: "", titulo: `${orgao}: valores de ${dia(o.base)}, sem leitura há ${plural(dias, "dia", "dias")}`,
          detalhe: `${reais(o.total)} no levantamento · o que foi pago depois disso ainda aparece como devido · entrar no ${PORTAL[orgao] ?? "portal"} para atualizar` });
    }
    const peso = { erro: 0, atencao: 1, info: 2 };
    return a.sort((x, y) => peso[x.nivel] - peso[y.nivel]);
  }, [leituras, certs, empresas, alertasManuais, levantamento]);

  // ---------- custos ----------
  const ciclo = useMemo(cicloAtual, []);
  const cobradas = chamadas.filter((k) => k.cobrada);
  const gasto = (raiz: string | null, de: string, ate = "9999") => cobradas.filter((k) => (!raiz || k.empresa_id === raiz) && diaSP(k.created_at) >= de && diaSP(k.created_at) <= ate).reduce((s, k) => s + k.custo, 0);

  // ---------- pedidos à Receita (com confirmação do custo) ----------
  function pedir(empresa: string, tipo: Tipo, parametros: Record<string, unknown>, titulo: string, custo: string) {
    setAviso("");
    setConfirmar({ empresa, tipo, parametros, titulo, custo });
  }
  async function enviar(c: Confirmar) {
    setConfirmar(null);
    const { error } = await supabase.rpc("receita_consultar", { p_empresa: c.empresa, p_ambiente: "producao", p_tipo: c.tipo, p_parametros: c.parametros });
    if (error) return setAviso(error.message);
    carregar();
  }
  const rodando = (raiz: string) => execucoes.some((x) => x.empresa_id === raiz && (x.status === "na_fila" || x.status === "rodando"));

  async function abrirPdf(base64: string | null) {
    if (!base64) return setAviso("Não consegui abrir o PDF.");
    const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function abrirRelatorio(id: string) {
    const { data } = await supabase.from("receita_relatorios").select("pdf_base64").eq("id", id).single();
    abrirPdf((data as { pdf_base64?: string } | null)?.pdf_base64 ?? null);
  }
  async function abrirRecibo(r: Resposta) {
    const { data } = await supabase.rpc("receita_resposta_pdf", { p_execucao: r.execucao_id, p_indice: r.indice });
    abrirPdf((data as string | null) ?? null);
  }
  async function alternarRotina(id: string, ligada: boolean) {
    const { error } = await supabase.rpc("receita_rotina_ligar", { p_id: id, p_ligada: ligada });
    if (error) return setAviso(error.message);
    setRotinas((v) => v.map((r) => (r.id === id ? { ...r, ligada } : r)));
  }

  if (acesso === false) {
    return (
      <div className="pagina">
        <Topo email={userEmail} ativo="receita" />
        <main className="miolo"><p className="vazio muted">Você não tem acesso à área fiscal.</p></main>
      </div>
    );
  }

  const ultimaLeitura = execucoes.find((x) => x.status === "ok")?.created_at;
  const comAcesso = empresas.filter((e) => ligadas.has(e.raiz));
  const semAcesso = empresas.filter((e) => !ligadas.has(e.raiz));
  const empresaAberta = empresas.find((e) => e.cnpj === aberta) ?? desligadas.find((e) => e.cnpj === aberta) ?? null;
  // Dívidas do painel central: o relatório de hoje da Receita substitui o levantamento da Receita e da PGFN daquela empresa
  const dividas: Divida[] = [];
  const releu = new Set<string>();
  for (const e of empresas.filter((x) => x.cnpj.slice(8, 12) === "0001")) {
    const l = leituras.get(e.raiz);
    if (!l?.sit || !l.sitEm) continue;
    releu.add(e.raiz);
    dividas.push(...sitfisParaDividas(e.cnpj, l.sit, l.sitEm));
  }
  dividas.push(...levantamento.filter((d) => !(releu.has(d.cnpj.slice(0, 8)) && (d.orgao === "Receita Federal" || d.orgao === "PGFN"))));
  const totalDebitos = [...leituras.values()].reduce((s, l) => s + (l.sit?.totalDebitos ?? 0), 0);
  const certVencidas = [...leituras.values()].filter((l) => l.sit?.certidao?.vencida).length;
  const naoLidasTotal = [...leituras.values()].reduce((s, l) => s + l.naoLidas.length, 0);
  const certTotal = [...leituras.values()].filter((l) => l.sit?.certidao).length;
  // Pago à Receita nos 13 últimos meses, por empresa ligada (gráfico de áreas e a faísca do número)
  const pagadoras = [...leituras.entries()].map(([raiz, l]) => ({
    raiz, nome: (empresas.find((e) => e.raiz === raiz && e.cnpj.slice(8, 12) === "0001") ?? empresas.find((e) => e.raiz === raiz))?.apelido ?? raiz,
    total: l.pago12m, pagamentos: l.pagamentos,
  })).sort((a, b) => b.total - a.total);
  const pago12Grupo = pagadoras.reduce((s, p) => s + p.total, 0);
  const pagosMeses = (() => {
    const hoje = hojeSP();
    const out: ({ rotulo: string; total: number } & Record<string, number | string>)[] = [];
    for (let i = 12; i >= 0; i--) {
      const d = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1 - i, 1));
      const m = d.toISOString().slice(0, 7);
      const linha: { rotulo: string; total: number } & Record<string, number | string> = { rotulo: rotuloMes(m), total: 0 };
      for (const p of pagadoras) {
        const v = p.pagamentos.filter((x) => (x.data_arrecadacao ?? "").startsWith(m)).reduce((s, x) => s + Number(x.valor_total ?? 0), 0);
        linha[p.raiz] = v;
        linha.total += v;
      }
      out.push(linha);
    }
    return out;
  })();
  // Abas do topo: cada CNPJ com dívida, aviso ou leitura da Receita, do que mais deve para o que menos deve
  const somaDe = (cnpj: string) => dividas.filter((d) => d.cnpj === cnpj).reduce((s, d) => s + (d.total ?? 0), 0);
  const abasCnpj = empresas
    .filter((e) => dividas.some((d) => d.cnpj === e.cnpj) || alertas.some((a) => a.empresa === e.cnpj) || (ligadas.has(e.raiz) && e.cnpj.slice(8, 12) === "0001"))
    .map((e) => ({ e, total: somaDe(e.cnpj), pontos: alertas.filter((a) => a.empresa === e.cnpj), graves: alertas.filter((a) => a.empresa === e.cnpj && a.nivel === "erro").length }))
    .sort((a, b) => b.total - a.total);
  // A leitura da Receita é por raiz e vale para a matriz (os federais das filiais são apurados nela)
  const e2l = (e: FiscalEmpresa) => (e.cnpj.slice(8, 12) === "0001" ? leituras.get(e.raiz) ?? null : null);
  const totalGrupo = dividas.reduce((s, d) => s + (d.total ?? 0), 0);
  const focoAba = abasCnpj.find((x) => x.e.cnpj === foco) ?? null;

  return (
    <div className="pagina">
      <Topo email={userEmail} ativo="receita" />
      <main className="miolo fx es fx2">
        <header className="fx-topo">
          <div>
            <span className="es-sobre">Companhia · Fiscal</span>
            <h1>Fiscal do grupo</h1>
            <p className="muted">
              {empresas.length} inscrições · {comAcesso.length} ligadas à Receita pelo SERPRO
              {ultimaLeitura ? ` · última leitura da Receita ${dataHora(ultimaLeitura)}` : ""}
            </p>
          </div>
          <Link className="fx-gasto" href="/receita/gastos" title="Gastos com o SERPRO, ao vivo">
            <span className={aoVivo ? "rf-ponto" : "rf-ponto parado"} aria-hidden="true" />
            <span>SERPRO hoje <b>{reais(gasto(null, hojeSP(), hojeSP()))}</b></span>
            <span className="fx-gasto-sep">ciclo {diaCurto(ciclo.inicio)}–{diaCurto(ciclo.fim)} <b>{reais(gasto(null, ciclo.inicio))}</b></span>
          </Link>
        </header>

        {aviso && <p className="es-aviso" role="alert">{aviso}</p>}

        {!carregado ? (
          <div className="es-esqueleto" aria-hidden="true"><i /><i /><i /></div>
        ) : (
          <>
            {/* Escolher a empresa (13/12/2026, opção A escolhida pelo dono): uma faixa com um bloco por CNPJ, a largura de cada
                bloco é o tamanho da dívida, e o botão Todas juntas no canto */}
            <nav className="fs-faixa" aria-label="Escolher a empresa">
              <div className="fs-faixa-topo">
                <span className="fs-faixa-rotulo">Quem deve quanto · clique numa empresa para ver só ela</span>
                <button className={`fs-todas${!focoAba ? " on" : ""}`} aria-current={!focoAba ? "page" : undefined} onClick={() => irPara("grupo")}>
                  <i />Todas juntas · {reaisCurto(totalGrupo)}
                  {alertas.length > 0 && <span className="dv2-tag erro">{plural(alertas.length, "ponto", "pontos")}</span>}
                </button>
              </div>
              <div className="fs-blocos">
                {abasCnpj.map(({ e, total, pontos, graves }, i) => {
                  const peso = totalGrupo ? Math.max(total / totalGrupo * 100, 7) : 10;
                  return (
                    <button key={e.cnpj} className={`fs-bloco${focoAba?.e.cnpj === e.cnpj ? " on" : ""}${total ? "" : " zero"}`}
                      style={{ flexGrow: peso, ["--c" as string]: total ? CORES_EMPRESA[i % CORES_EMPRESA.length] : "var(--dv2-cinza)" }}
                      aria-current={focoAba?.e.cnpj === e.cnpj ? "page" : undefined} onClick={() => irPara(e.cnpj)}
                      title={`${e.apelido} · ${e.papel} · ${total ? reais(total) : "nada devido"}${pontos.length ? ` · ${plural(pontos.length, "ponto", "pontos")} de atenção` : ""}`}>
                      <span className="fs-bloco-nome"><strong>{peso >= 20 ? e.apelido : nomeCurto(e.apelido)}</strong>{peso >= 20 && <small>{e.papel}</small>}</span>
                      {pontos.length > 0 && <span className={`dv2-tag ${graves ? "erro" : "atencao"}`}>{graves ? (peso >= 20 ? plural(graves, "urgente", "urgentes") : graves) : pontos.length}</span>}
                      <em>{total ? reaisCurto(total).replace(/^R\$\s?/, peso >= 20 ? "R$ " : "") : "nada devido"}</em>
                    </button>
                  );
                })}
              </div>
              <p className="fs-faixa-pe">
                <span>a largura de cada bloco é o tamanho da dívida</span>
                <span>{plural(abasCnpj.length, "CNPJ", "CNPJs")} · {abasCnpj.filter((x) => x.total).length} com dívida{alertas.length ? ` · ${plural(alertas.length, "ponto", "pontos")} de atenção` : ""}</span>
              </p>
            </nav>

            {focoAba ? (
              <FocoEmpresa e={focoAba.e} l={e2l(focoAba.e)} ligada={ligadas.has(focoAba.e.raiz)}
                dividas={dividas.filter((d) => d.cnpj === focoAba.e.cnpj)} alertas={focoAba.pontos} empresas={empresas}
                abrir={abrir} respostas={respostas.filter((r) => r.empresa_id === focoAba.e.raiz)} pedir={pedir}
                abrirRecibo={abrirRecibo} rodando={rodando(focoAba.e.raiz)} />
            ) : (<>
            <PainelDividas dividas={dividas} empresas={empresas} irPara={irPara}
              kpis={<>
                <button className="dv2-card dv2-kpi" onClick={() => comAcesso[0] && irPara(comAcesso.find((e) => e.cnpj.slice(8, 12) === "0001")?.cnpj ?? comAcesso[0].cnpj)}>
                  <span className="dv2-kpi-rotulo">Débitos na Receita</span>
                  <span className="dv2-kpi-valor"><small>R$</small>{reaisCurto(totalDebitos).replace(/^R\$\s?/, "")}</span>
                  <span className="dv2-kpi-pe">situação fiscal de hoje · {plural(comAcesso.filter((e) => e.cnpj.slice(8, 12) === "0001").length, "empresa ligada", "empresas ligadas")}</span>
                </button>
                <div className="dv2-card dv2-kpi">
                  <span className="dv2-kpi-rotulo">Pago à Receita em 12 meses</span>
                  <span className="dv2-kpi-valor"><small>R$</small>{reaisCurto(pago12Grupo).replace(/^R\$\s?/, "")}</span>
                  <Faisca valores={pagosMeses.map((m) => m.total)} />
                </div>
                <div className="dv2-card dv2-kpi">
                  <span className="dv2-kpi-rotulo">Certidões federais</span>
                  <span className="dv2-kpi-valor">{certVencidas ? <>{certVencidas} <small>de {certTotal} vencida{certVencidas > 1 ? "s" : ""}</small></> : certTotal ? "em dia" : "—"}</span>
                  <span className="dv2-kpi-pe">{certVencidas ? <span className="dv2-tag erro">emitir de novo</span> : "prévia do relatório da Receita"}</span>
                </div>
                <div className="dv2-card dv2-kpi">
                  <span className="dv2-kpi-rotulo">Caixa postal do e-CAC</span>
                  <span className="dv2-kpi-valor">{naoLidasTotal} <small>sem ler</small></span>
                  <span className="dv2-kpi-pe">{naoLidasTotal ? <span className="dv2-tag atencao">ler antes da ciência automática</span> : "tudo lido"}</span>
                </div>
              </>}
              atencao={
                <div className="dv2-card dv2-atencao">
                  <div className="dv2-card-topo"><h3>O que pede atenção</h3><span>{alertas.length ? `${plural(alertas.length, "ponto", "pontos")} · os urgentes primeiro` : "nada pendente"}</span></div>
                  {alertas.length === 0 ? <p className="es-tudo-certo">✓ Nada pendente nas empresas ligadas à Receita.</p> : (
                    <ul className="dv2-alertas">
                      {(mostrarTodos ? alertas : alertas.slice(0, 6)).map((x, i) => {
                        const e = empresas.find((y) => y.cnpj === x.empresa);
                        return (
                          <li key={i}>
                            <button onClick={() => e && abrir(e.cnpj, /caixa postal/.test(x.detalhe) ? "mensagens" : /débito|dívida|parcela|certid|simples|transação/i.test(x.titulo) ? "debitos" : "resumo")} disabled={!e}>
                              <span className={`dv2-tag ${x.nivel}`}>{x.nivel === "erro" ? "urgente" : x.nivel === "atencao" ? "atenção" : "aviso"}</span>
                              <span className="dv2-alerta-txt"><strong>{x.titulo}</strong><span>{x.detalhe}</span></span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {alertas.length > 6 && <button className="dv2-mais" onClick={() => setMostrarTodos(!mostrarTodos)}>{mostrarTodos ? "Mostrar menos" : `Ver todos os ${alertas.length}`}</button>}
                </div>
              }
              pagos={
                <div className="dv2-card">
                  <div className="dv2-card-topo"><h3>Pago à Receita, mês a mês</h3><span>DARF e DAS arrecadados · 13 meses · {reaisCurto(pagosMeses.reduce((s, m) => s + m.total, 0))}</span></div>
                  <div className="dv2-grafico">
                    <ResponsiveContainer width="100%" height={230}>
                      <AreaChart data={pagosMeses} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <defs>
                          {pagadoras.map((p, i) => (
                            <linearGradient key={p.raiz} id={`fx-pg-${i}`} x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={CORES_PAGADORAS[i % CORES_PAGADORAS.length]} stopOpacity={0.45} />
                              <stop offset="100%" stopColor={CORES_PAGADORAS[i % CORES_PAGADORAS.length]} stopOpacity={0.04} />
                            </linearGradient>
                          ))}
                        </defs>
                        <CartesianGrid vertical={false} stroke="var(--border)" />
                        <XAxis dataKey="rotulo" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} interval={0} />
                        <YAxis width={48} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={(v: number) => milCurto(v)} />
                        <Tooltip content={<DicaGrafico />} cursor={{ stroke: "var(--line-strong)" }} />
                        {pagadoras.map((p, i) => (
                          <Area key={p.raiz} type="monotone" dataKey={p.raiz} name={p.nome} stackId="1" stroke={CORES_PAGADORAS[i % CORES_PAGADORAS.length]} strokeWidth={2} fill={`url(#fx-pg-${i})`} />
                        ))}
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="dv2-legenda-linha">{pagadoras.map((p, i) => <span key={p.raiz}><i style={{ background: CORES_PAGADORAS[i % CORES_PAGADORAS.length] }} />{p.nome}<b>{reaisCurto(p.total)}</b></span>)}</p>
                </div>
              }
            />

            {/* Empresas ligadas à Receita */}
            <section className="fx-bloco">
              <div className="fx-bloco-cabeca"><h2>Ligadas à Receita</h2><span className="muted">contrato do SERPRO e certificado no Brasico · clique para ver tudo</span></div>
              <div className="fx-cartoes">
                {comAcesso.map((e) => {
                  const l = leituras.get(e.raiz);
                  const matriz = e.cnpj.slice(8, 12) === "0001";
                  return (
                    <button key={e.cnpj} className="fx-cartao rico" onClick={() => abrir(e.cnpj)}>
                      <div className="fx-cartao-topo">
                        <div><strong>{e.apelido}</strong><span className="fx-cnpj">{cnpjFmt(e.cnpj)}</span></div>
                        <span className="fx-tag">{e.simples ? "Simples" : e.regime ? e.regime.replace("LUCRO ", "L. ").toLowerCase() : "—"}</span>
                      </div>
                      <p className="fx-papel">{e.papel}</p>
                      {matriz && l ? (
                        <dl className="fx-medidas">
                          <div><dt>Certidão</dt><dd className={l.sit?.certidao?.vencida ? "fx-perigo" : "fx-ok"}>{l.sit?.certidao ? (l.sit.certidao.vencida ? "vencida" : `até ${diaCurto(l.sit.certidao.validade)}`) : "—"}</dd></div>
                          <div><dt>Débitos em aberto</dt><dd className={l.sit?.totalDebitos ? "fx-perigo" : ""}>{l.sit ? reaisCurto(l.sit.totalDebitos) : "—"}</dd></div>
                          <div><dt>Parcelas em atraso</dt><dd className={l.parcelasAtraso ? "fx-perigo" : ""}>{l.sit ? l.parcelasAtraso : "—"}</dd></div>
                          <div><dt>Sem ler no e-CAC</dt><dd className={l.naoLidas.length ? "fx-alerta" : ""}>{l.naoLidas.length}</dd></div>
                          <div><dt>DCTFWeb entregues</dt><dd>{l.dctf.length ? `${l.dctf.filter((d) => d.entregue).length} de ${l.dctf.length} meses` : "—"}</dd></div>
                          <div><dt>Pago em 12 meses</dt><dd>{reaisCurto(l.pago12m)}</dd></div>
                        </dl>
                      ) : (
                        <p className="fx-nota">Impostos federais apurados pela matriz. {e.observacao}</p>
                      )}
                      <span className="fx-rodape">{l?.sitEm ? `Receita lida em ${dataHora(l.sitEm)}` : "ainda sem relatório lido"}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Demais empresas do grupo */}
            <section className="fx-bloco">
              <div className="fx-bloco-cabeca"><h2>Demais empresas do grupo</h2><span className="muted">cadastro oficial da Receita, atualizado todo mês</span></div>
              <div className="fx-cartoes compactos">
                {semAcesso.map((e) => (
                  <button key={e.cnpj} className="fx-cartao" onClick={() => abrir(e.cnpj)}>
                    <div className="fx-cartao-topo">
                      <div><strong>{e.apelido}</strong><span className="fx-cnpj">{cnpjFmt(e.cnpj)}</span></div>
                      <span className={e.situacao === "ATIVA" ? "fx-tag ok" : "fx-tag perigo"}>{(e.situacao ?? "—").toLowerCase()}</span>
                    </div>
                    <p className="fx-papel">{e.papel}</p>
                    <span className="fx-rodape">{GRUPOS[e.grupo] ?? e.grupo} · {(e.municipio ?? "").toLowerCase()} · {e.regime ? e.regime.toLowerCase() : e.simples ? "simples" : "regime não informado"}</span>
                  </button>
                ))}
              </div>
            </section>

            {/* Desligadas do grupo: sem vínculo, só histórico (fora dos números e alertas acima) */}
            {desligadas.length > 0 && (
              <details className="fx-bloco fx-desligadas">
                <summary className="fx-bloco-cabeca">
                  <h2>Desligadas do grupo</h2>
                  <span className="muted">{plural(desligadas.length, "empresa", "empresas")} sem vínculo desde {dia(desligadas[0].desligada_em)} · só histórico, fora dos números e alertas</span>
                </summary>
                {desligadas[0].desligada_motivo && <p className="fx-nota">{desligadas[0].desligada_motivo}</p>}
                <div className="fx-cartoes compactos">
                  {desligadas.map((e) => (
                    <button key={e.cnpj} className="fx-cartao desligada" onClick={() => abrir(e.cnpj)}>
                      <div className="fx-cartao-topo">
                        <div><strong>{e.apelido}</strong><span className="fx-cnpj">{cnpjFmt(e.cnpj)}</span></div>
                        <span className="fx-tag">desligada</span>
                      </div>
                      <p className="fx-papel">{e.papel}</p>
                      <span className="fx-rodape">{(e.municipio ?? "").toLowerCase()} · desligada em {dia(e.desligada_em)}</span>
                    </button>
                  ))}
                </div>
              </details>
            )}

            {/* Biblioteca e mapa */}
            <section className="fx-bloco fx-biblioteca">
              <div className="fx-bloco-cabeca"><h2>Consulta</h2><span className="muted">o guia fiscal do grupo e o que ainda falta ligar</span></div>
              <div className="fx-atalhos">
                {[
                  { id: "acessos", t: "O que temos e o que falta", d: `${fontes.filter((f) => f.situacao === "temos").length} fontes ligadas · ${fontes.filter((f) => f.situacao !== "temos").length} por ligar` },
                  { id: "dividas", t: "Levantamento de dívidas e plano", d: "levantamento de 20/10, PERSE e parcelamentos em risco (05/11) e o plano" },
                  { id: "empresas", t: "Mapa societário e organograma", d: "quem é sócio de quem e as obrigações de cada um" },
                  { id: "mapa", t: "Órgãos e obrigações", d: "Receita, eSocial, notas, Estado, prefeituras, certidões, bancos" },
                  { id: "calendario", t: "Calendário fiscal", d: "os prazos de cada mês" },
                  { id: "reforma", t: "Reforma tributária", d: "IBS e CBS para restaurantes e hotéis" },
                  { id: "roteiro", t: "Roteiro e perguntas ao contador", d: "as fases até a área fiscal ficar completa" },
                  { id: "referencias", t: "Glossário e fontes", d: "cada sigla explicada" },
                ].map((x) => (
                  <button key={x.id} className="fx-atalho" onClick={() => setLeitor(x.id)}><strong>{x.t}</strong><span>{x.d}</span></button>
                ))}
              </div>
            </section>
            </>)}
          </>
        )}

        {/* ===== Painel da empresa ===== */}
        {empresaAberta && (
          <PainelEmpresa
            e={empresaAberta} l={leituras.get(empresaAberta.raiz) ?? null} ligada={ligadas.has(empresaAberta.raiz)}
            config={configs.find((c) => c.id === empresaAberta.raiz)} certs={certs} aba={aba} setAba={setAba}
            fechar={() => abrir(null)} gasto={gasto} ciclo={ciclo} rodando={rodando(empresaAberta.raiz)}
            pedir={pedir} abrirRelatorio={abrirRelatorio} abrirRecibo={abrirRecibo}
            notas={{
              nfe: notasMeses.filter((n) => n.empresa_cnpj.startsWith(empresaAberta.raiz)),
              nfse: nfseMeses.filter((n) => n.empresa_cnpj.startsWith(empresaAberta.raiz)),
              leiturasNfe: leiturasNfe.filter((n) => n.cnpj.startsWith(empresaAberta.raiz)),
              leiturasNfse: leiturasNfse.filter((n) => n.cnpj.startsWith(empresaAberta.raiz)),
            }}
          />
        )}

        {/* ===== Leitor do guia, mapa e custos ===== */}
        {leitor && (
          <Gaveta titulo={leitor === "custos" ? "Gastos com o SERPRO e rotina" : leitor === "acessos" ? "O que temos e o que falta" : ({ dividas: "Dívidas e plano de pagamento", empresas: "Mapa societário e organograma", mapa: "Órgãos e obrigações", calendario: "Calendário fiscal", reforma: "Reforma tributária", roteiro: "Roteiro e perguntas", referencias: "Glossário e fontes" } as Record<string, string>)[leitor] ?? ""} fechar={() => setLeitor(null)}>
            {leitor === "custos" ? (
              <Custos empresas={comAcesso.filter((e) => e.cnpj.slice(8, 12) === "0001")} configs={configs} gasto={gasto} ciclo={ciclo} chamadas={chamadas} rotinas={rotinas} alternar={alternarRotina} />
            ) : leitor === "acessos" ? (
              <Acessos fontes={fontes} />
            ) : (
              <Acervo capitulos={acervo.filter((c) => c.secao === leitor)} aviso={leitor === "dividas" ? "Levantamento de 20/10/2026, feito à mão, e a atualização de 05/11/2026 (capítulo 25: PERSE e parcelamentos em risco). Os débitos de hoje estão em cada empresa, lidos do relatório oficial da Receita." : undefined} />
            )}
          </Gaveta>
        )}

        {confirmar && (
          <div className="rf-confirmar" role="dialog" aria-label="Confirmar consulta cobrada">
            <div><strong>{confirmar.titulo}</strong><span className="muted">Custo: {confirmar.custo}, na conta do SERPRO desta empresa.</span></div>
            <span className="rf-acoes"><button className="small" onClick={() => enviar(confirmar)}>Consultar</button><button className="ghost small" onClick={() => setConfirmar(null)}>Cancelar</button></span>
          </div>
        )}
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------
// Um CNPJ por vez (aba do topo): cabeçalho, um cartão por órgão, o que fazer primeiro, próximos vencimentos,
// a Receita (só a matriz: os federais das filiais são apurados nela) e o painel de dívidas só deste CNPJ.
// ---------------------------------------------------------------------
const NOME_ORGAO: Record<string, string> = { "Receita Federal": "Receita Federal", PGFN: "PGFN · dívida ativa", Estado: "Estado · SEFAZ-RN", Prefeitura: "Prefeitura", FGTS: "FGTS" };
const TEXTO_SITUACAO: Record<Divida["situacao"], (n: number) => string> = {
  vencido: (n) => plural(n, "lançamento vencido", "lançamentos vencidos"),
  parcela_atraso: (n) => plural(n, "acordo com parcela atrasada", "acordos com parcela atrasada"),
  a_vencer: (n) => plural(n, "a vencer", "a vencer"),
  parcelado: (n) => plural(n, "parcelado em dia", "parcelados em dia"),
};
const COR_ORGAO_FOCO: Record<string, string> = { "Receita Federal": "var(--dv-1)", Prefeitura: "var(--dv-2)", FGTS: "var(--dv-3)", PGFN: "var(--dv-4)", Estado: "var(--dv-5)" };
function FocoEmpresa({ e, l, ligada, dividas, alertas, empresas, abrir, respostas, pedir, abrirRecibo, rodando }: {
  e: FiscalEmpresa; l: Leitura | null; ligada: boolean; dividas: Divida[]; alertas: Alerta[]; empresas: FiscalEmpresa[];
  abrir: (cnpj: string | null, aba?: string) => void; respostas: Resposta[];
  pedir: (empresa: string, tipo: Tipo, parametros: Record<string, unknown>, titulo: string, custo: string) => void;
  abrirRecibo: (r: Resposta) => void; rodando: boolean;
}) {
  const hoje = hojeSP();
  const matriz = e.cnpj.slice(8, 12) === "0001";
  const filial = !matriz ? empresas.find((x) => x.raiz === e.raiz && x.cnpj.slice(8, 12) === "0001") : null;
  const certidao = l?.sit?.certidao ?? null;
  const vencimentos = dividas.filter((d) => d.situacao === "a_vencer" && d.vencimento).sort((a, b) => (a.vencimento ?? "").localeCompare(b.vencimento ?? "")).slice(0, 6);
  const regime = e.simples ? "Simples Nacional" : e.regime ? e.regime.charAt(0) + e.regime.slice(1).toLowerCase() : null;
  const temReceita = matriz && ligada && !!l;
  const sem = (v: number) => reaisCurto(v).replace(/^R\$\s?/, "");

  // Apurado (MIT) × pago nos 13 últimos meses, desta raiz
  const meses: string[] = [];
  for (let i = 12; i >= 0; i--) meses.push(new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1 - i, 1)).toISOString().slice(0, 7));
  const mitMes = new Map<string, number>();
  for (const a of l?.mit ?? []) mitMes.set(`${a.periodo.slice(0, 4)}-${a.periodo.slice(4, 6)}`, a.valor);
  const temMit = (l?.mit.length ?? 0) > 0;
  const serie = meses.map((m) => ({
    rotulo: rotuloMes(m),
    apurado: mitMes.get(m) ?? 0,
    pago: (l?.pagamentos ?? []).filter((p) => (p.data_arrecadacao ?? "").startsWith(m)).reduce((s, p) => s + Number(p.valor_total ?? 0), 0),
  }));
  const totPago = serie.reduce((s, x) => s + x.pago, 0), totApurado = serie.reduce((s, x) => s + x.apurado, 0);
  const dctfOk = l?.dctf.filter((d) => d.entregue).length ?? 0;

  const kpis = temReceita && l ? (<>
    <div className="dv2-card dv2-kpi">
      <span className="dv2-kpi-rotulo">Pago à Receita em 12 meses</span>
      <span className="dv2-kpi-valor"><small>R$</small>{sem(l.pago12m)}</span>
      <Faisca valores={serie.map((x) => x.pago)} />
    </div>
    <button className="dv2-card dv2-kpi" onClick={() => abrir(e.cnpj, "debitos")}>
      <span className="dv2-kpi-rotulo">Parcelas em atraso</span>
      <span className="dv2-kpi-valor">{l.sit ? l.parcelasAtraso : "—"}</span>
      <span className="dv2-kpi-pe">{l.parcelasAtraso >= 3 ? <span className="dv2-tag erro">risco de rescisão</span> : l.parcelasAtraso ? <span className="dv2-tag atencao">3 rescindem o parcelamento</span> : "parcelamentos em dia"}</span>
    </button>
    <button className="dv2-card dv2-kpi" onClick={() => abrir(e.cnpj, "mensagens")}>
      <span className="dv2-kpi-rotulo">Caixa postal do e-CAC</span>
      <span className="dv2-kpi-valor">{l.naoLidas.length} <small>sem ler</small></span>
      <span className="dv2-kpi-pe">{l.naoLidas.length ? <span className="dv2-tag atencao">ler antes da ciência automática</span> : `${plural(l.mensagens.length, "mensagem", "mensagens")} lidas`}</span>
    </button>
    <button className="dv2-card dv2-kpi" onClick={() => abrir(e.cnpj, "declaracoes")}>
      <span className="dv2-kpi-rotulo">DCTFWeb entregues</span>
      <span className="dv2-kpi-valor">{l.dctf.length ? <>{dctfOk} <small>de {l.dctf.length} meses</small></> : "—"}</span>
      <span className="dv2-kpi-pe">{l.dctf.length && dctfOk < l.dctf.length ? <span className="dv2-tag atencao">{plural(l.dctf.length - dctfOk, "mês sem recibo", "meses sem recibo")}</span> : "recibo de cada mês no e-CAC"}</span>
    </button>
  </>) : (
    <div className="dv2-card dv2-kpi">
      <span className="dv2-kpi-rotulo">Próximo vencimento</span>
      <span className="dv2-kpi-valor">{vencimentos[0] ? diaCurto(vencimentos[0].vencimento) : "—"}</span>
      <span className="dv2-kpi-pe">{vencimentos[0] ? `${vencimentos[0].categoria} · ${reais(vencimentos[0].total)}` : "nenhuma guia a vencer registrada"}</span>
    </div>
  );

  const atencao = (
    <div className="dv2-card dv2-atencao">
      <div className="dv2-card-topo"><h3>O que fazer primeiro</h3><span>{alertas.length ? `${plural(alertas.length, "ponto", "pontos")} · os urgentes primeiro` : "nada pendente"}</span></div>
      {alertas.length === 0 ? <p className="dv2-vazio">✓ Nada pendente neste CNPJ.</p> : (
        <ul className="dv2-alertas">
          {alertas.map((x, i) => (
            <li key={i}>
              <button onClick={() => abrir(e.cnpj, /caixa postal/.test(x.detalhe) ? "mensagens" : /débito|dívida|parcela|certid|simples|transação/i.test(x.titulo) ? "debitos" : "resumo")}>
                <span className={`dv2-tag ${x.nivel}`}>{x.nivel === "erro" ? "urgente" : x.nivel === "atencao" ? "atenção" : "aviso"}</span>
                <span className="dv2-alerta-txt"><strong>{x.titulo}</strong><span>{x.detalhe}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const pagos = temReceita ? (
    <div className="dv2-card">
      <div className="dv2-card-topo"><h3>{temMit ? "Apurado × pago, mês a mês" : "Pago à Receita, mês a mês"}</h3><span>{temMit ? "o que o MIT apurou e o que foi arrecadado" : "DARF e DAS arrecadados"} · 13 meses</span></div>
      <div className="dv2-grafico">
        <ResponsiveContainer width="100%" height={230}>
          <AreaChart data={serie} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="fxf-ap" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--dv-1)" stopOpacity={0.4} /><stop offset="100%" stopColor="var(--dv-1)" stopOpacity={0.03} /></linearGradient>
              <linearGradient id="fxf-pg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--ok)" stopOpacity={0.4} /><stop offset="100%" stopColor="var(--ok)" stopOpacity={0.03} /></linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="rotulo" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} interval={0} />
            <YAxis width={48} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={(v: number) => milCurto(v)} />
            <Tooltip content={<DicaGrafico />} cursor={{ stroke: "var(--line-strong)" }} />
            {temMit && <Area type="monotone" dataKey="apurado" name="Apurado no MIT" stroke="var(--dv-1)" strokeWidth={2} fill="url(#fxf-ap)" />}
            <Area type="monotone" dataKey="pago" name="Pago" stroke="var(--ok)" strokeWidth={2} fill="url(#fxf-pg)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="dv2-legenda-linha">
        {temMit && <span><i style={{ background: "var(--dv-1)" }} />apurado<b>{reaisCurto(totApurado)}</b></span>}
        <span><i style={{ background: "var(--ok)" }} />pago<b>{reaisCurto(totPago)}</b></span>
        {temMit && totApurado > totPago && <span><span className="dv2-tag atencao">diferença {reaisCurto(totApurado - totPago)}</span></span>}
      </p>
    </div>
  ) : undefined;

  // Situação em cada órgão (com a data da leitura) e os próximos vencimentos
  const meio = (
    <div className="dv2-duas larga">
      <div className="dv2-card">
        <div className="dv2-card-topo"><h3>Situação em cada órgão</h3><span>quanto deve, em que situação e de quando é a leitura</span></div>
        <div className="dv2-orgaos-grade">
          {ORGAOS.map((o) => {
            const ds = dividas.filter((d) => d.orgao === o);
            const v = ds.reduce((s, d) => s + (d.total ?? 0), 0);
            const vivo = ds.some((d) => d.aoVivo);
            const base = ds.map((d) => d.dataBase).sort().pop();
            const inscr = o === "PGFN" && matriz ? (l?.inscricoesPgfn ?? []) : [];
            const sit = SITUACOES.map((x) => ({ ...x, n: ds.filter((d) => d.situacao === x.id).length })).filter((x) => x.n);
            const ruim = ds.some((d) => d.situacao === "vencido" || d.situacao === "parcela_atraso") || inscr.length > 0;
            const naMatriz = !matriz && (o === "Receita Federal" || o === "PGFN");
            const velho = !!base && !vivo && diasEntre(base, hoje) > 21;
            return (
              <div key={o} className="dv2-orgao" style={{ ["--cor" as string]: COR_ORGAO_FOCO[o] }}>
                <span className="dv2-orgao-nome"><i />{NOME_ORGAO[o]}{ruim && !naMatriz && <span className="dv2-tag erro">em atraso</span>}</span>
                <b>{naMatriz ? "na matriz" : v ? reais(v) : inscr.length ? plural(inscr.length, "inscrição", "inscrições") : ds.length ? "negociado" : "nada"}</b>
                <small>
                  {naMatriz ? "apurado e cobrado no CNPJ da matriz"
                    : inscr.length ? `${inscr.filter((x) => x.ajuizada).length} já na Justiça · valores no Regularize`
                    : sit.length ? sit.map((x) => TEXTO_SITUACAO[x.id](x.n)).join(" · ")
                    : "nada registrado"}
                </small>
                {!naMatriz && (ds.length > 0 || inscr.length > 0) && (
                  <small className="dv2-orgao-quando">{vivo && l?.sitEm ? `Receita de ${dataHora(l.sitEm)}` : base ? `lido em ${dia(base)}` : ""}{velho && <span className="dv2-tag atencao">desatualizado</span>}</small>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="dv2-card">
        <div className="dv2-card-topo"><h3>Próximos vencimentos</h3><span>guias a vencer registradas</span></div>
        {vencimentos.length === 0 ? <p className="dv2-vazio">Nenhuma guia a vencer registrada.</p> : (
          <ul className="dv2-prazos">
            {vencimentos.map((d) => (
              <li key={d.id}>
                <span className="dv2-prazo-dia"><b>{d.vencimento?.slice(8, 10)}</b><small>{MESES_CURTOS[Number(d.vencimento?.slice(5, 7)) - 1]}</small></span>
                <span className="dv2-prazo-txt"><strong>{d.categoria}</strong><small>{d.orgao}{d.vencimento ? ` · ${diasEntre(hoje, d.vencimento) >= 0 ? `em ${plural(diasEntre(hoje, d.vencimento), "dia", "dias")}` : "vencida"}` : ""}</small></span>
                <b>{reais(d.total)}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );

  return (
    <div className="fxf">
      <header className="dv2-card dv2-empresa">
        <div className="dv2-empresa-txt">
          <span className="dv2-rotulo">{e.apelido}{regime ? ` · ${regime}` : ""}</span>
          <h2>{e.papel}</h2>
          <p>{cnpjFmt(e.cnpj)}{e.municipio ? ` · ${e.municipio.toLowerCase()}` : ""}{e.unidades ? ` · ${e.unidades}` : ""}</p>
        </div>
        <div className="dv2-empresa-selos">
          {e.situacao && e.situacao !== "ATIVA" && <span className="dv2-tag">inscrição {e.situacao.toLowerCase()}</span>}
          {certidao && <span className={certidao.vencida ? "dv2-tag erro" : "dv2-tag ok"}>{certidao.vencida ? `certidão federal vencida desde ${dia(certidao.validade)}` : `certidão federal até ${dia(certidao.validade)}`}</span>}
          <button className="small" onClick={() => abrir(e.cnpj, matriz && ligada ? "resumo" : "cadastro")}>
            {matriz && ligada ? "Declarações, caixa postal e pagamentos ›" : "Cadastro e notas fiscais ›"}
          </button>
        </div>
      </header>
      {filial && <p className="dv2-aviso">{e.situacao && e.situacao !== "ATIVA" && e.observacao ? e.observacao : `Filial: os impostos federais (Receita e PGFN) são apurados e cobrados na matriz, ${filial.papel}. Aqui ficam o Estado, a prefeitura e o FGTS deste CNPJ.`}</p>}

      <PainelDividas dividas={dividas} empresas={empresas} rotulo="Total devido por este CNPJ" umCnpj kpis={kpis} atencao={atencao} pagos={pagos} meio={meio} />

      {temReceita && l && <Ecac e={e} l={l} respostas={respostas} pedir={pedir} abrirRecibo={abrirRecibo} rodando={rodando} />}
    </div>
  );
}

// ---------------------------------------------------------------------
// e-CAC na aba do CNPJ (08/12/2026, o dono juntou as prévias A e B): a grade mês a mês (DCTFWeb, MIT ou Simples, o que
// foi pago e a caixa postal) e, embaixo, os painéis "apurado × pago", caixa postal, parcelamentos e guias e documentos.
// As guias e comprovantes são emissões do Integra Contador (R$ 0,32 cada, com confirmação), lote tipo "servico".
// ---------------------------------------------------------------------
const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (m: string) => `${MESES_CURTOS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const CUSTO_EMISSAO = "R$ 0,32";
const milCurto = (v: number) => (v >= 1e6 ? `${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} mi` : v >= 1e3 ? `${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : v ? v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : "0");
// Nome curto para o bloco pequeno da faixa: "Brasico77 · filial 0003" vira "Filial 0003", "Associação Genesis" vira "Genesis"
const nomeCurto = (n: string) => n.replace(/^.*filial\s*/i, "Filial ").replace(/^Associação\s+/i, "");
const CORES_EMPRESA = ["var(--dv-1)", "var(--dv-2)", "var(--dv-3)", "var(--dv-4)", "var(--dv-5)", "#8fb3a8", "#c98a9a"];
const CORES_PAGADORAS = ["var(--dv-1)", "var(--dv-2)", "var(--dv-3)", "var(--dv-4)", "var(--dv-5)"];
// Linha pequena (faísca) dentro de um número: a forma dos 13 meses, sem eixo
function Faisca({ valores }: { valores: number[] }) {
  const max = Math.max(1, ...valores), w = 120, h = 30;
  const pts = valores.map((v, i) => `${(i * w) / Math.max(1, valores.length - 1)},${h - 3 - (v / max) * (h - 8)}`).join(" ");
  return (
    <svg className="dv2-faisca" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline points={`0,${h} ${pts} ${w},${h}`} fill="color-mix(in srgb, var(--ok) 16%, transparent)" stroke="none" />
      <polyline points={pts} fill="none" stroke="var(--ok)" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function Ecac({ e, l, respostas, pedir, abrirRecibo, rodando }: {
  e: FiscalEmpresa; l: Leitura; respostas: Resposta[];
  pedir: (empresa: string, tipo: Tipo, parametros: Record<string, unknown>, titulo: string, custo: string) => void;
  abrirRecibo: (r: Resposta) => void; rodando: boolean;
}) {
  const [mesPago, setMesPago] = useState<string | null>(null);
  // As 13 últimas competências, até o mês passado
  const hoje = hojeSP();
  const meses: string[] = [];
  for (let i = 13; i >= 1; i--) {
    const d = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1 - i, 1));
    meses.push(d.toISOString().slice(0, 7));
  }
  const ultimo = meses[meses.length - 1];
  const chaveMes = (p: string) => `${p.slice(0, 4)}-${p.slice(4, 6)}`;
  const dctf = new Map(l.dctf.map((d) => [d.mes, d]));
  const mit = new Map<string, Leitura["mit"][number]>();
  for (const a of l.mit) {
    const k = chaveMes(a.periodo), x = mit.get(k);
    if (!x || (a.encerramento ?? "") > (x.encerramento ?? "")) mit.set(k, a);
  }
  const simples = new Map(l.simples.map((s) => [chaveMes(s.periodo), s]));
  const pagosMes = new Map<string, Pagamento[]>();
  for (const p of l.pagamentos) {
    const k = (p.data_arrecadacao ?? "").slice(0, 7);
    if (k) pagosMes.set(k, [...(pagosMes.get(k) ?? []), p]);
  }
  const somaPagos = (k: string) => (pagosMes.get(k) ?? []).reduce((s, p) => s + Number(p.valor_total ?? 0), 0);
  const msgsMes = new Map<string, Mensagem[]>();
  for (const m of l.mensagens) {
    const k = (m.enviada_em ?? "").slice(0, 7);
    if (k) msgsMes.set(k, [...(msgsMes.get(k) ?? []), m]);
  }
  const temMit = l.mit.length > 0, temSimples = l.simples.length > 0;

  // Guias e comprovantes: a resposta já emitida (abre o PDF) ou o pedido novo (com confirmação do custo)
  const achar = (servico: string, dados: unknown) => respostas.find((r) => r.servico === servico && JSON.stringify(r.pedido) === JSON.stringify(dados) && r.tem_pdf);
  const emitir = (servico: string, dados: unknown, titulo: string) => pedir(e.raiz, "servico", { itens: [{ servico, dados }] }, `${titulo} · ${e.apelido}`, CUSTO_EMISSAO);
  function BotaoPdf({ servico, dados, titulo, rotulo = "Gerar" }: { servico: string; dados: unknown; titulo: string; rotulo?: string }) {
    const r = achar(servico, dados);
    return r ? (
      <span className="fxe-bt-dupla">
        <button className="small" onClick={() => abrirRecibo(r)}>Abrir PDF</button>
        <button className="ghost small" disabled={rodando} onClick={() => emitir(servico, dados, titulo)} title={`Gerar de novo (${CUSTO_EMISSAO})`}>↻</button>
      </span>
    ) : <button className="small" disabled={rodando} onClick={() => emitir(servico, dados, titulo)}>{rodando ? "Consultando…" : `${rotulo} · ${CUSTO_EMISSAO}`}</button>;
  }

  // Guia só de declaração transmitida (com recibo)
  const dctfGuias = l.dctf.filter((d) => d.entregue && d.resposta.pedido).slice(0, 12);
  const [guiaDctf, setGuiaDctf] = useState(dctfGuias[0]?.mes ?? "");
  const dctfSel = dctfGuias.find((d) => d.mes === guiaDctf);
  const periodosSn = l.simples.slice(0, 12);
  const [dasMes, setDasMes] = useState(periodosSn[0]?.periodo ?? "");
  const [parcela, setParcela] = useState(l.parcelasAbertas[0]?.codigo ?? 0);
  const ultimasMsgs = l.mensagens.slice(0, 5);
  const rescindidos = l.parcelamentos.filter((p) => /rescis|exclu|cancel/i.test(p.situacao));
  const ativos = l.parcelamentos.filter((p) => /ativo|em dia|parcelamento/i.test(p.situacao) && !/rescis|exclu|cancel|encerr/i.test(p.situacao));

  return (
    <section className="fxe" aria-label="e-CAC">
      <div className="dv2-card-topo fxe-topo"><h3>e-CAC mês a mês</h3><span>lido pelo SERPRO{l.sitEm ? ` · situação fiscal de ${dataHora(l.sitEm)}` : ""} · DCTFWeb, apurado, pago e caixa postal de cada mês</span></div>
      <div className="fxe-grade-caixa">
        <table className="fxe-grade">
          <thead><tr><th scope="col">Competência</th>{meses.map((m) => <th key={m} scope="col" className={m === ultimo ? "agora" : ""}>{rotuloMes(m)}</th>)}</tr></thead>
          <tbody>
            {l.dctf.length > 0 && (
              <tr><th scope="row"><b>DCTFWeb</b><small>INSS e retenções</small></th>
                {meses.map((m) => {
                  const d = dctf.get(m);
                  return <td key={m} className={m === ultimo ? "agora" : ""}>{d?.entregue
                    ? <button className="fxe-ok" title={`Entregue · abrir o recibo de ${rotuloMes(m)}`} onClick={() => abrirRecibo(d.resposta)}>✓</button>
                    : d ? <span className={m === ultimo ? "fxe-espera" : "fxe-falta"} title={m === ultimo ? "Ainda sem recibo (mês no prazo)" : "Sem recibo da declaração"}>{m === ultimo ? "…" : "!"}</span>
                    : <span className="fxe-nada" title="Ainda não lido">·</span>}</td>;
                })}
              </tr>
            )}
            {temMit && (
              <tr><th scope="row"><b>MIT · apurado</b><small>IRPJ, CSLL, PIS e Cofins</small></th>
                {meses.map((m) => { const a = mit.get(m); return <td key={m} className={`fxe-v${a ? "" : " z"}${m === ultimo ? " agora" : ""}`} title={a ? `${reais(a.valor)}${a.encerrada ? " · encerrada" : " · em aberto"}` : ""}>{a ? milCurto(a.valor) : "—"}</td>; })}
              </tr>
            )}
            {temSimples && (
              <tr><th scope="row"><b>Simples (PGDAS-D)</b><small>declaração e DAS</small></th>
                {meses.map((m) => {
                  const sn = simples.get(m);
                  return <td key={m} className={m === ultimo ? "agora" : ""}>{!sn ? <span className="fxe-nada">·</span>
                    : !sn.declaracoes ? <span className="fxe-falta" title="Sem declaração">!</span>
                    : sn.dasEmAberto ? <span className="fxe-espera" title="Declarado, DAS em aberto">DAS</span>
                    : <span className="fxe-ok" title="Declarado e DAS pago">✓</span>}</td>;
                })}
              </tr>
            )}
            <tr><th scope="row"><b>Pago no mês</b><small>DARF e DAS arrecadados · clique</small></th>
              {meses.map((m) => {
                const v = somaPagos(m);
                return <td key={m} className={`fxe-v${v ? "" : " z"}${m === ultimo ? " agora" : ""}${mesPago === m ? " sel" : ""}`}>
                  {v ? <button className="fxe-pago" onClick={() => setMesPago(mesPago === m ? null : m)} aria-expanded={mesPago === m} title={`${pagosMes.get(m)?.length ?? 0} pagamentos · ${reais(v)}`}>{milCurto(v)}</button> : "0"}
                </td>;
              })}
            </tr>
            <tr><th scope="row"><b>Caixa postal</b><small>mensagens recebidas</small></th>
              {meses.map((m) => {
                const ms = msgsMes.get(m) ?? [];
                return <td key={m} className={m === ultimo ? "agora" : ""} title={ms.map((x) => x.assunto).join("\n")}>
                  {ms.slice(0, 4).map((x, i) => <i key={i} className={`fxe-msg${!x.lida_na_receita ? " nova" : temas(x.assunto).some((t) => t.nivel === "erro") ? " grave" : ""}`} />)}
                  {ms.length > 4 && <small className="fxe-mais">+{ms.length - 4}</small>}
                </td>;
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {mesPago && (
        <div className="fxe-pagos">
          <div className="fxe-pagos-cab"><strong>Pagamentos de {rotuloMes(mesPago)}</strong><span className="muted">{plural(pagosMes.get(mesPago)?.length ?? 0, "documento", "documentos")} · {reais(somaPagos(mesPago))}</span><button className="ghost small" onClick={() => setMesPago(null)}>Fechar</button></div>
          <ul>
            {(pagosMes.get(mesPago) ?? []).map((p) => (
              <li key={p.numero_documento}>
                <span className="fxe-pg-dia">{diaCurto(p.data_arrecadacao)}</span>
                <span className="fxe-pg-txt"><strong>{p.descricao_receita || `Código ${p.codigo_receita}`}</strong><small>{/SIMPLES/i.test(p.tipo_documento) ? "DAS" : "DARF"}{p.periodo_apuracao ? ` · período ${p.periodo_apuracao.slice(5, 7)}/${p.periodo_apuracao.slice(0, 4)}` : ""} · nº {p.numero_documento}</small></span>
                <b>{reais(p.valor_total)}</b>
                <BotaoPdf servico="PAGTOWEB/COMPARRECADACAO72" dados={{ numeroDocumento: p.numero_documento }} titulo={`Comprovante do pagamento ${p.numero_documento}`} rotulo="Comprovante" />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="fxe-paineis">
        <div className="fxe-painel">
          <div className="fxe-painel-cab"><h3>Caixa postal</h3><span className={l.naoLidas.length ? "fxf-pill atencao" : "muted"}>{l.naoLidas.length ? `${l.naoLidas.length} sem ler` : "tudo lido"}</span></div>
          {ultimasMsgs.length === 0 ? <p className="muted fxf-vazio">Nenhuma mensagem lida ainda.</p> : (
            <ul className="fxe-lista">
              {ultimasMsgs.map((m) => {
                const grave = temas(m.assunto).find((t) => t.nivel === "erro");
                return (
                  <li key={m.isn}>
                    <span className={!m.lida_na_receita ? "fxf-pill atencao" : grave ? "fxf-pill erro" : "fxf-pill"}>{!m.lida_na_receita ? "nova" : grave ? grave.rotulo.toLowerCase() : "lida"}</span>
                    <span className="fxe-lista-txt"><strong>{m.assunto}</strong><small>{!m.lida_na_receita && m.ciencia_em ? `ciência automática em ${diaCurto(m.ciencia_em)}` : m.remetente}</small></span>
                    <span className="fxe-lista-dia">{diaCurto(m.enviada_em)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="fxe-painel">
          <div className="fxe-painel-cab"><h3>Parcelamentos</h3><span className="muted">3 parcelas em atraso rescindem</span></div>
          {l.atrasos.length === 0 && rescindidos.length === 0 && ativos.length === 0 ? <p className="muted fxf-vazio">Nenhum parcelamento no relatório.</p> : (
            <ul className="fxe-lista">
              {l.atrasos.map((p, i) => (
                <li key={`a${i}`}>
                  <span className="fxe-lista-txt"><strong>{p.sistema}{p.numero ? ` ${p.numero}` : ""}</strong>
                    <span className="fxe-risco" role="img" aria-label={`${p.parcelas} de 3 parcelas em atraso`}>{[0, 1, 2].map((k) => <i key={k} className={k < p.parcelas ? "on" : ""} />)}<small>{plural(p.parcelas, "parcela atrasada", "parcelas atrasadas")}</small></span>
                  </span>
                  <span className={`fxe-lista-dia${p.parcelas >= 2 ? " ruim" : ""}`}>{p.valor ? reais(p.valor) : ""}</span>
                </li>
              ))}
              {rescindidos.map((p) => (
                <li key={`r${p.sistema}${p.numero}`}>
                  <span className="fxe-lista-txt"><strong>{p.sistema} nº {p.numero}</strong><small>{p.situacao.toLowerCase()}{p.desde ? ` em ${dia(p.desde)}` : ""}</small></span>
                  <span className="fxf-pill erro">rescindido</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="fxe-painel">
          <div className="fxe-painel-cab"><h3>Guias e documentos</h3><span className="muted">{CUSTO_EMISSAO} cada, com confirmação</span></div>
          <ul className="fxe-guias">
            {dctfGuias.length > 0 && (
              <li>
                <span className="fxe-lista-txt"><strong>Guia da DCTFWeb</strong><small>INSS e retenções do mês</small></span>
                <select value={guiaDctf} onChange={(ev) => setGuiaDctf(ev.target.value)} aria-label="Mês da guia da DCTFWeb">
                  {dctfGuias.map((d) => <option key={d.mes} value={d.mes}>{rotuloMes(d.mes)}</option>)}
                </select>
                {dctfSel && <BotaoPdf servico="DCTFWEB/GERARGUIA31" dados={dctfSel.resposta.pedido} titulo={`Guia da DCTFWeb de ${rotuloMes(dctfSel.mes)}`} />}
              </li>
            )}
            {periodosSn.length > 0 && (
              <li>
                <span className="fxe-lista-txt"><strong>DAS do mês</strong><small>guia do Simples declarado</small></span>
                <select value={dasMes} onChange={(ev) => setDasMes(ev.target.value)} aria-label="Mês do DAS">
                  {periodosSn.map((p) => <option key={p.periodo} value={p.periodo}>{rotuloMes(chaveMes(p.periodo))}{p.dasEmAberto ? " · em aberto" : ""}</option>)}
                </select>
                {dasMes && <BotaoPdf servico="PGDASD/GERARDAS12" dados={{ periodoApuracao: dasMes }} titulo={`DAS de ${rotuloMes(chaveMes(dasMes))}`} />}
              </li>
            )}
            {l.parcelasAbertas.length > 0 && (
              <li>
                <span className="fxe-lista-txt"><strong>DAS da parcela</strong><small>parcelamento do Simples</small></span>
                <select value={parcela} onChange={(ev) => setParcela(Number(ev.target.value))} aria-label="Parcela">
                  {l.parcelasAbertas.map((p) => <option key={p.codigo} value={p.codigo}>{p.mes} · {reais(p.valor)}</option>)}
                </select>
                {parcela > 0 && <BotaoPdf servico="PARCSN/GERARDAS161" dados={{ parcelaParaEmitir: parcela }} titulo={`DAS da parcela ${competencia(parcela)}`} />}
              </li>
            )}
            <li>
              <span className="fxe-lista-txt"><strong>Comprovante de pagamento</strong><small>clique no valor de um mês em &ldquo;Pago no mês&rdquo;</small></span>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------
// Painel de uma empresa
// ---------------------------------------------------------------------
type NotasDaRaiz = { nfe: NotaMes[]; nfse: NfseMes[]; leiturasNfe: LeituraNotas[]; leiturasNfse: LeituraNotas[] };
function PainelEmpresa({ e, l, ligada, config, certs, aba, setAba, fechar, gasto, ciclo, rodando, pedir, abrirRelatorio, abrirRecibo, notas }: {
  e: FiscalEmpresa; l: Leitura | null; ligada: boolean; config?: Config; certs: Certificado[]; aba: string; setAba: (a: string) => void; fechar: () => void;
  gasto: (raiz: string | null, de: string, ate?: string) => number; ciclo: { inicio: string; fim: string }; rodando: boolean;
  pedir: (empresa: string, tipo: Tipo, p: Record<string, unknown>, titulo: string, custo: string) => void;
  abrirRelatorio: (id: string) => void; abrirRecibo: (r: Resposta) => void; notas: NotasDaRaiz;
}) {
  const [aberta, setAberta] = useState<string | null>(null);
  const cert = certs.find((c) => c.cnpj === e.cnpj);
  const temNotas = notas.nfe.length + notas.nfse.length + notas.leiturasNfe.length + notas.leiturasNfse.length > 0;
  const abas = [
    ["resumo", "Resumo"],
    ...(ligada && l ? [["debitos", "Débitos"], ["mensagens", "Caixa postal"], ["declaracoes", "Declarações"], ["pagamentos", "Pagamentos"]] : []),
    ...(temNotas ? [["notas", "Notas fiscais"]] : []),
    ["cadastro", "Cadastro"],
  ];
  const mesAtual = hojeSP().slice(0, 7);
  const nfeMes = notas.nfe.filter((n) => n.mes === mesAtual);
  const nfseMes = (papel: NfseMes["papel"]) => notas.nfse.filter((n) => n.mes === mesAtual && n.papel === papel);
  const atual = abas.some(([id]) => id === aba) ? aba : "resumo";
  return (
    <Gaveta titulo={e.apelido} sub={`${cnpjFmt(e.cnpj)} · ${e.razao ?? ""}`} fechar={fechar}
      topo={<nav className="fx-abas" role="tablist">{abas.map(([id, t]) => <button key={id} role="tab" aria-selected={atual === id} className={atual === id ? "on" : ""} onClick={() => setAba(id)}>{t}</button>)}</nav>}>
      {atual === "resumo" && (
        <>
          {e.observacao && <p className="fx-obs">{e.observacao}</p>}
          {ligada && l ? (
            <>
              <dl className="fx-medidas grande">
                <div><dt>Certidão federal</dt><dd className={l.sit?.certidao?.vencida ? "fx-perigo" : "fx-ok"}>{l.sit?.certidao ? (l.sit.certidao.vencida ? `vencida em ${dia(l.sit.certidao.validade)}` : `${l.sit.certidao.tipo.toLowerCase()}, até ${dia(l.sit.certidao.validade)}`) : "—"}</dd></div>
                <div><dt>Débitos em aberto</dt><dd className={l.sit?.totalDebitos ? "fx-perigo" : ""}>{l.sit ? reais(l.sit.totalDebitos) : "—"}</dd></div>
                <div><dt>Parcelas em atraso</dt><dd className={l.parcelasAtraso ? "fx-perigo" : ""}>{l.sit ? `${l.parcelasAtraso}${l.valorAtraso ? ` · ${reais(l.valorAtraso)}` : ""}` : "—"}</dd></div>
                <div><dt>Dívida ativa (PGFN)</dt><dd className={l.sit && !l.sit.pgfnLimpo ? "fx-alerta" : "fx-ok"}>{l.sit ? (l.sit.pgfnLimpo ? "nada inscrito" : "há inscrição (ver Débitos)") : "—"}</dd></div>
                <div><dt>Caixa postal</dt><dd>{plural(l.naoLidas.length, "mensagem sem ler", "mensagens sem ler")}</dd></div>
                <div><dt>DTE (caixa postal vale como intimação)</dt><dd>{l.dte ?? "—"}</dd></div>
                <div><dt>Certificado digital</dt><dd className={cert?.validade && diasEntre(hojeSP(), diaSP(cert.validade)) < 45 ? "fx-alerta" : ""}>{cert?.validade ? `vale até ${dia(diaSP(cert.validade))}` : "—"}</dd></div>
                <div><dt>Gasto SERPRO no ciclo</dt><dd>{reais(gasto(e.raiz, ciclo.inicio))} de {reais(config?.orcamento_ciclo)}</dd></div>
                {temNotas && <div><dt>NF-e recebidas no mês</dt><dd>{plural(nfeMes.reduce((x, n) => x + n.notas, 0), "nota", "notas")} · {reais(nfeMes.reduce((x, n) => x + n.valor, 0))}</dd></div>}
                {temNotas && <div><dt>NFS-e emitidas no mês</dt><dd>{plural(nfseMes("emitida").reduce((x, n) => x + n.notas, 0), "nota", "notas")} · {reais(nfseMes("emitida").reduce((x, n) => x + n.valor, 0))}</dd></div>}
              </dl>
              <div className="fx-acoes">
                <button className="botao-painel" disabled={rodando} onClick={() => pedir(e.raiz, "situacao_fiscal", {}, `Situação fiscal · ${e.apelido}`, "R$ 0,32")}>{rodando ? "Consultando…" : "Gerar situação fiscal de hoje"}</button>
                <button className="botao-painel" disabled={rodando} onClick={() => pedir(e.raiz, "caixa_postal", {}, `Caixa postal · ${e.apelido}`, "grátis se não houver nada novo; até R$ 1,44")}>Ver se há mensagem nova</button>
                {l.relatorio && <button className="botao-painel" onClick={() => abrirRelatorio(l.relatorio!.id)}>Abrir o PDF da Receita</button>}
              </div>
              <p className="muted small">A rotina já atualiza sozinha toda manhã: eventos e caixa postal todo dia, pagamentos quando mudam, situação fiscal toda semana.</p>
            </>
          ) : (
            <section className="fx-falta">
              <h3>Para ler a Receita desta empresa</h3>
              <p>Hoje o Brasico só tem o cadastro público. Para ver débitos, caixa postal, declarações e pagamentos é preciso:</p>
              <ol>
                <li>o certificado digital e-CNPJ A1 da empresa (Menu → Certificados digitais), e</li>
                <li>um contrato próprio do Integra Contador no SERPRO, assinado com esse certificado (as chaves vão para o cofre, como nas outras três).</li>
              </ol>
              <p className="muted small">Alternativa sem contrato novo: a empresa dá procuração eletrônica no e-CAC para uma das empresas com contrato (exige um ajuste no Brasico).</p>
            </section>
          )}
        </>
      )}

      {atual === "debitos" && l && (
        <>
          {!l.sit ? <p className="muted">Ainda não há relatório de situação fiscal lido para esta empresa. Gere um no Resumo.</p> : (
            <>
              <p className="muted small">Do relatório oficial da Receita de {l.sitEm ? dataHora(l.sitEm) : "—"}. “Suspenso” quer dizer em parcelamento ou discussão: não impede a certidão.</p>
              {(() => {
                // Pagamento que a Receita registrou depois do relatório: a baixa do débito leva até 2 dias
                const desde = l.sitEm ? diaSP(l.sitEm) : null;
                const depois = desde ? l.pagamentos.filter((p) => (p.data_arrecadacao ?? "") >= desde) : [];
                const ultimo = l.ultimoPagamento;
                return depois.length > 0
                  ? <p className="fx-nota">{plural(depois.length, "pagamento", "pagamentos")} ({reais(depois.reduce((s, p) => s + Number(p.valor_total ?? 0), 0))}) feito{depois.length > 1 ? "s" : ""} no dia deste relatório ou depois: a Receita leva até 2 dias para baixar o débito, e a situação fiscal é relida sozinha 2 dias depois de cada pagamento.</p>
                  : <p className="muted small">Último pagamento registrado pela Receita: {ultimo ? dia(ultimo) : "—"}. Pagamento feito depois disso aparece aqui em 1 a 2 dias úteis e entra nos débitos na releitura automática.</p>;
              })()}
              {l.sit.debitos.length > 0 && (
                <div className="tv-tabela-caixa">
                  <table className="tv-tabela">
                    <thead><tr><th>Tributo</th><th>Competência</th><th>Vencimento</th><th>Total hoje</th></tr></thead>
                    <tbody>
                      {l.sit.debitos.map((d, i) => (
                        <tr key={i}><td>{d.receita}</td><td>{d.periodo}</td><td>{dia(d.vencimento)}</td><td>{reais(d.total)}</td></tr>
                      ))}
                    </tbody>
                    <tfoot><tr><td colSpan={3}>Total em aberto</td><td>{reais(l.sit.totalDebitos)}</td></tr></tfoot>
                  </table>
                </div>
              )}
              {l.sit.secoes.filter((s) => !/Débito/i.test(s.titulo) || s.suspensa).map((s, i) => (
                <div key={i} className={s.suspensa ? "fx-secao suspensa" : "fx-secao"}>
                  <div className="fx-secao-topo"><strong>{s.titulo}</strong><span className={s.suspensa ? "fx-tag ok" : "fx-tag perigo"}>{s.orgao} · {s.suspensa ? "suspenso" : "pendente"}</span></div>
                  <p>{s.texto}</p>
                </div>
              ))}
              {l.sit.pgfnLimpo && <p className="es-tudo-certo">✓ Procuradoria (PGFN): nada inscrito em dívida ativa.</p>}
            </>
          )}
          {(l.atrasos.length > 0 || l.transacoesPendentes.length > 0) && (
            <>
              <h3 className="fx-h3">Parcelamentos em risco</h3>
              <ul className="fx-lista">
                {l.atrasos.map((p, i) => (
                  <li key={i}>
                    <span><strong>{p.sistema}{p.numero ? ` nº ${p.numero}` : ""}</strong> · {plural(p.parcelas, "parcela", "parcelas")} em atraso{p.valor ? ` · ${reais(p.valor)}` : ""}
                      <br /><span className="small muted">{p.parcelas >= 3 ? "Já pode ser rescindido: a lei rescinde com 3 parcelas em atraso, seguidas ou não." : `Com 3 em atraso é rescindido (faltam ${3 - p.parcelas}).`}</span></span>
                    <span className={p.parcelas >= 3 ? "fx-tag perigo" : "fx-tag alerta"}>{p.parcelas >= 3 ? "risco de rescisão" : "atenção"}</span>
                  </li>
                ))}
                {l.transacoesPendentes.length > 0 && (
                  <li><span><strong>Transação na PGFN</strong> · conta {l.transacoesPendentes.join(", ")}<br /><span className="small muted">O relatório marca pendência: conferir as parcelas no Regularize.</span></span><span className="fx-tag alerta">PGFN</span></li>
                )}
              </ul>
            </>
          )}
          {l.parcelamentos.length > 0 && (
            <>
              <h3 className="fx-h3">Parcelamentos do Simples (PARCSN, Relp, Pert)</h3>
              <ul className="fx-lista">
                {l.parcelamentos.map((p, i) => (
                  <li key={i}><span><strong>{p.sistema} nº {p.numero}</strong> · {p.situacao}{p.detalhe ? ` · ${p.detalhe}` : ""}</span><span className="muted">{p.desde ? `desde ${dia(p.desde)}` : ""}</span></li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {atual === "mensagens" && l && (
        <ul className="fx-msgs">
          {l.naoLidas.length + l.importantes.length === 0 && <p className="muted">Nada sem ler nem importante na caixa postal.</p>}
          {[...new Map([...l.naoLidas, ...l.importantes].map((m) => [m.isn, m])).values()]
            .sort((a, b) => (b.enviada_em ?? "").localeCompare(a.enviada_em ?? "")).slice(0, 40).map((m) => (
            <li key={m.isn} className={m.lida_na_receita ? "" : "nova"}>
              <button onClick={() => setAberta(aberta === m.isn ? null : m.isn)}>
                <span className="fx-msg-topo">
                  {temas(m.assunto).map((t) => <span key={t.rotulo} className={`fx-tag ${t.nivel === "erro" ? "perigo" : "alerta"}`}>{t.rotulo}</span>)}
                  <strong>{m.assunto}</strong>
                </span>
                <span className="muted small">{dia(m.enviada_em)} · {m.lida_na_receita ? `lida (${diaCurto(m.ciencia_em)})` : m.ciencia_em ? `sem ler · ciência automática ${diasEntre(hojeSP(), m.ciencia_em) < 0 ? "já correu" : `em ${diaCurto(m.ciencia_em)}`}` : "sem ler"}</span>
              </button>
              {aberta === m.isn && <div className="rf-texto">{m.corpo ? textoDe(m.corpo) : "Texto ainda não baixado (cada texto custa R$ 0,24)."}</div>}
            </li>
          ))}
        </ul>
      )}

      {atual === "declaracoes" && l && (
        <>
          <h3 className="fx-h3">DCTFWeb (INSS da folha e retenções)</h3>
          {l.dctf.length === 0 ? <p className="muted">Ainda não lida.</p> : (
            <div className="fx-meses">
              {l.dctf.map((d) => (
                <button key={d.mes} className={d.entregue ? "ok" : "falta"} onClick={() => d.entregue && abrirRecibo(d.resposta)} title={d.entregue ? "Abrir o recibo" : "Sem recibo"}>
                  <b>{d.mes.slice(5, 7)}/{d.mes.slice(2, 4)}</b><span>{d.entregue ? "entregue" : "sem recibo"}</span>
                </button>
              ))}
            </div>
          )}
          {l.mit.length > 0 && (
            <>
              <h3 className="fx-h3">MIT · IRPJ, CSLL, PIS e COFINS apurados</h3>
              <div className="tv-tabela-caixa"><table className="tv-tabela">
                <thead><tr><th>Competência</th><th>Situação</th><th>Valor apurado</th></tr></thead>
                <tbody>{l.mit.map((m) => <tr key={m.periodo}><td>{competencia(m.periodo)}</td><td>{m.encerrada ? "encerrada" : "em andamento"}</td><td>{reais(m.valor)}</td></tr>)}</tbody>
              </table></div>
            </>
          )}
          {l.simples.length > 0 && (
            <>
              <h3 className="fx-h3">Simples Nacional · declarações mensais (PGDAS-D)</h3>
              <div className="tv-tabela-caixa"><table className="tv-tabela">
                <thead><tr><th>Competência</th><th>Declarações</th><th>DAS sem pagamento</th></tr></thead>
                <tbody>{l.simples.map((s) => <tr key={s.periodo}><td>{competencia(s.periodo)}</td><td>{s.declaracoes}</td><td className={s.dasEmAberto ? "fx-perigo" : ""}>{s.dasEmAberto ? s.dasEmAberto : "pago"}</td></tr>)}</tbody>
              </table></div>
            </>
          )}
        </>
      )}

      {atual === "pagamentos" && l && (
        l.pagamentos.length === 0 ? <p className="muted">Nenhum pagamento lido.</p> : (
          <div className="tv-tabela-caixa"><table className="tv-tabela">
            <thead><tr><th>Imposto</th><th>Competência</th><th>Pago em</th><th>Valor</th></tr></thead>
            <tbody>{l.pagamentos.slice(0, 200).map((p) => (
              <tr key={p.numero_documento}><td>{p.codigo_receita} · {p.descricao_receita}<div className="muted small">{p.tipo_documento}</div></td><td>{p.periodo_apuracao ? `${p.periodo_apuracao.slice(5, 7)}/${p.periodo_apuracao.slice(0, 4)}` : ""}</td><td>{dia(p.data_arrecadacao)}</td><td>{reais(p.valor_total)}</td></tr>
            ))}</tbody>
          </table></div>
        )
      )}

      {atual === "notas" && <NotasFiscais e={e} notas={notas} />}

      {atual === "cadastro" && (
        <dl className="fx-kv">
          <div><dt>Razão social</dt><dd>{e.razao ?? "—"}</dd></div>
          {e.fantasia && <div><dt>Nome fantasia</dt><dd>{e.fantasia}</dd></div>}
          <div><dt>Situação</dt><dd>{e.situacao ?? "—"}{e.desligada_em ? ` na Receita · desligada do grupo em ${dia(e.desligada_em)}, sem vínculo` : ""}</dd></div>
          <div><dt>Papel no grupo</dt><dd>{e.papel}{e.unidades ? ` · ${e.unidades}` : ""}</dd></div>
          <div><dt>Município</dt><dd>{e.municipio ?? "—"}/{e.uf ?? ""}</dd></div>
          <div><dt>Atividade</dt><dd>{e.cnae ?? "—"}</dd></div>
          <div><dt>Natureza</dt><dd>{e.natureza ?? "—"}</dd></div>
          <div><dt>Porte</dt><dd>{e.porte ?? "—"}</dd></div>
          <div><dt>Capital social</dt><dd>{reais(e.capital)}</dd></div>
          <div><dt>Abertura</dt><dd>{dia(e.abertura)}</dd></div>
          <div><dt>Regime</dt><dd>{e.simples ? `Simples Nacional desde ${dia(e.simples_desde)}` : e.regime ? `${e.regime.toLowerCase()} (ECF ${e.regime_ano})` : "não informado"}{e.simples_exclusao && !e.simples ? ` · saiu do Simples em ${dia(e.simples_exclusao)}` : ""}</dd></div>
          <div><dt>Quadro societário</dt><dd>{e.socios ?? "—"} pessoas{e.socios_exterior ? ` (${e.socios_exterior} no exterior)` : ""}</dd></div>
          <div><dt>Atualizado</dt><dd>{e.atualizado_em ? `${dataHora(e.atualizado_em)} · cadastro público da Receita` : "—"}</dd></div>
        </dl>
      )}
    </Gaveta>
  );
}

// ---------------------------------------------------------------------
// Notas fiscais da empresa (raiz): NF-e recebidas (SEFAZ) e NFS-e emitidas e tomadas (Portal Nacional)
// ---------------------------------------------------------------------
function NotasFiscais({ e, notas }: { e: FiscalEmpresa; notas: NotasDaRaiz }) {
  const meses = [...new Set([...notas.nfe.map((n) => n.mes), ...notas.nfse.map((n) => n.mes)])].sort().reverse().slice(0, 6);
  const nfe = (mes: string) => notas.nfe.filter((n) => n.mes === mes);
  const nfse = (mes: string, papel: NfseMes["papel"]) => notas.nfse.filter((n) => n.mes === mes && n.papel === papel);
  const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((x, n) => x + f(n), 0);
  const cnpjs = [...new Set([...notas.leiturasNfe.map((x) => x.cnpj), ...notas.leiturasNfse.map((x) => x.cnpj)])].sort();
  const leitura = (x: LeituraNotas | undefined) => !x ? "não lida" : !x.ativa ? "leitura desligada" : x.ultima_consulta ? `lida ${dataHora(x.ultima_consulta)}` : "ainda não lida";
  const nomeCnpj = (c: string) => `${cnpjFmt(c)} · ${c.slice(8, 12) === "0001" ? "matriz" : `filial ${c.slice(8, 12)}`}`;
  const resumo = notas.nfe.reduce((x, n) => x + n.so_resumo, 0);
  return (
    <>
      <p className="muted small">
        Notas de todos os CNPJs de {e.apelido} (matriz e filiais), lidas direto do governo com o certificado: NF-e na SEFAZ (Ambiente Nacional)
        e NFS-e no Portal Nacional. Cada CNPJ é lido em separado. O detalhe de cada nota, com o PDF, fica na página Notas.
      </p>
      {meses.length === 0 ? <p className="muted">Nenhuma nota nos últimos 6 meses.</p> : (
        <div className="tv-tabela-caixa"><table className="tv-tabela">
          <thead><tr><th>Mês</th><th>NF-e recebidas (compras)</th><th>NFS-e emitidas (serviços prestados)</th><th>NFS-e tomadas (serviços contratados)</th></tr></thead>
          <tbody>{meses.map((m) => {
            const a = nfe(m), em = nfse(m, "emitida"), to = nfse(m, "tomada");
            return (
              <tr key={m}>
                <td>{m.slice(5, 7)}/{m.slice(0, 4)}</td>
                <td>{a.length ? <>{plural(soma(a, (n) => n.notas), "nota", "notas")} · {reais(soma(a, (n) => n.valor))}{soma(a, (n) => n.canceladas) ? <div className="muted small">{soma(a, (n) => n.canceladas)} cancelada(s)</div> : null}</> : <span className="muted">—</span>}</td>
                <td>{em.length ? <>{plural(soma(em, (n) => n.notas), "nota", "notas")} · {reais(soma(em, (n) => n.valor))}<div className="muted small">ISS {reais(soma(em, (n) => n.iss))}</div></> : <span className="muted">—</span>}</td>
                <td>{to.length ? <>{plural(soma(to, (n) => n.notas), "nota", "notas")} · {reais(soma(to, (n) => n.valor))}{soma(to, (n) => n.iss_retido) ? <div className="muted small">ISS retido {reais(soma(to, (n) => n.iss_retido))}</div> : null}</> : <span className="muted">—</span>}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
      {resumo > 0 && <p className="fx-nota">{plural(resumo, "NF-e ainda está", "NF-e ainda estão")} só em resumo (sem itens): a ciência da operação é pedida sozinha e a nota completa chega em seguida.</p>}
      {cnpjs.length > 0 && (
        <>
          <h3 className="fx-h3">Leitura de cada CNPJ</h3>
          <ul className="fx-lista">
            {cnpjs.map((c) => (
              <li key={c}>
                <span><strong>{nomeCnpj(c)}</strong><br /><span className="small muted">NF-e (SEFAZ): {leitura(notas.leiturasNfe.find((x) => x.cnpj === c))} · NFS-e (Portal Nacional): {leitura(notas.leiturasNfse.find((x) => x.cnpj === c))}</span></span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="fx-acoes"><a className="botao-painel" href="/notas">Abrir a página Notas</a></div>
    </>
  );
}

// ---------------------------------------------------------------------
// Gastos e rotina
// ---------------------------------------------------------------------
function Custos({ empresas, configs, gasto, ciclo, chamadas, rotinas, alternar }: {
  empresas: FiscalEmpresa[]; configs: Config[]; gasto: (raiz: string | null, de: string, ate?: string) => number; ciclo: { inicio: string; fim: string };
  chamadas: Chamada[]; rotinas: Rotina[]; alternar: (id: string, ligada: boolean) => void;
}) {
  const hoje = hojeSP();
  return (
    <>
      <p className="muted small">Cada consulta paga é cobrada na conta do SERPRO da própria empresa, num ciclo do dia 21 ao dia 20. Toda consulta pelo site pede confirmação com o custo antes.</p>
      <div className="tv-tabela-caixa"><table className="tv-tabela">
        <thead><tr><th>Empresa</th><th>Hoje</th><th>Ciclo {diaCurto(ciclo.inicio)}–{diaCurto(ciclo.fim)}</th><th>Teto do ciclo</th></tr></thead>
        <tbody>{empresas.map((e) => {
          const c = configs.find((x) => x.id === e.raiz);
          return <tr key={e.cnpj}><td>{e.apelido}</td><td>{reais(gasto(e.raiz, hoje, hoje))}</td><td>{reais(gasto(e.raiz, ciclo.inicio))}</td><td>{reais(c?.orcamento_ciclo)}</td></tr>;
        })}</tbody>
        <tfoot><tr><td>Total</td><td>{reais(gasto(null, hoje, hoje))}</td><td>{reais(gasto(null, ciclo.inicio))}</td><td></td></tr></tfoot>
      </table></div>
      <h3 className="fx-h3">Rotina automática (toda manhã, só gasta quando há novidade)</h3>
      <ul className="fx-lista">
        {rotinas.map((r) => (
          <li key={r.id}>
            <span><strong>{r.nome}</strong> · {r.quando}<span className="muted small">{r.ultima_vez ? ` · última ${dataHora(r.ultima_vez)}` : ""}</span></span>
            <label className="rf-chave"><input type="checkbox" checked={r.ligada} onChange={(ev) => alternar(r.id, ev.target.checked)} /><span>{r.ligada ? "ligada" : "desligada"}</span></label>
          </li>
        ))}
      </ul>
      <h3 className="fx-h3">Últimas chamadas</h3>
      <ul className="fx-lista">
        {chamadas.slice(0, 15).map((k) => (
          <li key={k.id}><span>{k.id_servico}<span className="muted small"> · {dataHora(k.created_at)}</span></span><span>{k.cobrada ? reais(k.custo) : <span className="muted">grátis</span>}</span></li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------------
// O que temos e o que falta (mapa de acessos)
// ---------------------------------------------------------------------
function Acessos({ fontes }: { fontes: Fonte[] }) {
  const ordem = ["temos", "pronto", "falta", "manual", "futuro"];
  return (
    <>
      {ordem.map((s) => {
        const lista = fontes.filter((f) => f.situacao === s);
        if (!lista.length) return null;
        return (
          <section key={s} className="fx-acesso-grupo">
            <h3 className="fx-h3"><span className={SITUACAO_FONTE[s].classe}>{SITUACAO_FONTE[s].rotulo}</span> <span className="muted">{lista.length}</span></h3>
            <ul className="fx-lista larga">
              {lista.map((f) => (
                <li key={f.id}>
                  <span><strong>{f.nome}</strong> <span className="muted small">· {f.area}</span><br /><span className="small">{f.o_que_da}</span>{f.falta && f.falta !== "—" && <><br /><span className="small muted">→ {f.falta}</span></>}</span>
                  <span className="muted small fx-custo">{f.custo}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------------
// Relatório de situação fiscal de hoje → lançamentos do painel de dívidas
// ---------------------------------------------------------------------
const numero = (s: string) => Number(s.replace(/\./g, "").replace(",", "."));
function categoriaDe(receita: string): { categoria: string; sensivel: boolean } {
  const r = receita.toUpperCase();
  if (/IRRF/.test(r)) return { categoria: "IRRF retido", sensivel: true };
  if (/CP.?SEGUR|SEGURADO/.test(r)) return { categoria: "INSS descontado dos funcionários", sensivel: true };
  if (/CSRF|PIS.COFINS.CSLL/.test(r)) return { categoria: "CSRF retida", sensivel: true };
  if (/TERCEIROS|OUTRAS ENT/.test(r)) return { categoria: "INSS de terceiros", sensivel: false };
  if (/CP.?PATRONAL|PATRONAL|CP-EMPRESA/.test(r)) return { categoria: "INSS patronal", sensivel: false };
  if (/SIMPLES/.test(r)) return { categoria: "Simples Nacional", sensivel: false };
  if (/IRPJ/.test(r)) return { categoria: "IRPJ", sensivel: false };
  if (/CSLL/.test(r)) return { categoria: "CSLL", sensivel: false };
  if (/COFINS/.test(r)) return { categoria: "COFINS", sensivel: false };
  if (/PIS/.test(r)) return { categoria: "PIS", sensivel: false };
  return { categoria: receita.replace(/^\d{4}-\d{2}\s*-\s*/, "") || "Outros", sensivel: false };
}
function sitfisParaDividas(cnpj: string, sit: Sitfis, em: string): Divida[] {
  const fonte = `Situação fiscal da Receita · ${dataHora(em)}`;
  const base = { cnpj, fonte, dataBase: em.slice(0, 10), aoVivo: true };
  const hoje = hojeSP();
  const out: Divida[] = sit.debitos.map((d, i) => {
    const c = categoriaDe(d.receita);
    const tri = d.periodo.match(/^(\d)º TRIM\/(\d{4})$/i);
    const compet = /^\d{2}\/\d{4}$/.test(d.periodo) ? `${d.periodo.slice(3)}-${d.periodo.slice(0, 2)}` : tri ? `${tri[2]}-T${tri[1]}` : d.periodo;
    return {
      ...base, id: `v${cnpj}d${i}`, orgao: "Receita Federal", categoria: c.categoria, sensivel: c.sensivel,
      // "A ANALISAR · a vencer": a Receita ainda está processando a guia do período (não conta como atraso)
      detalhe: /ANALISAR/i.test(d.situacao) ? `${d.receita} · em análise na Receita` : d.receita,
      competencia: compet, vencimento: d.vencimento, principal: d.saldo, multa: d.multa, juros: d.juros, total: d.total,
      situacao: /VENCER/i.test(d.situacao) || d.vencimento >= hoje ? "a_vencer" : "vencido",
    };
  });
  sit.secoes.forEach((s, k) => {
    if (/Débito|Processo/i.test(s.titulo) && !s.suspensa) return;
    const orgao = s.orgao === "PGFN" ? "PGFN" : "Receita Federal";
    // Débito suspenso: "a analisar / a vencer" (guia do mês ainda em processamento) ou em discussão
    if (s.suspensa && s.debitos.length) {
      s.debitos.forEach((d, i) => {
        const c = categoriaDe(d.receita);
        const tri = d.periodo.match(/^(\d)º TRIM\/(\d{4})$/i);
        out.push({
          ...base, id: `v${cnpj}x${k}${i}`, orgao, categoria: c.categoria, sensivel: c.sensivel,
          detalhe: `${d.receita} · ${d.situacao.toLowerCase()} (suspenso no relatório)`,
          competencia: tri ? `${tri[2]}-T${tri[1]}` : /^\d{2}\/\d{4}$/.test(d.periodo) ? `${d.periodo.slice(3)}-${d.periodo.slice(0, 2)}` : d.periodo,
          vencimento: d.vencimento, principal: d.saldo, multa: null, juros: null, total: d.total,
          situacao: /VENCER/i.test(d.situacao) ? "a_vencer" : "parcelado",
        });
      });
      return;
    }
    // Divergência GFIP × GPS: declarado e não recolhido
    if (/Divergência/i.test(s.titulo)) {
      const v = [...s.texto.matchAll(/(\d{1,3}(?:\.\d{3})*,\d{2})/g)].reduce((x, m) => x + numero(m[1]), 0);
      if (v) out.push({ ...base, id: `v${cnpj}g${k}`, orgao, categoria: "INSS patronal", sensivel: false, detalhe: `Divergência GFIP × GPS · ${s.texto.slice(0, 120)}`,
        competencia: s.texto.match(/(\d{2})\/(\d{4})/) ? `${s.texto.match(/(\d{2})\/(\d{4})/)![2]}-${s.texto.match(/(\d{2})\/(\d{4})/)![1]}` : null,
        vencimento: null, principal: v, multa: null, juros: null, total: v, situacao: "vencido" });
      return;
    }
    const numeros = [...s.texto.matchAll(/(?:Parcelamento:|Conta|Inscrição)\s*([\d.-]+)/g)];
    const vazio = { competencia: null, vencimento: null, principal: null, multa: null, juros: null };
    if (s.suspensa) {
      // Em parcelamento ou negociado, sem atraso: entra como "parcelado em dia"
      const categoria = orgao === "PGFN" ? "Dívida ativa negociada" : "Parcelamento (em dia)";
      const valores = [...s.texto.matchAll(/Valor Suspenso:\s*([\d.]+,\d{2})/gi)];
      if (valores.length) valores.forEach((v, i) => out.push({ ...base, ...vazio, id: `v${cnpj}s${k}${i}`, orgao, categoria, sensivel: false,
        detalhe: `${s.titulo} · ${numeros[i]?.[1] ?? ""}`, total: numero(v[1]), situacao: "parcelado" }));
      else out.push({ ...base, ...vazio, id: `v${cnpj}s${k}`, orgao, categoria, sensivel: false,
        detalhe: `${s.titulo} · ${s.texto.slice(0, 160)}`, total: null, situacao: "parcelado" });
      return;
    }
    if (/Parcelamento/i.test(s.titulo)) {
      const valores = [...s.texto.matchAll(/Valor em Atraso:\s*([\d.]+,\d{2})/gi)];
      const parcelas = [...s.texto.matchAll(/Parcelas em atraso:?\s*(\d+)/gi)];
      parcelas.forEach((p, i) => out.push({ ...base, ...vazio, id: `v${cnpj}p${k}${i}`, orgao, sensivel: false,
        categoria: /PARCSN|SIMPLES/i.test(s.titulo + s.texto) && !valores[i] ? "Parcelamento do Simples" : "Parcelamento simplificado",
        detalhe: `${numeros[i]?.[1] ?? s.texto.slice(0, 60)} · ${p[1]} parcelas em atraso${valores[i] ? "" : " (valor não informado no relatório)"}`,
        total: valores[i] ? numero(valores[i][1]) : null, situacao: "parcela_atraso" }));
    }
  });
  return out;
}
