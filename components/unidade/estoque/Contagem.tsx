"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { diaMes, diaPorExtenso, inteiro, mesPorExtenso, reais, somarDias } from "@/lib/unidade/formato";
import { AREAS, mesQueFecha, type AreaCmv, type ContagemAberta, type Estoque, type ResumoContagem } from "@/lib/unidade/estoque";
import { esquecer, useArea, useLeitura } from "../contexto";
import { Bloco, Cabecalho, Estado, Etiqueta, Gaveta, Vazio } from "../ui";
import Contar from "./Contar";
import ContagemFechada from "./ContagemFechada";
import { contagensDeOutros, contagensNaFila, descobrirQuem, esvaziar, lerFila, ouvirFila, parado, quemConta, subirFila, type Fim } from "./fila";
import { useGravar } from "./gravar";

// Contagem (21/12/2026): cozinha e bar, cada um com a sua. Contar é feito em pé, com o celular na mão.
export const nomeContagem = (c: Pick<ResumoContagem, "tipo" | "mes">) => (c.tipo === "mensal" ? `Fecha ${mesPorExtenso(c.mes).split(" de ")[0]}` : "Conferência");

type Preso = { sobe: number; olhar: number; fim: Fim };
const numeros = (n: number) => (n === 1 ? "1 número contado neste aparelho" : `${n} números contados neste aparelho`);
function porQueParou({ sobe, olhar, fim }: Preso, aberta: boolean): string {
  const n = sobe + olhar;
  if (!aberta) return `${numeros(n)} não ${n === 1 ? "entrou" : "entraram"}, porque a contagem já foi concluída. Abra a contagem para ver.`;
  if (!sobe) return `${numeros(olhar)} ${olhar === 1 ? "espera" : "esperam"} a sua conferência. Toque em Continuar.`;
  const ainda = `${numeros(sobe)} ainda não ${sobe === 1 ? "subiu" : "subiram"}`;
  return fim === "login" ? `${ainda}: o seu login venceu. Entre de novo e a tela grava sozinha.` : fim === "acesso" ? `${ainda}: o seu acesso não deixa gravar. Fale com quem cuida da casa.` : `${ainda}. Assim que a internet voltar, a tela grava sozinha.`;
}

