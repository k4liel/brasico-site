-- Cicchetti João Pessoa na escala (12/12/2026, pedido do dono: "criar uma escala agora para João Pessoa ... e
-- disponibilize essa escala para mim poder transferir algumas pessoas para lá"). Mesmo desenho do Ponta Negra
-- (supabase/escala_ponta_negra.sql): a casa ainda não tem ponto, então os setores entram como grupos fixos (aparecem
-- vazios e nunca são arquivados). Gente nova entra pelo painel "Sem ponto" (Pessoa nova ou Incluir, escolhendo a
-- casa); quem já está numa escala vai para lá pelo Organizar (arrastar o nome para um setor de João Pessoa).
-- Casa no código: lib/escala/casas.ts (cicchetti-joao-pessoa) e a ordem das abas em components/EscalaCasas.tsx.

insert into public.escala_grupos (nome, local, setor, fixo)
select 'Cicchetti João Pessoa · ' || v.setor, 'Cicchetti João Pessoa', v.setor, true
from (values ('Gerência'), ('Cozinha'), ('Salão'), ('Bar')) v(setor)
where not exists (select 1 from public.escala_grupos g where g.local = 'Cicchetti João Pessoa' and g.setor = v.setor);
update public.escala_grupos set fixo = true, arquivado_em = null
where local = 'Cicchetti João Pessoa' and setor in ('Gerência', 'Cozinha', 'Salão', 'Bar');

-- Ordem dos setores na casa: Gerência, Cozinha, Salão, Bar
insert into public.escala_setores_ordem (local, setor, posicao)
select 'Cicchetti João Pessoa', v.setor, v.p from (values ('Gerência', 1), ('Cozinha', 2), ('Salão', 3), ('Bar', 4)) v(setor, p)
on conflict do nothing;

-- 12/12/2026, com a primeira equipe (pedido do dono, planilha de vagas): setores Hostess, Vigias e Limpeza
-- e a ordem Gerência, Cozinha, Salão, Hostess, Bar, Vigias, Limpeza. As pessoas e os horários iniciais foram
-- lançados direto no banco (escala_extras, escala_membros, escala_planejada + histórico); nomes não vêm para o GitHub.
insert into public.escala_grupos (nome, local, setor, fixo)
select 'Cicchetti João Pessoa · ' || v.setor, 'Cicchetti João Pessoa', v.setor, true
from (values ('Hostess'), ('Vigias'), ('Limpeza')) v(setor)
where not exists (select 1 from public.escala_grupos g where g.local = 'Cicchetti João Pessoa' and g.setor = v.setor);

insert into public.escala_setores_ordem (local, setor, posicao)
select 'Cicchetti João Pessoa', v.setor, v.p
from (values ('Gerência', 1), ('Cozinha', 2), ('Salão', 3), ('Hostess', 4), ('Bar', 5), ('Vigias', 6), ('Limpeza', 7)) v(setor, p)
on conflict (local, setor) do update set posicao = excluded.posicao;
