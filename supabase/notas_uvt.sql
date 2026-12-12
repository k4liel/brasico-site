-- NF-e de entrada antigas lidas da UVT da SEFAZ-RN (12/12/2026, pedido do dono: "puxe nf mais antigas, só temos até julho/2026").
-- A distribuição do Ambiente Nacional só guarda 90 dias (NT 2014.002); a UVT (Documentos Fiscais › NF-e › NF-e de entrada,
-- #/services/nfe/entrada) lista todas as NF-e de entrada da empresa escolhida, por mês, com a chave, o emitente, o valor e a situação.
-- API da página (com o login da UVT): api.sefaz.rn.gov.br/documentosfiscais/v1/nfe/entrada/geral/mes?Ano&Cnpj&Mes e
-- .../geral/dia?DataEmissao=dd/mm/aaaa (a empresa vem da sessão). O XML (download.nfeXML {ChaveNFe}) só sai com login por e-CPF.
-- Como ler de novo (à mão): o sócio entra na UVT no Chrome e escolhe a empresa; o Claude cria uma chave temporária
-- (notas_uvt_chaves, só o hash, 3 h) e a página manda os dias por notas_uvt_importar(chave, empresa, notas) (anon + chave).
-- Vencer no fim: update public.notas_uvt_chaves set expira_em = now() where expira_em > now();
-- Tudo fica em notas_uvt (todas as empresas que a UVT mostra); as das empresas de notas_empresas entram também em notas
-- com origem 'uvt' e só o resumo (as rotinas da SEFAZ só olham origem 'sefaz', então não gastam consulta com elas).
-- Nota que já existe em notas não é mexida. Nada se apaga.

alter table public.notas drop constraint if exists notas_origem_check;
alter table public.notas add constraint notas_origem_check check (origem = any (array['sefaz', 'avulsa', 'uvt']));

create table if not exists public.notas_uvt_chaves (
  chave_hash text primary key,
  expira_em timestamptz not null,
  criada_em timestamptz not null default now()
);
alter table public.notas_uvt_chaves enable row level security;
revoke all on public.notas_uvt_chaves from public, anon, authenticated;

create table if not exists public.notas_uvt (
  empresa_cnpj text not null,
  chave text not null,
  emissao timestamptz,
  numero bigint,
  emitente_cnpj text,
  emitente_nome text,
  uf text,
  valor numeric,
  situacao text,
  natureza text,
  destinatario text,
  dados jsonb not null default '{}',
  lido_em timestamptz not null default now(),
  primeiro_em timestamptz not null default now(),
  primary key (empresa_cnpj, chave)
);
create index if not exists notas_uvt_emissao on public.notas_uvt (empresa_cnpj, emissao);
alter table public.notas_uvt enable row level security;
drop policy if exists "socios leem notas uvt" on public.notas_uvt;
create policy "socios leem notas uvt" on public.notas_uvt for select to authenticated using (public.notas_pode_ver(auth.uid()));
drop trigger if exists notas_uvt_sem_exclusao on public.notas_uvt;
create trigger notas_uvt_sem_exclusao before delete on public.notas_uvt for each row execute function public.bloquear_exclusao();

create or replace function public.notas_uvt_importar(p_chave text, p_empresa text, p_notas jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $f$
declare n jsonb; v_chave text; v_sit text; nu int := 0; nn int := 0; v_emp boolean;
begin
  if not exists (select 1 from public.notas_uvt_chaves where chave_hash = encode(digest(p_chave, 'sha256'), 'hex') and expira_em > now()) then
    raise exception 'chave inválida ou vencida' using errcode = '42501';
  end if;
  if p_empresa !~ '^\d{14}$' then raise exception 'cnpj inválido'; end if;
  v_emp := exists (select 1 from public.notas_empresas where cnpj = p_empresa);
  for n in select * from jsonb_array_elements(coalesce(p_notas, '[]')) loop
    v_chave := n->>'chaveAcesso';
    continue when v_chave is null or v_chave !~ '^\d{44}$';
    v_sit := case upper(coalesce(n->>'situacaoNFe', ''))
               when 'AUTORIZADA' then 'autorizada'
               when 'CANCELADA' then 'cancelada'
               when 'DENEGADA' then 'denegada'
               else lower(n->>'situacaoNFe') end;
    insert into public.notas_uvt (empresa_cnpj, chave, emissao, numero, emitente_cnpj, emitente_nome, uf, valor, situacao, natureza, destinatario, dados)
    values (p_empresa, v_chave, ((n->>'dataEmissao')::timestamp at time zone 'America/Fortaleza'), (n->>'numeroNota')::bigint,
            n->>'cnpj', n->>'emitente', n->>'uf', (n->>'valorNota')::numeric, v_sit, n->>'naturezaOperacao', n->>'destinatario', n - '$$hashKey')
    on conflict (empresa_cnpj, chave) do update set
      emissao = excluded.emissao, numero = excluded.numero, emitente_cnpj = excluded.emitente_cnpj, emitente_nome = excluded.emitente_nome,
      uf = excluded.uf, valor = excluded.valor, situacao = excluded.situacao, natureza = excluded.natureza,
      destinatario = excluded.destinatario, dados = excluded.dados, lido_em = now();
    nu := nu + 1;
    if v_emp then
      insert into public.notas (chave, empresa_cnpj, origem, emitente_cnpj, emitente_nome, emissao, valor, situacao, completa, resumo, observacao)
      values (v_chave, p_empresa, 'uvt', n->>'cnpj', n->>'emitente', ((n->>'dataEmissao')::timestamp at time zone 'America/Fortaleza'),
              (n->>'valorNota')::numeric, v_sit, false,
              jsonb_build_object('fonte', 'UVT SEFAZ-RN', 'numero', n->'numeroNota', 'uf', n->>'uf', 'natureza', n->>'naturezaOperacao'),
              'Lida da UVT da SEFAZ-RN (só o resumo: o XML sai com login por e-CPF)')
      on conflict (chave) do nothing;
      if found then nn := nn + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('lidas', nu, 'novas_em_notas', nn);
end $f$;
revoke all on function public.notas_uvt_importar(text, text, jsonb) from public, authenticated;
grant execute on function public.notas_uvt_importar(text, text, jsonb) to anon;
