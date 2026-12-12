-- FGTS Digital (12/12/2026, pedido do dono: "todos os dados do FGTS").
-- O FGTS Digital (fgtsdigital.sistema.gov.br) não tem API pública. O sócio entra no portal
-- com o certificado da empresa no Chrome e o Claude lê as mesmas respostas que a tela usa
-- (endereços /extrato/api, /cobranca/api, /parcelamento..., achados no código do portal).
-- Cada resposta fica inteira em fgts_bruto (uma por empregador e endereço; reler substitui);
-- as tabelas e visões organizadas são montadas a partir dela.
-- Gravação só por fgts_gravar, com chave temporária (só o hash, vale 3 h), direto do navegador.

create table if not exists public.fgts_importacao_chaves (
  chave_hash text primary key,
  criada_em timestamptz not null default now(),
  expira_em timestamptz not null
);
alter table public.fgts_importacao_chaves enable row level security;

create table if not exists public.fgts_bruto (
  empregador text not null,          -- raiz do CNPJ (8 dígitos)
  caminho text not null,             -- endereço lido no portal (sem o domínio)
  metodo text not null default 'GET',
  corpo text not null default '',    -- corpo do pedido (POST)
  status int,
  resposta jsonb,
  lido_em timestamptz not null default now(),
  primary key (empregador, caminho, metodo, corpo)
);
alter table public.fgts_bruto enable row level security;
drop policy if exists "fgts bruto ver" on public.fgts_bruto;
create policy "fgts bruto ver" on public.fgts_bruto for select to authenticated
  using (public.esocial_pode_ver(auth.uid()) or public.notas_pode_ver(auth.uid()));
drop trigger if exists acesso_guarda on public.fgts_bruto;
create trigger acesso_guarda before insert or delete or update on public.fgts_bruto
  for each row execute function public.acesso_guarda('rh', 'receita');

create or replace function public.fgts_gravar(p_chave text, p_empregador text, p_itens jsonb)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare n int := 0; i jsonb;
begin
  if not exists (select 1 from public.fgts_importacao_chaves
                 where chave_hash = encode(digest(p_chave, 'sha256'), 'hex') and expira_em > now()) then
    raise exception 'chave inválida ou vencida' using errcode = '42501';
  end if;
  if p_empregador !~ '^[0-9]{8}$' then raise exception 'empregador inválido'; end if;
  for i in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    insert into public.fgts_bruto as b (empregador, caminho, metodo, corpo, status, resposta, lido_em)
    values (p_empregador, i->>'caminho', coalesce(i->>'metodo', 'GET'), coalesce(i->>'corpo', ''),
            (i->>'status')::int, i->'resposta', now())
    on conflict (empregador, caminho, metodo, corpo) do update
      set status = excluded.status, resposta = excluded.resposta, lido_em = now();
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fgts_gravar(text, text, jsonb) from public;
grant execute on function public.fgts_gravar(text, text, jsonb) to anon;

-- ===== Visões organizadas (12/12/2026) =====
-- Todas leem fgts_bruto com a segurança de quem consulta (security_invoker): só quem vê o RH ou os sócios.
-- Competência no formato AAAAMM; 13 = 13º salário.

create or replace view public.fgts_empresas_v with (security_invoker = true) as
select b.empregador, b.resposta->>'ni' as cnpj, b.resposta->>'nome' as nome, b.resposta->>'municipio' as municipio,
       (select max(x.lido_em) from public.fgts_bruto x where x.empregador = b.empregador) as lido_em
from public.fgts_bruto b
where b.caminho = '/portal/empregador/v1/empregadores/recuperar' and b.status = 200;

create or replace view public.fgts_competencias_v with (security_invoker = true) as
select b.empregador, substring(b.caminho from '/competencias/([0-9]{6})/resumo$') as competencia,
       r->>'situacao' as situacao, (r->>'qtdTrabalhadores')::int as trabalhadores,
       (r->>'valorRemuneracao')::numeric as remuneracao, (r->>'valorDevido')::numeric as devido,
       (r->>'valorArrecadado')::numeric as arrecadado, (r->>'valorDebitos')::numeric as debitos,
       (r->>'valorCreditos')::numeric as creditos, coalesce((r->>'semRemuneracao')::boolean, false) as sem_remuneracao,
       b.lido_em