export default function Contagem() {
  const { casa } = useArea();
  const l = useLeitura<Estoque>("cmv_estoque", useMemo(() => ({ p_unidade: casa }), [casa]));
  const [aberta, setQual] = useState<string | null>(null);
  // Contar começa sempre do que está no banco agora: outra pessoa pode ter contado enquanto isso
  const setAberta = (id: string | null) => { esquecer("cmv_contagem"); setQual(id); };
  const [comecar, setComecar] = useState<AreaCmv | null>(null);
  const voltar = () => { setAberta(null); l.reler(); scrollTo(0, 0); };
  // Números contados sem internet sobem também daqui, sem precisar abrir a contagem
  const [eu, setEu] = useState(quemConta);
  const [presos, setPresos] = useState<Record<string, Preso>>({});
  const [deOutros, setDeOutros] = useState<string[]>([]);
  const paradas = useRef(new Set<string>()); // já não aceitam números: não adianta insistir
  const { reler, dados } = l;
  const subir = useCallback(async () => {
    if (!quemConta()) { setEu(await descobrirQuem()); if (!quemConta()) return; }
    let mudou = false;
    const fim = new Map<string, Fim>();
    await Promise.all(contagensNaFila().map(async (id) => {
      const parar = ouvirFila(id, () => { mudou = true; });
      const f = paradas.current.has(id) ? "fechada" : await subirFila(id);
      parar();
      if (f === "fechada" && !paradas.current.has(id)) { paradas.current.add(id); mudou = true; }
      fim.set(id, f);
    }));
    const agora = Object.fromEntries(contagensNaFila().map((id): [string, Preso] => { const x = Object.values(lerFila(id)), olhar = x.filter(parado).length; return [id, { sobe: x.length - olhar, olhar, fim: fim.get(id) ?? "rede" }]; }));
    setPresos((o) => (JSON.stringify(agora) === JSON.stringify(o) ? o : agora));
    setDeOutros((o) => { const n = contagensDeOutros(); return n.join() === o.join() ? o : n; });
    if (mudou) reler();
  }, [reler]);
  useEffect(() => { for (const c of dados?.contagens ?? []) if (c.situacao === "aberta") paradas.current.delete(c.id); }, [dados]); // reaberta: volta a subir
  useEffect(() => {
    if (aberta && eu) return;
    subir();
    const t = setInterval(subir, 10_000);
    addEventListener("online", subir);
    return () => { clearInterval(t); removeEventListener("online", subir); };
  }, [aberta, eu, subir]);
  if (aberta && !eu) return <p className="un-nota">Abrindo…</p>;
  if (aberta) return <Uma id={aberta} gestao={!!l.dados?.gestao} voltar={voltar} />;
  return (
    <>
      <Cabecalho titulo="Contagem" texto="Conte o que está na casa. Cada item é gravado na hora: dá para parar, continuar depois e contar em duas pessoas." />
      <Estado l={l}>{(d) => (
        <>
          {d.contagens.filter((c) => presos[c.id]).map((c) => <p key={c.id} className="un-aviso" role="status">{AREAS[c.area]}: {porQueParou(presos[c.id], c.situacao === "aberta")}</p>)}
          {Object.entries(presos).filter(([id, x]) => x.fim === "fechada" && !d.contagens.some((c) => c.id === id)).map(([id, x]) => <p key={id} className="un-aviso" role="status">{numeros(x.sobe + x.olhar)}, de uma contagem que foi cancelada. <button type="button" className="un-liga" onClick={() => { esvaziar(id); subir(); }}>Descartar</button></p>)}
          {d.contagens.filter((c) => c.situacao === "aberta" && deOutros.includes(c.id)).map((c) => <p key={c.id} className="un-aviso" role="status">{AREAS[c.area]}: há números contados neste aparelho por outra pessoa, ainda não gravados. Eles sobem quando ela entrar aqui de novo.</p>)}
          <div className="un-grade iguais">{d.areas.map((a) => {
            const agora = d.contagens.find((c) => c.area === a && c.situacao === "aberta");
            const ultima = d.contagens.find((c) => c.area === a && c.situacao === "fechada");
            const itens = d.itens.filter((i) => i.area === a && i.ativo).length;
            return (
              <Bloco key={a} titulo={AREAS[a]} lado={agora && <Etiqueta s="atencao">Em andamento</Etiqueta>}>
                {agora ? <>
                  <p className="un-ct-n"><b>{agora.contados}</b> de {itens} itens contados</p>
                  <div className="un-trilha"><i style={{ width: `${Math.min(100, (agora.contados / Math.max(itens, 1)) * 100)}%` }} /></div>
                  <p className="un-nota un-pe">{nomeContagem(agora)}. Vale o que tinha depois do fechamento de {diaMes(agora.fecha_em)}{agora.contado_por && `. Contando: ${agora.contado_por}`}.</p>
                  <button type="button" className="un-bt p un-largo" onClick={() => setAberta(agora.id)}>Continuar</button>
                </> : <>
                  <p className="un-ct-n"><b>{itens}</b> itens na lista</p>
                  <p className="un-nota">{ultima ? `Última: ${diaPorExtenso(ultima.fecha_em).toLowerCase()}${ultima.contado_por ? `, por ${ultima.contado_por}` : ""}.` : "Ainda não foi contada nenhuma vez."}</p>
                  <button type="button" className="un-bt p un-largo" onClick={() => setComecar(a)}>Começar a contagem</button>
                </>}
              </Bloco>
            );
          })}</div>
          <Bloco titulo="Contagens feitas">{d.contagens.some((c) => c.situacao === "fechada") ? <ul className="un-linhas">{d.contagens.filter((c) => c.situacao === "fechada").map((c) => (
            <li key={c.id} className="un-ct-l"><button type="button" onClick={() => setAberta(c.id)}>
              <span><b>{AREAS[c.area]} · {nomeContagem(c)}</b><small>{diaMes(c.fecha_em)}{c.contado_por && ` · ${c.contado_por}`} · {inteiro(c.contados)} itens{c.faltam > 0 && `, ${c.faltam} em branco`}</small></span>
              <span className="un-nota-v">{!!c.sem_preco && <Etiqueta s="atencao">{c.sem_preco} sem preço</Etiqueta>}{c.valor !== null && <b>{reais(c.valor)}</b>}</span>
            </button></li>))}</ul> : <p className="un-nota">A primeira é a do começo de janeiro. Ela fecha dezembro.</p>}</Bloco>
          {comecar && <Comecar area={comecar} hoje={d.hoje} contagens={d.contagens} fechar={() => setComecar(null)} abrir={(id) => { setComecar(null); setAberta(id); scrollTo(0, 0); }} />}
        </>
      )}</Estado>
    </>
  );
}

