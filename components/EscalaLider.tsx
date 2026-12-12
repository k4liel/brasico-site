"use client";

// Página Escala (/escala), escala única (09/11/2026, pedido do dono): uma grade só, organizada como o Ponto
// (casas, setores, ordem, Afastados, "fora do ponto", grupos criados à mão). Nas células, a escala montada; dia sem
// escala fica vazio. Para editar: clicar no bloquinho (ou arrastar sobre vários) e escolher na janelinha.
// "Ver o ponto (RHiD)" mostra, nas mesmas linhas, o horário do relógio e o que foi batido — só quando ligado.
// Sócios: "Organizar linhas" (arrastar as linhas, a grade do Ponto), "Sem ponto" (contratados sem relógio) e os
// líderes de cada casa e setor direto no cabeçalho da grade (EscalaLideres.tsx). Líderes (login de colaborador): só o que lideram, sem Organizar nem os quadros.
// A organização do Ponto vira os grupos da escala sozinha (escala_membros_sincronizar) sempre que um sócio abre a página
// ou organiza.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import Topo from "./Topo";
import { TopoSimples } from "./Compras";
import EscalaPlanejada from "./EscalaPlanejada";
import EscalaEvento from "./EscalaEvento";
import { EscalaSecao } from "./Ponto";
import { usePonto } from "./PontoDados";
import EscalaContratados, { type Contratado } from "./EscalaContratados";
import type { ExtraEscala, ItemExtra } from "./Ponto";

function useVerPonto() {
  const [ver, setVer] = useState(false);
  useEffect(() => {
    try { setVer(localStorage.getItem("brasico-escala-ver-ponto") === "1"); } catch {}
  }, []);
  function mudar(v: boolean) {
    setVer(v);
    try { localStorage.setItem("brasico-escala-ver-ponto", v ? "1" : "0"); } catch {}
  }
  return [ver, mudar] as const;
}

// Seletor do modo (09/12/2026: segmentado, no lugar do interruptor): de um lado a escala editável (o normal), do
// outro o ponto oficial do RHiD, atualizado a cada minuto. As abas das casas são as mesmas nos dois (EscalaCasas.tsx).
// Sócios têm uma terceira opção: a escala de evento (12/12/2026, Let's Pipa; components/EscalaEvento.tsx).
function ChaveVerPonto({ ver, onMudar, soVer = false, evento }: { ver: boolean; onMudar: (v: boolean) => void; soVer?: boolean;
  evento?: { on: boolean; mudar: (v: boolean) => void } }) {
  const ev = evento?.on ?? false;
  return (
    <div className={`ep-modos${evento ? " tres" : ""}`} role="tablist" aria-label="O que ver">
      <button role="tab" aria-selected={!ver && !ev} className={!ver && !ev ? "on" : ""} onClick={() => { evento?.mudar(false); onMudar(false); }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="2.5" /><path d="M3 9.5h18M8 2.5v4M16 2.5v4" /></svg>
        {soVer ? "Escala" : "Escala editável"}
      </button>
      <button role="tab" aria-selected={ver && !ev} className={ver && !ev ? "on" : ""} onClick={() => { evento?.mudar(false); onMudar(true); }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        Ponto oficial <small>RHiD</small><i className="ep-modos-vivo" aria-label="ao vivo" />
      </button>
      {evento && (
        <button role="tab" aria-selected={ev} className={ev ? "on" : ""} onClick={() => evento.mudar(true)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12h4l2-6 4 12 2-6h6" /></svg>
          Evento <small>Let's Pipa</small>
        </button>
      )}
    </div>
  );
}

export default function EscalaLider({ userEmail }: { userEmail: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [eu, setEu] = useState<{ papel: string | null; nome: string; lider: boolean; soVer: boolean } | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data }, { data: soVer }] = await Promise.all([supabase.rpc("operacao_eu"), supabase.rpc("escala_so_ver_eu")]);
      const x = (data ?? {}) as { papel: string | null; lider?: boolean; pessoa: { nome: string } | null };
      setEu({ papel: x.papel ?? null, nome: x.pessoa?.nome ?? "", lider: !!x.lider || !!soVer, soVer: !!soVer });
    })();
  }, [supabase]);

  const socio = eu?.papel === "socio";
  const outra = eu?.papel === "solicitante" || eu?.papel === "compras" ? { href: "/compras", nome: "Compras" }
    : eu?.papel === "estoque" ? { href: "/estoque", nome: "Câmara fria" } : undefined;

  return (
    <div className="pagina">
      {!eu ? null : socio ? <Topo email={userEmail} ativo="escala" />
        : <TopoSimples email={userEmail} nome={eu.nome} area="Escala" outra={outra} />}
      <main className="miolo es es-sistema es-largo">
        <div className="es-topo">
          <div>
            <span className="es-sobre">{socio ? "Recursos humanos" : "Escala da equipe"}</span>
            <h1>Escala</h1>
            <p className="muted">Quem trabalha em cada dia, por casa e setor.{eu?.soVer ? " Seu acesso é só para consultar." : " Clique num dia para definir a escala."}</p>
          </div>
        </div>
        {!eu ? <div className="es-esqueleto" aria-hidden="true"><i /><i /><i /></div>
          : socio ? <EscalaSocio supabase={supabase} />
          : !eu.lider ? <section className="es-bloco"><p className="muted">Você ainda não monta a escala de nenhuma casa. Peça a um dos sócios.</p></section>
          : <EscalaDoLider supabase={supabase} soVer={eu.soVer} />}
      </main>
    </div>
  );
}

