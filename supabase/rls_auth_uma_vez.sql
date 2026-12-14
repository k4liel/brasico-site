-- Regras de acesso (RLS) mais rápidas (13/12/2026; aviso "auth_rls_initplan" do Supabase).
-- Onde a regra chama auth.uid() (ou auth.jwt/role/email) direto, o Postgres refaz a chamada em CADA linha lida.
-- Trocando por (select auth.uid()), ele calcula uma vez por consulta. O resultado é o mesmo; só fica mais leve.
-- Pode rodar de novo quando surgirem regras novas: só mexe nas que ainda chamam direto.
-- Regra nova: escreva já com (select auth.uid()).
do $$
declare
  r record;
  q text;
  c text;
  sql text;
  feitas int := 0;
  puladas text := '';
begin
  set local lock_timeout = '2s';
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname in ('public', 'storage')
      and (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~ '(?<!SELECT )auth\.(uid|jwt|role|email)\(\)'
  loop
    q := regexp_replace(r.qual, '(?<!SELECT )auth\.(uid|jwt|role|email)\(\)', '(SELECT auth.\1())', 'g');
    c := regexp_replace(r.with_check, '(?<!SELECT )auth\.(uid|jwt|role|email)\(\)', '(SELECT auth.\1())', 'g');
    sql := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if q is not null then sql := sql || format(' using (%s)', q); end if;
    if c is not null then sql := sql || format(' with check (%s)', c); end if;
    begin
      execute sql;
      feitas := feitas + 1;
    exception when others then
      puladas := puladas || format('%s.%s/%s (%s); ', r.schemaname, r.tablename, r.policyname, sqlerrm);
    end;
  end loop;
  raise notice 'regras reescritas: %, puladas: %', feitas, nullif(puladas, '');
end $$;