function Uma({ id, gestao, voltar }: { id: string; gestao: boolean; voltar: () => void }) {
  const { casa } = useArea();
  const l = useLeitura<ContagemAberta>("cmv_contagem", useMemo(() => ({ p_unidade: casa, p_contagem: id }), [casa, id]));
  if (l.dados?.situacao === "cancelada") return <><Vazio titulo="Esta contagem foi cancelada."><button type="button" className="un-bt" onClick={voltar}>Voltar</button></Vazio></>;
  return <Estado l={l}>{(c) => (c.situacao === "aberta" ? <Contar key={c.id} c={c} gestao={gestao} voltar={voltar} reler={l.reler} /> : <ContagemFechada c={c} gestao={gestao} voltar={voltar} reler={l.reler} />)}</Estado>;
}

function Comecar({ area, hoje, contagens, fechar, abrir }: { area: AreaCmv; hoje: string; contagens: ResumoContagem[]; fechar: () => void; abrir: (id: string) => void }) {
  const { casa } = useArea();
  const g = useGravar();
  const ontem = somarDias(hoje, -1);
  const [dia, setDia] = useState(ontem);
  const [quem, setQuem] = useState("");
  const [so, setSo] = useState(false);
  const mes = mesQueFecha(dia);
  const jaTem = !!mes && contagens.some((c) => c.area === area && c.tipo === "mensal" && c.mes === mes);
  const fecha = !!mes && !jaTem && !so;
  const ir = async () => {
    const r = await g.gravar<string>("cmv_contagem_abrir", { p_unidade: casa, p_area: area, p_fecha_em: dia, p_mes: mes && fecha ? mes : `${dia.slice(0, 7)}-01`, p_contado_por: quem, p_tipo: fecha ? "mensal" : "conferencia" });
    if (r) abrir(r.ok);
  };
  return (
    <Gaveta titulo={`Contagem ${area === "bar" ? "do bar" : "da cozinha"}`} fechar={fechar}>
      <form className="un-form" onSubmit={(e) => { e.preventDefault(); ir(); }}>
        <fieldset><legend>Quando você está contando?</legend>
          <label className="un-opc"><input type="radio" name="dia" checked={dia === ontem} onChange={() => setDia(ontem)} /><span><b>Antes de abrir a casa hoje</b><small>Vale o que sobrou depois do fechamento de {diaMes(ontem)}</small></span></label>
          <label className="un-opc"><input type="radio" name="dia" checked={dia === hoje} onChange={() => setDia(hoje)} /><span><b>Depois de fechar a casa hoje</b><small>Vale o que sobrou depois do fechamento de {diaMes(hoje)}</small></span></label>
        </fieldset>
        <label>Quem está contando<input value={quem} onChange={(e) => setQuem(e.target.value)} maxLength={80} autoComplete="off" /></label>
        {mes && !jaTem ? <label className="un-opc"><input type="checkbox" checked={!so} onChange={(e) => setSo(!e.target.checked)} /><span><b>Esta contagem fecha {mesPorExtenso(mes)}</b><small>Ela entra na conta do CMV. Desmarque se for só para conferir.</small></span></label>
          : <p className="un-aviso">{jaTem ? `${mesPorExtenso(mes!).replace(/^./, (c) => c.toUpperCase())} já tem a contagem desta área.` : "No meio do mês, a contagem é só uma conferência."} O que você contar fica guardado, mas não entra no CMV.</p>}
        {g.erro && <p className="un-erro" role="alert">{g.erro}</p>}
        <button className="un-bt p un-largo" disabled={g.indo}>{g.indo ? "Abrindo…" : "Começar"}</button>
      </form>
    </Gaveta>
  );
}