function EscalaSocio({ supabase }: { supabase: SupabaseClient }) {
  const ponto = usePonto(supabase, "todas");
  const [verPonto, setVerPonto] = useVerPonto();
  const [evento, setEvento] = useState(false);
  useEffect(() => { try { setEvento(localStorage.getItem("brasico-escala-evento") === "1"); } catch {} }, []);
  const mudarEvento = (v: boolean) => { setEvento(v); try { localStorage.setItem("brasico-escala-evento", v ? "1" : "0"); } catch {} };
  const [organizando, setOrganizando] = useState(false);
  const [recarga, setRecarga] = useState(0);

  // A organização do Ponto (local, setor e ordem de cada pessoa) vira os grupos da escala: ao abrir e a cada mudança
  const chaveOrg = useMemo(() => ponto.linhas.map((l) => `${l.p.cliente_id}:${l.p.id}:${l.local}:${l.setor}:${l.posicao ?? ""}`).join("|"), [ponto.linhas]);
  const ultimaOrg = useRef("");
  useEffect(() => {
    if (!ponto.carregado || !ponto.linhas.length || chaveOrg === ultimaOrg.current) return;
    const t = setTimeout(async () => {
      ultimaOrg.current = chaveOrg;
      await supabase.rpc("escala_membros_sincronizar", {
        p_itens: ponto.linhas.map((l) => ({ cliente_id: l.p.cliente_id, pessoa_id: l.p.id, local: l.local, setor: l.setor })),
      });
      setRecarga((n) => n + 1);
    }, 1200);
    return () => clearTimeout(t);
  }, [chaveOrg, ponto.carregado, ponto.linhas, supabase]);

  // Contratados do RH sem cadastro no relógio: lista para pôr na escala; os já postos entram nas linhas
  const [contratados, setContratados] = useState<Contratado[]>([]);
  const lerContratados = useCallback(async () => {
    const { data } = await supabase.rpc("escala_contratados_fora");
    setContratados((data ?? []) as Contratado[]);
  }, [supabase]);
  useEffect(() => { lerContratados(); }, [lerContratados]);
  // Apelidos da escala, para a grade do Ponto (a escala editável já os recebe do banco)
  const [apelidos, setApelidos] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    supabase.from("escala_apelidos").select("cliente_id,pessoa_id,apelido").neq("apelido", "").then(({ data }) =>
      setApelidos(new Map(((data ?? []) as { cliente_id: number; pessoa_id: number; apelido: string }[]).map((a) => [`${a.cliente_id}:${a.pessoa_id}`, a.apelido]))));
  }, [supabase, recarga]);
  // Ordem dos setores de cada casa (escala_setores_ordem): sobe e desce no Organizar
  const [ordemSetores, setOrdemSetores] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    supabase.from("escala_setores_ordem").select("local,setor,posicao").then(({ data }) =>
      setOrdemSetores(new Map(((data ?? []) as { local: string; setor: string; posicao: number }[]).map((o) => [`${o.local}|${o.setor}`, o.posicao]))));
  }, [supabase]);
  async function ordenarSetores(local: string, setores: string[]) {
    setOrdemSetores((m) => { const n = new Map(m); setores.forEach((x, i) => n.set(`${local}|${x}`, i + 1)); return n; });
    await supabase.rpc("escala_setores_ordenar", { p_local: local, p_setores: setores });
    setRecarga((x) => x + 1);
  }
  // Grupos criados à mão (escala_grupos.fixo), para aparecerem mesmo vazios no Organizar
  const [fixos, setFixos] = useState<{ local: string; setor: string }[]>([]);
  useEffect(() => {
    supabase.rpc("escala_grupos_fixos").then(({ data }) => setFixos((data ?? []) as { local: string; setor: string }[]));
  }, [supabase]);
  const locais = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const l of ponto.linhas) {
      const nome = l.local || "Sem local";
      if (!m.has(nome)) m.set(nome, new Set());
      if (l.setor) m.get(nome)!.add(l.setor);
    }
    for (const g of fixos) {
      if (!m.has(g.local)) m.set(g.local, new Set());
      if (g.setor) m.get(g.local)!.add(g.setor);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([local, s]) => ({ local, setores: [...s].sort() }));
  }, [ponto.linhas, fixos]);
  const extras = useMemo(() => contratados.filter((c) => c.situacao === "na_escala" && c.extra_id).map<ExtraEscala>((c) => ({
    extraId: c.extra_id!, posicao: c.posicao ?? null,
    chave: `0:${c.extra_id}`, nome: c.nome.toLowerCase().replace(/(^|\s)\p{L}/gu, (x) => x.toUpperCase()), cargo: c.cargo,
    local: c.local ?? "", setor: c.setor ?? "", dias: new Map(), obs: "fora do ponto",
  })), [contratados]);

  return (
    <>
      <div className="ep-topo-acoes">
        {!organizando && <ChaveVerPonto ver={verPonto} onMudar={setVerPonto} evento={{ on: evento, mudar: mudarEvento }} />}
        <div className="ep-topo-dir">
          {evento ? null : organizando
            ? <span className="muted small">Arraste as linhas; a escala de todos segue esta organização.</span>
            : <>
              {ponto.carregado && <EscalaContratados supabase={supabase} lista={contratados} locais={locais}
                onMudou={() => { lerContratados(); setRecarga((n) => n + 1); }} />}
              <button className="ep-icone-botao" onClick={() => setOrganizando(true)} disabled={!ponto.carregado} title="Mudar a ordem e o setor/casa das pessoas">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></svg>
                Organizar linhas
              </button>
            </>}
        </div>
      </div>
      {evento && !organizando ? (
        <EscalaEvento supabase={supabase} />
      ) : organizando ? (
        <EscalaSecao ponto={ponto} chavesRH={new Set()} onAbrirPessoa={() => {}} extras={extras} gruposVazios={fixos} apelidos={apelidos}
          ordemSetores={ordemSetores} onOrdenarSetores={ordenarSetores}
          organizarFixo onPronto={() => setOrganizando(false)}
          onOrdenarExtras={async (itens: ItemExtra[]) => {
            // Na tela na hora; no banco em seguida
            setContratados((v) => v.map((c) => {
              const it = itens.find((i) => i.id === c.extra_id);
              return it ? { ...c, posicao: it.posicao, ...(it.local !== undefined ? { local: it.local, setor: it.setor ?? "" } : {}) } : c;
            }));
            await supabase.rpc("escala_extras_ordenar", { p_itens: itens });
            lerContratados();
            setRecarga((x) => x + 1);
          }} />
      ) : verPonto ? (
        // O ponto oficial, atualizado a cada minuto, com a situação de agora de cada pessoa (só leitura)
        <EscalaSecao ponto={ponto} chavesRH={new Set()} onAbrirPessoa={() => {}} extras={extras} gruposVazios={fixos} somenteVer apelidos={apelidos} ordemSetores={ordemSetores} />
      ) : (
        <EscalaPlanejada supabase={supabase} modo="planejada" recarga={recarga} />
      )}
    </>
  );
}

// Líder (14/11/2026, pedido do dono): o mesmo interruptor do sócio — escala editável ou o ponto oficial do RHiD,
// sempre só das pessoas dos grupos que ele lidera (escala_dados; supabase/escala_lider_ponto.sql). O banco de horas
// continua só dos sócios. Quem só vê (operacao_pessoas.escala_so_ver, o RH; supabase/escala_so_ver.sql) tem todas as
// casas, sem a edição.
function EscalaDoLider({ supabase, soVer }: { supabase: SupabaseClient; soVer: boolean }) {
  const [verPonto, setVerPonto] = useVerPonto();
  return (
    <>
      <div className="ep-topo-acoes">
        <ChaveVerPonto ver={verPonto} onMudar={setVerPonto} soVer={soVer} />
      </div>
      {verPonto
        ? <EscalaPlanejada key="ponto" supabase={supabase} modo="real" />
        : <EscalaPlanejada key="escala" supabase={supabase} modo="planejada" soVer={soVer} />}
    </>
  );
}
