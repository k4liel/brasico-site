"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Fotos dos utensílios: bucket privado, <casa>/utensilios/<uuid>.jpg. Ninguém troca nem apaga arquivo: foto nova é arquivo novo.
const balde = () => createClient().storage.from("unidade-fotos");
const LADO = 1280, HORA = 3600_000;
export type FotoNova = { blob: Blob; url: string; solta?: boolean };

/** JPEG de até 1280 px, de pé como foi tirada (o navegador já desenha a imagem na orientação certa). */
export async function reduzir(arquivo: File): Promise<FotoNova> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, LADO / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement("canvas");
    tela.width = Math.round(img.naturalWidth * k); tela.height = Math.round(img.naturalHeight * k);
    const x = tela.getContext("2d")!;
    x.fillStyle = "#fff"; x.fillRect(0, 0, tela.width, tela.height); // PNG transparente ficaria preto
    x.drawImage(img, 0, 0, tela.width, tela.height);
    const blob = await new Promise<Blob | null>((ok) => tela.toBlob(ok, "image/jpeg", 0.82));
    if (!blob) throw new Error();
    return { blob, url: URL.createObjectURL(blob) };
  } catch {
    throw new Error(/heic|heif/i.test(arquivo.type + arquivo.name) ? "Este aparelho não abre foto em HEIC. Tire a foto por aqui ou escolha uma em JPG." : "Não deu para abrir esta foto. Escolha outra ou tire uma agora.");
  } finally { URL.revokeObjectURL(url); }
}

// caminho → endereço de 1 hora. Fica entre uma tela e outra, para a foto não baixar de novo.
const assinadas = new Map<string, { url: string; ate: number }>();
/** A foto saiu da tela sem ter ido: libera a memória do aparelho. A enviada continua, até o endereço de verdade tomar o lugar. */
export const soltar = (f: FotoNova) => { if (![...assinadas.values()].some((x) => x.url === f.url)) { f.solta = true; URL.revokeObjectURL(f.url); } };

/** Envia e devolve o caminho; `null` se não deu (sem internet, demorou). */
export async function enviar(casa: string, f: FotoNova): Promise<string | null> {
  const caminho = `${casa}/utensilios/${crypto.randomUUID()}.jpg`;
  const demorou = new Promise<{ error: true }>((ok) => setTimeout(() => ok({ error: true }), 45_000));
  const { error } = await Promise.race([balde().upload(caminho, f.blob, { contentType: "image/jpeg", cacheControl: "31536000" }), demorou]);
  if (error) return null;
  if (!f.solta) assinadas.set(caminho, { url: f.url, ate: Date.now() + HORA });
  return caminho;
}

/** Endereços das fotos, pedidos de uma vez e renovados antes de vencer. */
export function useFotos(caminhos: string[]): (c?: string | null) => string | undefined {
  const [, redesenhar] = useState(0);
  const chave = caminhos.join("|");
  useEffect(() => {
    let vivo = true, lendo = false;
    const assinar = async () => {
      const faltam = chave.split("|").filter((c) => c && (assinadas.get(c)?.ate ?? 0) < Date.now() + HORA / 6);
      if (!faltam.length || lendo || document.hidden) return;
      lendo = true;
      const { data } = await balde().createSignedUrls(faltam, HORA / 1000);
      lendo = false;
      for (const x of data ?? []) if (x.path && x.signedUrl) {
        const antes = assinadas.get(x.path)?.url;
        assinadas.set(x.path, { url: x.signedUrl, ate: Date.now() + HORA });
        if (antes?.startsWith("blob:")) URL.revokeObjectURL(antes);
      }
      if (vivo) redesenhar((n) => n + 1);
    };
    assinar();
    const t = setInterval(assinar, 60_000);
    document.addEventListener("visibilitychange", assinar);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", assinar); };
  }, [chave]);
  return (c) => (c ? assinadas.get(c)?.url : undefined);
}
