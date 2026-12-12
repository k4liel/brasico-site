"use client";

// FGTS do RH (aba Folha e salários): o que veio do FGTS Digital (supabase/fgts.sql, visões fgts_*_v).
// Por empresa: quanto está em aberto, os meses (regular, em aberto, em branco) e quem está com o FGTS atrasado.
// Os valores seguem a Privacidade do topo do RH (ver).
import { useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Comp = {
  empregador: string; competencia: string; situacao: string; trabalhadores: number | null;
  devido: number | null; arrecadado: number | null; debitos: number | null; lido_em: string;
};
type PessoaF = {
  empregador: string; cpf: string; nome: string; vinculo_situacao: string; admissao: string | null;
  meses_em_aberto: number; em_aberto: number; depositado: number;
  primeiro_em_aberto: string | null; ultimo_em_aberto: string | null; ultimo_deposito: string | null;
};
type Mes = { c: string; s: string; rem: number | null; dev: number | null; arr: number | null; deb: number | null };

const ESCONDIDO = "R$ •••••";
const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const comp = (c: string | null) => {
  if (!c) return "—";
  const m = c.slice(4, 6);
  return m === "13" ? `13º/${c.slice(0, 4)}` : `${MESES[Number(m) - 1]}/${c.slice(2, 4)}`;
};
const SIT: Record<string, string> = { REGULAR: "pago", IRREGULAR: "em aberto", EM_BRANCO: "sem valor" };
const VINC: Record<string, string> = { ATIVO: "Na equipe", AFASTADO: "Afastado", DESLIGADO: "Saiu", EXCLUIDO: "Excluído" };
const MIN = ["de", "da", "do", "das", "dos", "e"];
const nomeProprio = (n: string) => n.toLowerCase().split(" ").map((p, i) => (i && MIN.includes(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");

export default function RhFgts({ supabase, ver, nomeEmpresa, onAbrirPessoa, chaves }: {
  supabase: SupabaseClient; ver: boolean; nomeEmpresa: (id: string) => string;
  onAbrirPessoa: (chave: string) => void; chaves: Set<string>;
}) {
  const [comps, setComps] = useState<Comp[]>([]);
  const [pessoas, setPessoas] = useState<PessoaF[]>([]);
  const [lido, setLido] = useState<string | null>(null);
  const [carregado, setCarregado] = useState(false);
  const [erro, setErro] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [quem, setQuem] = useState<"equipe" | "todos">("equipe");
  const [aberta, setAberta] = useState<string | null>(null);
  const [meses, setMeses] = useState<Record<string, Mes[]>>({});
  const v = (n: number | null | undefined) => (n == null ? "—" : ver ? reais(Number(n)) : ESCONDIDO);

  useEffect(() => {
    (async () => {
      const [c, p, e] = await Promise.all([
        supabase.from("fgts_competencias_v").select("empregador,competencia,situacao,trabalhadores,devido,arrecadado,debitos,lido_em").order("competencia"),
        supabase.from("fgts_pessoas_v").select("empregador,cpf,nome,vinculo_situacao,admissao,meses_em_aberto,em_aberto,depositado,primeiro_em_aberto,ultimo_em_aberto,ultimo_deposito")
          .gt("meses_em_aberto", 0).order("em_aberto", { ascending: false }),
        supabase.from("fgts_empresas_v").select("lido_em").order("lido_em", { ascending: false }).limit(1),
      ]);
      if (c.error || p.error) setErro(c.error?.message ?? p.error?.message ?? "");
      setComps((c.data ?? []) as Comp[]);
      setPessoas(((p.data ?? []) as PessoaF[]).map((x) => ({ ...x, em_aberto: Number(x.em_aberto), depositado: Number(x.depositado) })));
      setLido((e.data?.[0] as { lido_em: string } | undefined)?.lido_em ?? null);
      setCarregado(true);
    })();
  }, [supabase]);

  // Um cartão por empresa: o que está em aberto (os meses com débito), as pessoas e os últimos 13 meses
  const empresas = useMemo(() => {
    const m = new Map<string, Comp[]>();
    for (const c of comps) m.set(c.empregador, [...(m.get(c.empregador) ?? []), c]);
    return [...m.entries()].map(([id, l]) => {
      const abertos = l.filter((c) => c.situacao === "IRREGULAR");
      const doze = l.filter((c) => !c.competencia.endsWith("13")).slice(-12);
      return {
        id, nome: nomeEmpresa(id), comps: l, abertos,
        emAberto: abertos.reduce((t, c) => t + Number(c.debitos ?? 0), 0),
        pago12: doze.reduce((t, c) => t + Number(c.arrecadado ?? 0), 0),
        pessoas: pessoas.filter((p) => p.empregador === id && (p.vinculo_situacao === "ATIVO" || p.vinculo_situacao === "AFASTADO")).length,
      };
    }).sort((a, b) => b.emAberto - a.emAberto);
  }, [comps, pessoas, nomeEmpresa]);
  const total = empresas.reduce((t, e) => t + e.emAberto, 0);

  const lista = pessoas.filter((p) => (!empresa || p.empregador === empresa)
    && (quem === "todos" || p.vinculo_situacao === "ATIVO" || p.vinculo_situacao === "AFASTADO"));

  async function abrir(p: PessoaF) {
    const k = `${p.empregador}:${p.cpf}`;
    setAberta((a) => (a === k ? null : k));
    if (meses[k]) return;
    const { data } = await supabase.from("fgts_pessoas_v").select("meses").eq("empregador", p.empregador).eq("cpf", p.cpf).limit(1);
    setMeses((m) => ({ ...m, [k]: ((data?.[0] as { meses: Mes[] | null } | undefined)?.meses ?? []) }));
  }

  if (!carregado) return <section className="fs-card fg"><span className="fs-eyebrow">FGTS</span><p className="muted">Lendo o FGTS Digital…</p></section>;
  if (!comps.length) return (
    <section className="fs-card fg"><span className="fs-eyebrow">FGTS</span>
      <p className="muted">{erro || "Ainda não há leitura do FGTS Digital."}</p></section>
  );

  return (
    <section className="fs-card fg">
      <div className="fs-sec-cab">
        <h3>FGTS</h3>
        <small className="muted">Do FGTS Digital, lido em {lido ? new Date(lido).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—"}.
          Em aberto = depósito que a empresa ainda não fez (sem multa e juros). Cada quadradinho é um mês: verde pago, vermelho em aberto.</small>
      </div>

      <div className="fg-topo">
        <div><span className="fs-eyebrow">Em aberto no grupo</span><strong className="fg-grande">{v(total)}</strong></div>
        <div className="fg-emps">
          {empresas.map((e) => (
            <button key={e.id} type="button" className={`fg-emp${empresa === e.id ? " on" : ""}`} onClick={() => setEmpresa((a) => (a === e.id ? "" : e.id))}>
              <span className="fg-emp-cab"><b>{e.nome}</b><span className={e.emAberto > 0 ? "fg-mal" : "fg-bem"}>{e.emAberto > 0 ? v(e.emAberto) : "em dia"}</span></span>
              <span className="muted">{e.abertos.length ? `${e.abertos.length} mês(es) em aberto · ${e.pessoas} na equipe com atraso` : "nenhum mês em aberto"} · pago em 12 meses {v(e.pago12)}</span>
              <span className="fg-meses" aria-hidden="true">
                {e.comps.slice(-14).map((c) => (
                  <i key={c.competencia} className={`fg-m ${c.situacao.toLowerCase()}`}
                    title={`${comp(c.competencia)} · ${SIT[c.situacao] ?? c.situacao}${ver ? ` · devido ${reais(Number(c.devido ?? 0))} · pago ${reais(Number(c.arrecadado ?? 0))}` : ""}`} />
                ))}
              </span>
              <span className="fg-meses-rot muted"><span>{comp(e.comps.slice(-14)[0]?.competencia ?? null)}</span><span>{comp(e.comps.at(-1)?.competencia ?? null)}</span></span>
            </button>
          ))}
        </div>
      </div>

      <div className="fs-lista-cab fg-lista-cab">
        <h3>Quem está com FGTS em aberto · {lista.length}</h3>
        <div className="fs-chips" role="group" aria-label="Quem">
          <button type="button" className={quem === "equipe" ? "on" : ""} onClick={() => setQuem("equipe")}>Na equipe</button>
          <button type="button" className={quem === "todos" ? "on" : ""} onClick={() => setQuem("todos")}>Com quem saiu</button>
        </div>
      </div>
      {!lista.length ? <p className="muted fg-vazio">Ninguém com FGTS em aberto aqui.</p> : (
        <ul className="fg-lista">
          {lista.map((p) => {
            const k = `${p.empregador}:${p.cpf}`;
            return (
              <li key={k} className={aberta === k ? "aberta" : ""}>
                <button type="button" className="fg-row" onClick={() => abrir(p)}>
                  <span className="fg-nome"><b>{nomeProprio(p.nome)}</b><span className="muted">{nomeEmpresa(p.empregador)} · {VINC[p.vinculo_situacao] ?? p.vinculo_situacao}</span></span>
                  <span className="fg-qt">{p.meses_em_aberto} mês{p.meses_em_aberto === 1 ? "" : "es"}<small className="muted">{comp(p.primeiro_em_aberto)}{p.ultimo_em_aberto !== p.primeiro_em_aberto ? ` a ${comp(p.ultimo_em_aberto)}` : ""}</small></span>
                  <span className="fg-valor">{v(p.em_aberto)}</span>
                  <span className="muted fg-ult">último depósito {comp(p.ultimo_deposito)}</span>
                </button>
                {aberta === k && (
                  <div className="fg-detalhe">
                    {!meses[k] ? <span className="muted">Lendo…</span> : (
                      <div className="fg-grade">
                        {meses[k].map((m) => (
                          <span key={m.c} className={`fg-cel ${m.s.toLowerCase()}`} title={`${comp(m.c)} · ${SIT[m.s] ?? m.s}`}>
                            <b>{comp(m.c)}</b><small>{m.s === "IRREGULAR" ? v(m.deb) : m.s === "REGULAR" ? v(m.arr) : "—"}</small>
                          </span>
                        ))}
                      </div>
                    )}
                    {chaves.has(k) && <button type="button" className="fg-ficha" onClick={() => onAbrirPessoa(k)}>Abrir a ficha no RH →</button>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
