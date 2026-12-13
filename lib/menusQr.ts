// QR Code do link com os menus de todas as casas (13/12/2026, pedido do dono: "inclua um QR Code ... quando a
// galera abrir, já abre na nossa página; posso exportar como PDF"). Tudo montado no navegador:
// a imagem na tela (SVG), a imagem para baixar (PNG) e a folha A4 para imprimir ou mandar (PDF, QR em vetor).
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export function qrSvg(url: string) {
  return QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#1d1d1b", light: "#ffffff" } });
}

export function qrPng(url: string) {
  return QRCode.toDataURL(url, { width: 1400, margin: 3, errorCorrectionLevel: "M", color: { dark: "#1d1d1b", light: "#ffffff" } });
}

export async function qrPdf(url: string, endereco: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Menus · QR Code");
  const pag = doc.addPage([595.28, 841.89]); // A4 em pé
  const { width: L, height: A } = pag.getSize();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const negrito = await doc.embedFont(StandardFonts.HelveticaBold);
  const escuro = rgb(0.114, 0.114, 0.106);
  const dourado = rgb(0.69, 0.553, 0.341);
  const cinza = rgb(0.42, 0.42, 0.4);

  const centro = (texto: string, y: number, fonte: typeof normal, tam: number, cor = escuro, espaco = 0) => {
    const largura = fonte.widthOfTextAtSize(texto, tam) + espaco * Math.max(0, texto.length - 1);
    let x = (L - largura) / 2;
    if (!espaco) return pag.drawText(texto, { x, y, size: tam, font: fonte, color: cor });
    for (const c of texto) {
      pag.drawText(c, { x, y, size: tam, font: fonte, color: cor });
      x += fonte.widthOfTextAtSize(c, tam) + espaco;
    }
  };

  // moldura fina dourada
  pag.drawRectangle({ x: 36, y: 36, width: L - 72, height: A - 72, borderColor: dourado, borderWidth: 0.8 });

  centro("TODAS AS CASAS", A - 150, negrito, 11, dourado, 2.2);
  centro("Menus", A - 205, negrito, 46);
  centro("Aponte a câmera do celular para abrir os menus", A - 245, normal, 14, cinza);

  // QR em vetor: um quadrado por módulo
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const lado = 330;
  const m = lado / n;
  const x0 = (L - lado) / 2;
  const y0 = A - 300 - lado;
  pag.drawRectangle({ x: x0 - 18, y: y0 - 18, width: lado + 36, height: lado + 36, color: rgb(1, 1, 1), borderColor: rgb(0.88, 0.86, 0.82), borderWidth: 0.8 });
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) pag.drawRectangle({ x: x0 + c * m, y: y0 + (n - 1 - r) * m, width: m + 0.02, height: m + 0.02, color: escuro });
    }
  }

  centro(endereco, y0 - 62, negrito, 18);
  centro("Veja, baixe ou compartilhe cada cardápio. Sempre a versão atual.", y0 - 88, normal, 11.5, cinza);
  return doc.save();
}

export function baixar(dados: Uint8Array | string, nome: string, tipo: string) {
  const href = typeof dados === "string" ? dados : URL.createObjectURL(new Blob([dados as BlobPart], { type: tipo }));
  const a = document.createElement("a");
  a.href = href;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof dados !== "string") setTimeout(() => URL.revokeObjectURL(href), 4000);
}
