import { Icone } from "../../ui";
import { telefones, type Fornecedor } from "./controles";

const TEL = "M7 3.5h2.6l1.5 4.2-2 1.5a11.5 11.5 0 0 0 5.7 5.7l1.5-2 4.2 1.5V17a3.2 3.2 0 0 1-3.4 3.2C10 19.6 4.4 14 3.8 6.9A3.2 3.2 0 0 1 7 3.5z";
const ZAP = "M4 20l1.4-3.9A8.3 8.3 0 1 1 8.2 18.8zM8.8 10.5h6.4M8.8 13.5h4";

/** Ligar e abrir o WhatsApp do primeiro telefone (fixo só liga). `porExtenso` = na ficha, com as palavras. */
export function Contato({ x, porExtenso }: { x: Fornecedor; porExtenso?: boolean }) {
  const n = telefones(x.contato)[0];
  if (!n) return null;
  const b = porExtenso ? "un-bt" : "un-bt q";
  return (
    <div className="un-fo-ct">
      <a className={b} href={`tel:+55${n}`} aria-label={`Ligar para ${x.nome}`}><Icone d={TEL} />{porExtenso && "Ligar"}</a>
      {n.length === 11 && <a className={b} href={`https://wa.me/55${n}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${x.nome}`}><Icone d={ZAP} />{porExtenso && "WhatsApp"}</a>}
    </div>
  );
}