from public.fgts_bruto b, lateral (select b.resposta as r) x
where b.caminho ~ '^/extrato/api/v2/empregadores/[0-9]+/competencias/[0-9]{6}/resumo$' and b.status = 200;

create or replace view public.fgts_pendencias_v with (security_invoker = true) as
select b.empregador, p->>'cdPeriodoApuracaoInformado' as competencia, p->>'nrInscricaoEstabelecimento' as estabelecimento,
       p->>'cdLotacao' as lotacao, coalesce((p->>'rescisorio')::boolean, false) as rescisorio,
       (p->>'vlSaldo')::numeric as saldo, b.lido_em
from public.fgts_bruto b, jsonb_array_elements(case when jsonb_typeof(b.resposta) = 'array' then b.resposta else '[]' end) p
where b.caminho = '/certidao/api/pendencias' and b.status = 200;

create or replace view public.fgts_guias_v with (security_invoker = true) as
select distinct on (b.empregador, g->>'id')
       b.empregador, g->>'id' as id, g->>'numero' as numero, g->>'tipo' as tipo, g->>'situacao' as situacao,
       (g->>'vlTotal')::numeric as valor,
       to_date(nullif(g->>'dtEmissao', ''), 'DD/MM/YYYY') as emissao,
       to_date(nullif(g->>'dtLimitePagamento', ''), 'DD/MM/YYYY') as limite,
       to_date(nullif(g->>'dtArrecadacao', ''), 'DD/MM/YYYY') as pago_em,
       g->>'linkPdf' as link_pdf, b.lido_em
from public.fgts_bruto b, jsonb_array_elements(coalesce(b.resposta->'dados', '[]')) g
where b.caminho = '/cobranca/api/consultar-guias/guias' and b.status = 200
order by b.empregador, g->>'id', b.lido_em desc;

create or replace view public.fgts_vinculos_v with (security_invoker = true) as
select b.empregador, (r->>'id')::bigint as id, r->>'nmTrabalhador' as nome,
       lpad(r->>'nrCpfTrabalhador', 11, '0') as cpf, r->>'cdMatricula' as matricula,
       (r->>'cdCategoria')::int as categoria, r->>'descCategoria' as categoria_nome,
       (r->>'dtAdmissao')::date as admissao, r->>'tpSituacao' as situacao,
       r->>'nrInscricaoLocalTrabalho' as local_trabalho, b.lido_em
from public.fgts_bruto b, lateral (select b.resposta as r) x
where b.caminho ~ '^/extrato/api/vinculos/[0-9]+$' and b.status = 200;

create or replace view public.fgts_vinculo_competencias_v with (security_invoker = true) as
select b.empregador, substring(b.caminho from '/vinculos/([0-9]+)/')::bigint as vinculo_id,
       substring(b.caminho from '/competencias/([0-9]{6})/resumo$') as competencia,
       r->>'situacao' as situacao, (r->>'valorRemuneracao')::numeric as remuneracao,
       (r->>'valorDevido')::numeric as devido, (r->>'valorArrecadado')::numeric as arrecadado,
       (r->>'valorDebitos')::numeric as debitos, (r->>'valorCreditos')::numeric as creditos, b.lido_em
from public.fgts_bruto b, lateral (select b.resposta as r) x
where b.caminho ~ '^/extrato/api/v2/empregadores/[0-9]+/vinculos/[0-9]+/competencias/[0-9]{6}/resumo$' and b.status = 200;

grant select on public.fgts_empresas_v, public.fgts_competencias_v, public.fgts_pendencias_v, public.fgts_guias_v,
  public.fgts_vinculos_v, public.fgts_vinculo_competencias_v to authenticated;

-- FGTS por pessoa (RH): cada CPF com os meses em aberto no FGTS Digital.
create or replace view public.fgts_pessoas_v with (security_invoker = true) as
select v.empregador, v.cpf, v.nome, v.situacao as vinculo_situacao, v.admissao,
       count(c.*) filter (where c.situacao = 'IRREGULAR') as meses_em_aberto,
       coalesce(sum(c.debitos) filter (where c.situacao = 'IRREGULAR'), 0) as em_aberto,
       coalesce(sum(c.arrecadado), 0) as depositado,
       min(c.competencia) filter (where c.situacao = 'IRREGULAR') as primeiro_em_aberto,
       max(c.competencia) filter (where c.situacao = 'IRREGULAR') as ultimo_em_aberto,
       max(c.competencia) filter (where c.arrecadado > 0) as ultimo_deposito,
       jsonb_agg(jsonb_build_object('c', c.competencia, 's', c.situacao, 'rem', c.remuneracao, 'dev', c.devido,
                 'arr', c.arrecadado, 'deb', c.debitos) order by c.competencia) filter (where c.competencia is not null) as meses
