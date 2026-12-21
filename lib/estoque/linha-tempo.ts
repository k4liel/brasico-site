// A linha do tempo das validades da página Produção · Estoque: onde cada lote aparece e as datas do cabeçalho.
// Testes em tests/estoque-linha-tempo.test.ts.
import type { LoteContado } from "./formato";

export const diasAte = (validade: string, hoje: string) => Math.round((Date.parse(validade) - Date.parse(hoje)) / 864e5);
export const maisDias = (dia: string, n: number) => new Date(Date.parse(dia) + n * 864e5).toISOString().slice(0, 10);

/** O mesmo dia, meses depois (31/01 + 1 mês = 28/02) */
export function maisMeses(dia: string, meses: number) {
  const [a, m, d] = dia.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m + meses, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

/** ini..fim = a parte das datas, em % da largura; antes dela ficam os vencidos e, depois, os lotes sem validade */
export type Eixo = { dias: number; ini: number; fim: number; semData: boolean; largura: number; marcas: { dias: number; pos: number }[] };

const PILULA = 52; // px reservados para cada lote

export function montarEixo(lotes: LoteContado[], hoje: string, largura: number): Eixo {
  const maior = Math.max(0, ...lotes.filter((l) => l.validade).map((l) => diasAte(l.validade!, hoje)));
  const dias = Math.min(182, Math.max(28, Math.ceil(maior * 1.04)));
  const semData = lotes.some((l) => !l.validade);
  const parte = (px: number) => (px / Math.max(largura, 1)) * 100;
  const ini = Math.min(22, Math.max(8, parte(PILULA + 12)));
  const fim = 100 - (semData ? Math.min(26, Math.max(9, parte(PILULA + 32))) : parte(PILULA / 2));
  // uma data a cada 1, 2 ou 4 semanas, conforme couber
  const cabem = Math.max(2, Math.floor(((fim - ini) / 100) * largura / 84));
  const passo = [7, 14, 28, 56, 84].find((p) => dias / p <= cabem) ?? 84;
  const marcas = [];
  for (let d = passo; d <= dias; d += passo) marcas.push({ dias: d, pos: ini + (d / dias) * (fim - ini) });
  return { dias, ini, fim, semData, largura, marcas };
}

export type Pilula = { quantidade: number; validade: string | null; pos: number; tipo: "vencido" | "data" | "sem"; alem: boolean };

/** Um lugar para cada validade. Os vencidos se juntam num só; datas coladas se afastam para não ficar uma em cima da outra. */
export function posicionar(lotes: LoteContado[], eixo: Eixo, hoje: string): Pilula[] {
  const soma = (l: LoteContado[]) => Math.round(l.reduce((t, x) => t + x.quantidade, 0) * 1000) / 1000;
  const vencidos = lotes.filter((l) => l.validade && diasAte(l.validade, hoje) < 0);
  const sem = lotes.filter((l) => !l.validade);
  const porData = new Map<string, LoteContado[]>();
  for (const l of lotes) if (l.validade && diasAte(l.validade, hoje) >= 0) porData.set(l.validade, [...(porData.get(l.validade) ?? []), l]);
  const folga = (PILULA / Math.max(eixo.largura, 1)) * 100;
  const datas: Pilula[] = [...porData.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([validade, l]) => {
    const d = diasAte(validade, hoje);
    return { quantidade: soma(l), validade, tipo: "data", alem: d > eixo.dias, pos: eixo.ini + (Math.min(d, eixo.dias) / eixo.dias) * (eixo.fim - eixo.ini) };
  });
  // o primeiro não encosta na linha de hoje; os outros empurram para a direita e, se passar do fim, voltam
  datas.forEach((p, n) => { p.pos = Math.max(p.pos, n ? datas[n - 1].pos + folga : eixo.ini + folga / 2); });
  for (let n = datas.length - 1; n >= 0; n--) datas[n].pos = Math.min(datas[n].pos, n === datas.length - 1 ? eixo.fim : datas[n + 1].pos - folga);
  const r: Pilula[] = [];
  if (vencidos.length) r.push({ quantidade: soma(vencidos), validade: vencidos.map((l) => l.validade!).sort()[0], pos: eixo.ini / 2, tipo: "vencido", alem: false });
  r.push(...datas);
  if (sem.length) r.push({ quantidade: soma(sem), validade: null, pos: (eixo.fim + 100) / 2, tipo: "sem", alem: false });
  return r;
}
