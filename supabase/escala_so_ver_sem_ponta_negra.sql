-- Escala só para ver sem o Cicchetti Ponta Negra (07/12/2026, pedido do dono: os logins do RH — Cristina, Manuelle e
-- DiversaRH — veem todas as casas, menos Ponta Negra, "porque é outra empresa"; só esses três).
-- operacao_pessoas.escala_locais_bloqueados = casas (local de escala_grupos) que a pessoa "só ver" não enxerga.
-- escala_grupos_do tira essas casas; escala_dados, o ponto, os emprestados e as abas da tela saem todos dali.
alter table public.operacao_pessoas add column if not exists escala_locais_bloqueados text[] not null default '{}';

create or replace function public.escala_grupos_do(p_user uuid)
returns uuid[] language sql stable security definer set search_path = public as $$
  select case
    when public.rhid_pode_ver(p_user)
      then (select coalesce(array_agg(id), '{}') from public.escala_grupos where arquivado_em is null)
    when public.escala_so_ver(p_user)
      then (select coalesce(array_agg(g.id), '{}') from public.escala_grupos g
            where g.arquivado_em is null
              and not exists (select 1 from public.operacao_pessoas o
                              where o.user_id = p_user and o.ativo and o.escala_so_ver
                                and g.local = any(o.escala_locais_bloqueados)))
    else (select coalesce(array_agg(distinct g.id), '{}') from public.escala_grupos g
          join public.operacao_pessoas o on o.user_id = p_user and o.ativo
          where g.arquivado_em is null
            and (exists (select 1 from public.escala_lideres l where l.pessoa_id = o.id and l.grupo_id = g.id and l.arquivado_em is null)
              or exists (select 1 from public.escala_lideres_locais ll where ll.pessoa_id = o.id and ll.local = g.local and ll.arquivado_em is null)))
  end
$$;

-- Os três logins do RH (usuários cristina, manuelle e diversarh)
update public.operacao_pessoas
   set escala_locais_bloqueados = array['Cicchetti Ponta Negra']
 where escala_so_ver
   and split_part(coalesce(email, ''), '@', 1) in ('cristina', 'manuelle', 'diversarh');
