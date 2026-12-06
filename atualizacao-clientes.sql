-- Rode UMA vez no SQL Editor, depois do banco.sql. Não apaga nada.
begin;
create table public.clientes (
  loja_id uuid not null references public.lojas(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (length(trim(nome)) between 2 and 80),
  telefone text not null check (telefone ~ '^[0-9]{10,13}$'),
  email text not null default '',
  endereco text not null default '' check (length(endereco) <= 200),
  criado_em timestamptz not null default now(),
  primary key (loja_id, user_id)
);
alter table public.clientes enable row level security;
revoke all on public.clientes from anon, authenticated;
grant select, delete on public.clientes to authenticated;
grant insert (loja_id, nome, telefone, endereco) on public.clientes to authenticated;
grant update (nome, telefone, endereco) on public.clientes to authenticated;
-- o cliente vê os próprios dados; o dono vê os clientes da loja dele
create policy ver_cliente on public.clientes for select to authenticated using (user_id = auth.uid() or minha_loja(loja_id));
create policy criar_cliente on public.clientes for insert to authenticated with check (user_id = auth.uid());
create policy editar_cliente on public.clientes for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy excluir_cliente on public.clientes for delete to authenticated using (user_id = auth.uid());

-- o e-mail vem do login, não do que foi digitado
create function public.email_cliente() returns trigger language plpgsql security definer set search_path = public as $$
begin
  select coalesce(u.email, '') into new.email from auth.users u where u.id = new.user_id;
  return new;
end $$;
create trigger clientes_email before insert on public.clientes for each row execute function public.email_cliente();

-- pedido de cliente logado leva o nome e o telefone do cadastro
create function public.identificar_pedido() returns trigger language plpgsql security definer set search_path = public as $$
declare c clientes;
begin
  select * into c from clientes where loja_id = new.loja_id and user_id = auth.uid();
  if found then new.cliente := c.nome || ' - ' || c.telefone; end if;
  return new;
end $$;
create trigger pedidos_cliente before insert on public.pedidos for each row execute function public.identificar_pedido();
commit;