from public.fgts_vinculos_v v
left join public.fgts_vinculo_competencias_v c on c.empregador = v.empregador and c.vinculo_id = v.id
group by v.empregador, v.cpf, v.nome, v.situacao, v.admissao;
grant select on public.fgts_pessoas_v to authenticated;

-- ===== Painel de dívidas =====
-- A cada leitura das pendências (certidão) de uma empresa, o FGTS dela no painel de dívidas é trocado:
-- os lançamentos antigos do FGTS são arquivados e entra um por estabelecimento e competência, com o saldo
-- devedor do portal (sem multa e juros: o portal não mostra os encargos nessa lista).
create or replace function public.fgts_dividas_atualizar(p_empregador text)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; v_cnpj text; v_lido date;
begin
  select lido_em::date into v_lido from public.fgts_bruto
   where empregador = p_empregador and caminho = '/certidao/api/pendencias' and status = 200;
  if v_lido is null then return 0; end if;
  update public.fiscal_dividas set arquivado_em = now()
   where orgao = 'FGTS' and arquivado_em is null and left(cnpj, 8) = p_empregador;
  for r in
    select p->>'nrInscricaoEstabelecimento' as estab, p->>'cdPeriodoApuracaoInformado' as comp,
           bool_or(coalesce((p->>'rescisorio')::boolean, false)) as resc, count(*) as linhas,
           sum((p->>'vlSaldo')::numeric) as saldo
    from public.fgts_bruto b, jsonb_array_elements(case when jsonb_typeof(b.resposta) = 'array' then b.resposta else '[]' end) p
    where b.empregador = p_empregador and b.caminho = '/certidao/api/pendencias' and b.status = 200
    group by 1, 2
  loop
    v_cnpj := case when exists (select 1 from public.fiscal_empresas where cnpj = r.estab) then r.estab
                   else (select cnpj from public.fiscal_empresas where left(cnpj, 8) = p_empregador order by cnpj limit 1) end;
    continue when v_cnpj is null;
    insert into public.fiscal_dividas (cnpj, orgao, categoria, detalhe, competencia, vencimento, principal, total,
                                       situacao, sensivel, fonte, data_base, origem)
    values (v_cnpj, 'FGTS', 'FGTS',
            case when r.resc then 'Depósito mensal e rescisório' else 'Depósito mensal' end
              || ' · ' || r.linhas || ' lançamento(s) em aberto no FGTS Digital (sem multa e juros)',
            left(r.comp, 4) || '-' || right(r.comp, 2),
            case when right(r.comp, 2) <> '13' then (to_date(r.comp || '01', 'YYYYMMDD') + interval '1 month' + interval '19 days')::date end,
            r.saldo, r.saldo,
            case when right(r.comp, 2) = '13' then 'vencido'
                 when (to_date(r.comp || '01', 'YYYYMMDD') + interval '1 month' + interval '19 days')::date >= current_date then 'a_vencer'
                 else 'vencido' end,
            true, 'FGTS Digital · ' || to_char(v_lido, 'DD/MM/YYYY'), v_lido, 'fgts_digital');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fgts_dividas_atualizar(text) from public, anon, authenticated;

create or replace function public.fgts_bruto_pendencias_gatilho()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.fgts_dividas_atualizar(new.empregador);
  return null;
end $$;
drop trigger if exists fgts_pendencias_dividas on public.fgts_bruto;
create trigger fgts_pendencias_dividas after insert or update on public.fgts_bruto
  for each row when (new.caminho = '/certidao/api/pendencias' and new.status = 200)
  execute function public.fgts_bruto_pendencias_gatilho();

