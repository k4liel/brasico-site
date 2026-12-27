"use client";
import { useState } from "react";
import { diaMes } from "@/lib/unidade/formato";
import { semAcento } from "@/lib/unidade/estoque";
import { useParte } from "../../area";
import { Bloco, Estado, Etiqueta, Vazio } from "../../ui";
import { falta, PASSO, Riscos } from "./comum";
import { Ficha } from "./Ficha";

type Admissao = { id: number; nome: string; cargo: string | null; setor: string | null; inicio_real: string | null; passos: { o: number; e: string; s: string }[] | null };
// As colunas do quadro da Camila: a pessoa fica na primeira fase que ainda tem passo por fazer
const FASES: [string, string, number[]][] = [
  ["1. Documentos", "Ficha cadastral e documentos pessoais", [3]], ["2. Exame (ASO)", "Exame admissional na clínica", [4]], ["3. Registro eSocial", "O DP envia e confere o protocolo", [5]],
  ["4. Contrato", "Revisado pelo DP, depois assinado", [6]], ["5. Benefícios e integração", "Vale-transporte, refeição, uniforme, EPI e boas-vindas", [7, 8, 9, 10]], ["6. Aprovações e conferência", "Vaga aprovada e conferência final", [1, 2, 11]],
];
const passosDe = (a: Admissao) => a.passos ?? [];
const faseDe = (a: Admissao) => FASES.findIndex(([, , os]) => passosDe(a).some((p) => os.includes(p.o) && falta(p.s)));
const semPasso = (o: number) => (a: Admissao) => passosDe(a).some((p) => p.o === o && falta(p.s));

export function Admissoes() {
  const l = useParte<Admissao[]>("api_admissoes");
  const [filtro, setFiltro] = useState("andamento");
  const [busca, setBusca] = useState("");
  const [aberta, setAberta] = useState<number | null>(null);
  return (
    <Estado l={l}>{(todas) => {
      const filtros: [string, string, Admissao[]][] = [
        ["andamento", "Em andamento", todas.filter((a) => faseDe(a) >= 0)], ["aso", "Falta o exame", todas.filter(semPasso(4))], ["esocial", "Falta o eSocial", todas.filter(semPasso(5))],
        ["inicio", "Sem data de início", todas.filter((a) => !a.inicio_real)], ["liberado", "Liberados", todas.filter((a) => faseDe(a) < 0)],
      ];
      const certo = filtros.find(([id]) => id === filtro)!, t = semAcento(busca.trim());
      const vistas = t ? todas.filter((a) => semAcento(`${a.nome} ${a.cargo ?? ""}`).includes(t)) : certo[2];
      const grupos = [...FASES.map((f, i) => ({ nome: f[0], texto: f[1], as: vistas.filter((a) => faseDe(a) === i) })), { nome: "Liberados", texto: "Prontos para trabalhar", as: vistas.filter((a) => faseDe(a) < 0) }].filter((g) => g.as.length);
      return (
        <>
          <div className="un-ferr un-ps-ferr"><input className="un-busca" type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Procurar nome ou cargo" aria-label="Procurar nome ou cargo" /></div>
          <div className="un-chips" role="group" aria-label="Filtro">{filtros.filter(([id, , as]) => id === "andamento" || id === filtro || as.length).map(([id, n, as]) => <button type="button" key={id} aria-pressed={!t && filtro === id} onClick={() => { setFiltro(id); setBusca(""); }}>{n} <i>{as.length}</i></button>)}</div>
          {grupos.length ? <div className="un-colunas">{grupos.map((g) => (
            <Bloco key={g.nome} titulo={g.nome} lado={<span className="un-nota">{g.as.length} {g.as.length === 1 ? "pessoa" : "pessoas"}</span>}>
              <p className="un-nota un-antes">{g.texto}</p>
              <ul className="un-linhas">{g.as.map((a) => {
                const f = FASES[faseDe(a)], prox = f && passosDe(a).find((p) => f[2].includes(p.o) && falta(p.s));
                return (
                  <li key={a.id} className="un-ct-l"><button type="button" className="un-ps-adm" onClick={() => setAberta(a.id)}>
                    <span><b>{a.nome}</b><small>{a.cargo || "Cargo a definir"} · {a.inicio_real ? `início ${diaMes(a.inicio_real)}` : "sem data de início"}</small></span>
                    {prox && <Etiqueta s={prox.s === "pendente" && (prox.o === 4 || prox.o === 5) ? "grave" : "atencao"}>{f[2].length > 1 ? prox.e : PASSO[prox.s]}</Etiqueta>}
                    <Riscos passos={passosDe(a).map((p) => ({ ordem: p.o, status: p.s }))} />
                  </button></li>);
              })}</ul>
            </Bloco>))}</div> : <Vazio titulo={t ? "Ninguém com esse nome." : filtro === "andamento" ? "Nenhuma admissão em andamento." : "Ninguém com esse filtro."} />}
          {aberta !== null && <Ficha id={aberta} aba="admissao" fechar={() => setAberta(null)} mudou={l.reler} />}
        </>
      );
    }}</Estado>
  );
}
