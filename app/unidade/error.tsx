"use client";
import { Vazio } from "@/components/unidade/ui";

export default function Erro() {
  return <div className="un" data-porta="franquia"><main><Vazio titulo="Não deu para abrir agora."><button type="button" className="un-bt" onClick={() => location.reload()}>Tentar de novo</button></Vazio></main></div>;
}
