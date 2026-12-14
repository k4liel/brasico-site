-- Conferência do CSC do J B Gaspar (Cicchetti Ponta Negra) pelo QR code de uma NFC-e real (14/12/2026).
-- O hash do QR v2 = SHA1(chave|2|1|idToken + CSC). Se a SEFAZ-RN mostrar a nota com o hash 'certo'
-- e recusar o 'errado', o CSC guardado no cofre está certo. O site da SEFAZ-RN estava fora do ar na madrugada
-- de 14/12; a agenda tenta às 10h, 13h e 16h de Fortaleza de 14 a 16/12 e se apaga na primeira resposta.
-- Endereço novo da SEFAZ-RN (sefaz.rn.gov.br; as notas antigas usavam set.rn.gov.br).
-- Resultado em csc_conferencias (só o começo do texto da página; o hash não revela o CSC).
create table if not exists public.csc_conferencias (
  id bigserial primary key,
  cnpj text not null,
  quando timestamptz not null default now(),
  caso text not null,
  http int,
  erro text,
  trecho text
);
alter table public.csc_conferencias enable row level security;
create policy "socios leem" on public.csc_conferencias for select using (public.notas_pode_ver((select auth.uid())));

create or replace function public.csc_conferir_gaspar()
returns void language plpgsql security definer set search_path to 'public', 'extensions'
as $f$
declare
  base text := 'https://nfce.sefaz.rn.gov.br/consultarNFCe.aspx?p=24261245535181000199650010000005971525881776|2|1|1|';
  casos text[][] := array[['certo','FA78584DD97B2CBEF1FB4EC53BE4356EC21ADF9F'],['errado','FA78584DD97B2CBEF1FB4EC53BE4356EC21ADF90']];
  i int; r extensions.http_response; t text; ok boolean := false;
begin
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '40');
  perform extensions.http_set_curlopt('CURLOPT_CONNECTTIMEOUT', '20');
  for i in 1..2 loop
    begin
      r := extensions.http_get(base || casos[i][2]);
      t := left(regexp_replace(regexp_replace(r.content, '<(script|style)[^>]*>.*?</\1>', ' ', 'gis'), '<[^>]+>|\s+', ' ', 'g'), 600);
      insert into csc_conferencias (cnpj, caso, http, trecho) values ('45535181000199', casos[i][1], r.status, t);
      if r.status = 200 then ok := true; end if;
    exception when others then
      insert into csc_conferencias (cnpj, caso, erro) values ('45535181000199', casos[i][1], left(sqlerrm, 300));
    end;
  end loop;
  if ok then perform cron.unschedule('csc-conferir-gaspar'); end if;
end $f$;
revoke all on function public.csc_conferir_gaspar() from public, anon, authenticated;

select cron.schedule('csc-conferir-gaspar', '0 13,16,19 14-16 12 *', 'select public.csc_conferir_gaspar()');