-- ===== Funções para a tela (12/12/2026) =====
-- Pela visão, a trava de acesso linha a linha deixava fgts_pessoas_v com ~11 s para quem está logado
-- (o banco corta em 8 s). As funções conferem o acesso uma vez e leem fgts_bruto direto.
create or replace function public.fgts_pessoas_aberto()
returns table (empregador text, cpf text, nome text, vinculo_situacao text, admissao date, meses_em_aberto int,
               em_aberto numeric, depositado numeric, primeiro_em_aberto text, ultimo_em_aberto text, ultimo_deposito text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.esocial_pode_ver(auth.uid()) or public.notas_pode_ver(auth.uid())) then
    raise exception 'sem acesso' using errcode = '42501';
  end if;
  return query
  with v as materialized (
    select b.empregador, (b.resposta->>'id')::bigint as id, b.resposta->>'nmTrabalhador' as nome,
           lpad(b.resposta->>'nrCpfTrabalhador', 11, '0') as cpf, b.resposta->>'tpSituacao' as sit,
           (b.resposta->>'dtAdmissao')::date as adm
    from public.fgts_bruto b where b.caminho ~ '^/extrato/api/vinculos/[0-9]+$' and b.status = 200
  ), c as materialized (
    select b.empregador, substring(b.caminho from '/vinculos/([0-9]+)/')::bigint as vid,
           substring(b.caminho from '/competencias/([0-9]{6})/resumo$') as comp, b.resposta->>'situacao' as sit,
           (b.resposta->>'valorArrecadado')::numeric as arr, (b.resposta->>'valorDebitos')::numeric as deb
    from public.fgts_bruto b
    where b.caminho ~ '^/extrato/api/v2/empregadores/[0-9]+/vinculos/[0-9]+/competencias/[0-9]{6}/resumo$' and b.status = 200
  )
  select v.empregador, v.cpf, max(v.nome),
         case when bool_or(v.sit = 'ATIVO') then 'ATIVO' when bool_or(v.sit = 'AFASTADO') then 'AFASTADO' else max(v.sit) end,
         max(v.adm),
         (count(*) filter (where c.sit = 'IRREGULAR'))::int,
         coalesce(sum(c.deb) filter (where c.sit = 'IRREGULAR'), 0), coalesce(sum(c.arr), 0),
         min(c.comp) filter (where c.sit = 'IRREGULAR'), max(c.comp) filter (where c.sit = 'IRREGULAR'),
         max(c.comp) filter (where c.arr > 0)
  from v join c on c.empregador = v.empregador and c.vid = v.id
  group by v.empregador, v.cpf
  having count(*) filter (where c.sit = 'IRREGULAR') > 0
  order by 7 desc;
end $$;
revoke all on function public.fgts_pessoas_aberto() from public, anon;
grant execute on function public.fgts_pessoas_aberto() to authenticated;

create or replace function public.fgts_pessoa_meses(p_empregador text, p_cpf text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.esocial_pode_ver(auth.uid()) or public.notas_pode_ver(auth.uid())) then
    raise exception 'sem acesso' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('c', x.comp, 's', x.r->>'situacao', 'rem', (x.r->>'valorRemuneracao')::numeric,
           'dev', (x.r->>'valorDevido')::numeric, 'arr', (x.r->>'valorArrecadado')::numeric, 'deb', (x.r->>'valorDebitos')::numeric)
           order by x.comp), '[]')
    into r
  from (
    select substring(b.caminho from '/competencias/([0-9]{6})/resumo$') as comp, b.resposta as r
    from public.fgts_bruto b
    where b.empregador = p_empregador and b.status = 200
      and b.caminho ~ '^/extrato/api/v2/empregadores/[0-9]+/vinculos/[0-9]+/competencias/[0-9]{6}/resumo$'
      and substring(b.caminho from '/vinculos/([0-9]+)/')::bigint in (
        select (v.resposta->>'id')::bigint from public.fgts_bruto v
        where v.empregador = p_empregador and v.caminho ~ '^/extrato/api/vinculos/[0-9]+$' and v.status = 200
          and lpad(v.resposta->>'nrCpfTrabalhador', 11, '0') = p_cpf)
  ) x;
  return r;
end $$;
revoke all on function public.fgts_pessoa_meses(text, text) from public, anon;
grant execute on function public.fgts_pessoa_meses(text, text) to authenticated;
