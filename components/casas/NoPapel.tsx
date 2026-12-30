"use client";
import { hojeDa, prazosDaCasa, veredito } from "@/lib/casas/ficha";
import { cidadeDa, descrever } from "@/lib/casas/assuntos";
import { dia, diaCurto, hora, quando } from "@/lib/casas/formato";
import { CAPITULOS, type Ficha, type Linha } from "@/lib/casas/tipos";
import LinhaDaFicha, { porSecao } from "./ficha/Linha";

// Só no papel: a ficha inteira, com a situação em uma frase, os prazos e todos os capítulos numerados.
export default function NoPapel({ ficha, linhas }: { ficha: Ficha; linhas: Linha[] }) {
  const { frase, apoio } = veredito(ficha, linhas), hoje = hojeDa(ficha), prazos = prazosDaCasa(ficha, false);
  const capitulos = CAPITULOS.map((c) => ({ ...c, linhas: linhas.filter((l) => l.capitulo === c.id) })).filter((c) => c.linhas.length);
  return (
    <div className="fc fc-papel">
      <header>
        <h1>{ficha.cadastro?.nome ?? ficha.unidade}</h1>
        <p>{[descrever(ficha), cidadeDa(ficha)].filter(Boolean).join(", ")}. Dados de {diaCurto(ficha.gerada_em)} às {hora(ficha.gerada_em)}.</p>
        {frase && <p><b>{frase}</b> {apoio}</p>}
        {prazos.length > 0 && <ul>{prazos.map((p) => <li key={p.id}><b>{dia(p.data)}</b> {p.nome}<small>{p.vencido ? "venceu " : ""}{quando(p.data, hoje)}{p.nota && `. ${p.nota}`}</small></li>)}</ul>}
      </header>
      {capitulos.map((c, i) => (
        <section key={c.id} className={`fc-cap fc-cap-${c.id}`}>
          <h2><i>{i + 1}</i> {c.nome}</h2>
          {porSecao(c.linhas).map(([secao, ls], k) => (
            <div className="fc-secao" key={`${k} ${secao}`}>{secao && <h3>{secao}</h3>}<dl>{ls.map((l) => <LinhaDaFicha key={l.id} l={l} ficha={ficha} noPapel />)}</dl></div>
          ))}
        </section>
      ))}
    </div>
  );
}
