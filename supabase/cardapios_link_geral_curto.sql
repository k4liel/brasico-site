-- Endereço curto do link geral: menus.brasico.com.br (13/12/2026, pedido do dono: "um short link, sem Vercel nem
-- Brasico ... fica só esse link novo, o outro a gente pode desativar"). O domínio aponta para o site na Vercel
-- (CNAME na Hostinger) e o middleware reescreve "/" para /menus/todas-as-casas (lib/menusLink.ts).
-- O link geral passa a ter código fixo; "gerar" agora só liga esse código e desliga os outros (o endereço é
-- sempre o mesmo, então não existe mais "gerar link novo").

insert into public.cardapios_link_geral (slug, nome, ativo) values ('todas-as-casas', 'Todas as casas', true)
on conflict (slug) do update set ativo = true;

create or replace function public.cardapios_geral_gerar(p_nome text default null)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.cardapios_geral_pode() then
    raise exception 'Sem permissão para mudar o link geral dos menus.' using errcode = '42501';
  end if;
  update public.cardapios_link_geral set ativo = false where ativo and slug <> 'todas-as-casas';
  insert into public.cardapios_link_geral (slug, nome, ativo)
  values ('todas-as-casas', coalesce(nullif(trim(p_nome), ''), 'Todas as casas'), true)
  on conflict (slug) do update set ativo = true;
  insert into public.cardapios_link_geral_historico (acao, detalhe) values ('endereco_curto', '{}'::jsonb);
  return 'todas-as-casas';
end $$;
revoke execute on function public.cardapios_geral_gerar(text) from public, anon;
grant execute on function public.cardapios_geral_gerar(text) to authenticated;

-- depois que menus.brasico.com.br funcionou, o link antigo foi desligado:
-- update public.cardapios_link_geral set ativo = false where slug <> 'todas-as-casas';
