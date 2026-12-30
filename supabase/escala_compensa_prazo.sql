-- Prazo da folga do feriado pela cidade de quem trabalhou. Rode depois de supabase/feriados.sql.
-- Antes: select * from ponto_de_volta.guardar('antes-prazo-compensa', 'prazo da compensa por cidade');
alter table public.escala_compensas add column if not exists vale_de date;
comment on column public.escala_compensas.vale_de is 'Desde quando a folga vale; vazio = 30 dias antes do feriado';

-- Os mesmos prazos de lib/escala/convencoes.ts: mude os dois juntos.
-- João Pessoa (2507507): dentro do mês do feriado. As outras: 30 dias antes a 60 depois (em Natal, 60 é prazo da casa).
create or replace function public.escala_compensa_prazo(p_local text, p_dia date, out de date, out ate date)
language sql stable security definer set search_path to 'public' as $$
  select case when l.ibge = '2507507' then date_trunc('month', p_dia)::date else p_dia - 30 end,
         case when l.ibge = '2507507' then (date_trunc('month', p_dia) + interval '1 month - 1 day')::date else p_dia + 60 end
  from (select coalesce(
    (select u.municipio_ibge from public.unidades u where u.id = public.unidade_de('escala_local', p_local)),
    (select m.municipio_ibge from public.escala_local_municipio m where m.local = p_local)) ibge) l
$$;
revoke execute on function public.escala_compensa_prazo(text, date) from public, anon, authenticated;

-- Troca só estes trechos nas funções que estão no banco, e para se o texto mudou
do $$
declare
  v text; v_novo text; r record;
begin
  for r in select * from (values
    ('public.escala_compensa_feriado(bigint,bigint,date,boolean)',
     'origem, feriado, vence_em, situacao', 'origem, feriado, vale_de, vence_em, situacao'),
    ('public.escala_compensa_feriado(bigint,bigint,date,boolean)',
     'p_feriado, p_feriado + 60,',
     'p_feriado, (select de from public.escala_compensa_prazo(v_local, p_feriado)), (select ate from public.escala_compensa_prazo(v_local, p_feriado)),'),
    ('public.escala_compensa_feriado(bigint,bigint,date,boolean)',
     'do update set', 'do update set vale_de = excluded.vale_de, vence_em = excluded.vence_em,'),
    ('public.escala_compensa_adicionar(bigint,bigint,date,text)',
     'origem, feriado, vence_em, situacao', 'origem, feriado, vale_de, vence_em, situacao'),
    ('public.escala_compensa_adicionar(bigint,bigint,date,text)',
     'p_dia, p_dia + 60,',
     'p_dia, (select de from public.escala_compensa_prazo(public.escala_local_do_dia(p_cliente, p_pessoa, p_dia), p_dia)), (select ate from public.escala_compensa_prazo(public.escala_local_do_dia(p_cliente, p_pessoa, p_dia), p_dia)),'),
    ('public.escala_gravar(jsonb)',
     'c.feriado <= v_dia + 30', 'v_dia >= coalesce(c.vale_de, c.feriado - 30)'),
    ('public.escala_gravar(jsonb)',
     '(ou o feriado é mais de 30 dias depois de %)', '(ou a folga desse feriado ainda não vale em %)'),
    ('public.escala_compensas_dados()',
     '''vence_em'', c.vence_em,', '''vale_de'', c.vale_de, ''vence_em'', c.vence_em,')
  ) t(funcao, de, para) loop
    v := pg_get_functiondef(r.funcao::regprocedure);
    v_novo := replace(v, r.de, r.para);
    if v_novo = v then raise exception '% mudou: confira o trecho "%".', r.funcao, r.de; end if;
    execute v_novo;
  end loop;
end $$;
