-- Rode este arquivo UMA vez no Supabase: SQL Editor > New query > Run

create table public.lojas (
  id uuid primary key default gen_random_uuid(),
  dono_id uuid not null unique references auth.users(id),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  nome text not null,
  whatsapp text not null default '',
  endereco text not null default '',
  descricao text not null default '',
  fotos text[] not null default '{}',
  videos text[] not null default '{}'
);

create table public.produtos (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  nome text not null check (length(trim(nome)) > 0),
  descricao text not null default '',
  valor numeric(10,2) not null check (valor >= 0),
  quantidade int not null default 0 check (quantidade >= 0),
  foto_url text not null default '',
  criado_em timestamptz not null default now()
);

create table public.opinioes (
  id uuid primary key default gen_random_uuid(),
  loja_id uuid not null references public.lojas(id) on delete cascade,
  autor text not null,
  texto text not null,
  nota int not null default 5 check (nota between 1 and 5),
  criado_em timestamptz not null default now()
);

create table public.pedidos (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  loja_id uuid not null references public.lojas(id) on delete cascade,
  cliente text not null default '',
  total numeric(12,2) not null default 0,
  status text not null default 'pendente' check (status in ('pendente','confirmado','cancelado')),
  criado_em timestamptz not null default now(),
  confirmado_em timestamptz
);

create table public.pedido_itens (
  id bigint generated always as identity primary key,
  pedido_id uuid not null references public.pedidos(id) on delete cascade,
  produto_id uuid references public.produtos(id) on delete set null,
  nome text not null,
  valor numeric(10,2) not null,
  quantidade int not null check (quantidade > 0)
);

create table public.historico_produtos (
  id bigint generated always as identity primary key,
  loja_id uuid not null references public.lojas(id) on delete cascade,
  produto_nome text not null,
  acao text not null,
  detalhes text not null default '',
  criado_em timestamptz not null default now()
);

-- Segurança: cada dono só mexe na própria loja
create function public.minha_loja(l uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from lojas where id = l and dono_id = auth.uid()) $$;

alter table public.lojas enable row level security;
alter table public.produtos enable row level security;
alter table public.opinioes enable row level security;
alter table public.pedidos enable row level security;
alter table public.pedido_itens enable row level security;
alter table public.historico_produtos enable row level security;

revoke all on public.lojas, public.produtos, public.opinioes, public.pedidos,
  public.pedido_itens, public.historico_produtos from anon, authenticated;

grant select (id, slug, nome, whatsapp, endereco, descricao, fotos, videos) on public.lojas to anon;
grant select on public.lojas to authenticated;
grant update (nome, whatsapp, endereco, descricao, fotos, videos) on public.lojas to authenticated;
grant select on public.produtos, public.opinioes to anon, authenticated;
grant insert, update, delete on public.produtos, public.opinioes to authenticated;
grant select on public.pedidos, public.pedido_itens, public.historico_produtos to authenticated;

create policy ver_lojas_publico on public.lojas for select to anon using (true);
create policy ver_minha on public.lojas for select to authenticated using (dono_id = auth.uid());
create policy editar_minha on public.lojas for update to authenticated using (dono_id = auth.uid()) with check (dono_id = auth.uid());
create policy ver_produtos on public.produtos for select using (true);
create policy gerir_produtos on public.produtos for all to authenticated using (minha_loja(loja_id)) with check (minha_loja(loja_id));
create policy ver_opinioes on public.opinioes for select using (true);
create policy gerir_opinioes on public.opinioes for all to authenticated using (minha_loja(loja_id)) with check (minha_loja(loja_id));
create policy ver_pedidos on public.pedidos for select to authenticated using (minha_loja(loja_id));
create policy ver_itens on public.pedido_itens for select to authenticated
  using (exists (select 1 from pedidos p where p.id = pedido_id and minha_loja(p.loja_id)));
create policy ver_historico on public.historico_produtos for select to authenticated using (minha_loja(loja_id));

-- Histórico automático de alterações de produtos
create function public.registrar_historico() returns trigger
language plpgsql security definer set search_path = public as $$
declare d text := '';
begin
  if tg_op = 'INSERT' then
    insert into historico_produtos(loja_id, produto_nome, acao, detalhes)
    values (new.loja_id, new.nome, 'cadastro', format('valor R$ %s, quantidade %s', new.valor, new.quantidade));
  elsif tg_op = 'UPDATE' then
    if new.nome <> old.nome then d := d || format('nome: %s → %s; ', old.nome, new.nome); end if;
    if new.valor <> old.valor then d := d || format('valor: %s → %s; ', old.valor, new.valor); end if;
    if new.quantidade <> old.quantidade then d := d || format('quantidade: %s → %s; ', old.quantidade, new.quantidade); end if;
    if new.descricao <> old.descricao then d := d || 'descrição alterada; '; end if;
    if new.foto_url <> old.foto_url then d := d || 'foto alterada; '; end if;
    if d <> '' then
      insert into historico_produtos(loja_id, produto_nome, acao, detalhes) values (new.loja_id, new.nome, 'alteração', d);
    end if;
  else
    if exists (select 1 from lojas where id = old.loja_id) then
      insert into historico_produtos(loja_id, produto_nome, acao) values (old.loja_id, old.nome, 'exclusão');
    end if;
  end if;
  return null;
end $$;
create trigger produtos_historico after insert or update or delete on public.produtos
for each row execute function public.registrar_historico();

-- Pedido feito pelo visitante. O preço vem do banco, nunca do navegador.
-- itens: [{"id":"uuid","quantidade":2}]
create function public.criar_pedido(p_loja uuid, p_cliente text, p_itens jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare ped pedidos; it record; pr produtos; soma numeric := 0;
begin
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) not between 1 and 50 then
    raise exception 'Carrinho inválido';
  end if;
  insert into pedidos(loja_id, cliente) values (p_loja, left(coalesce(p_cliente,''), 80)) returning * into ped;
  for it in select (e->>'id')::uuid as id, sum((e->>'quantidade')::int)::int as q
            from jsonb_array_elements(p_itens) e group by 1 loop
    select * into pr from produtos where id = it.id and loja_id = p_loja;
    if not found then raise exception 'Produto não encontrado'; end if;
    if it.q is null or it.q <= 0 then raise exception 'Quantidade inválida'; end if;
    if it.q > pr.quantidade then raise exception 'Estoque insuficiente de %', pr.nome; end if;
    insert into pedido_itens(pedido_id, produto_id, nome, valor, quantidade) values (ped.id, pr.id, pr.nome, pr.valor, it.q);
    soma := soma + pr.valor * it.q;
  end loop;
  update pedidos set total = soma where id = ped.id;
  return json_build_object('numero', ped.numero, 'total', soma,
    'itens', (select json_agg(json_build_object('nome', nome, 'valor', valor, 'quantidade', quantidade) order by id)
              from pedido_itens where pedido_id = ped.id));
end $$;

-- Confirmar baixa o estoque; cancelar uma venda confirmada devolve
create function public.mudar_pedido(p_pedido uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare ped pedidos; it record;
begin
  select * into ped from pedidos where id = p_pedido for update;
  if not found or not minha_loja(ped.loja_id) then raise exception 'Pedido não encontrado'; end if;
  if p_status = 'confirmado' and ped.status = 'pendente' then
    for it in select * from pedido_itens where pedido_id = ped.id loop
      update produtos set quantidade = quantidade - it.quantidade
       where id = it.produto_id and quantidade >= it.quantidade;
      if not found then raise exception 'Estoque insuficiente ou produto excluído: %', it.nome; end if;
    end loop;
    update pedidos set status = 'confirmado', confirmado_em = now() where id = ped.id;
  elsif p_status = 'cancelado' and ped.status in ('pendente','confirmado') then
    if ped.status = 'confirmado' then
      for it in select * from pedido_itens where pedido_id = ped.id loop
        update produtos set quantidade = quantidade + it.quantidade where id = it.produto_id;
      end loop;
    end if;
    update pedidos set status = 'cancelado' where id = ped.id;
  else
    raise exception 'Mudança não permitida';
  end if;
end $$;

revoke execute on function public.criar_pedido(uuid,text,jsonb), public.mudar_pedido(uuid,text) from public, anon, authenticated;
grant execute on function public.criar_pedido(uuid,text,jsonb) to anon, authenticated;
grant execute on function public.mudar_pedido(uuid,text) to authenticated;

-- Fotos (Storage): cada dono envia apenas para a pasta da própria loja
insert into storage.buckets (id, name, public) values ('imagens', 'imagens', true);
create policy enviar_imagens on storage.objects for insert to authenticated
  with check (bucket_id = 'imagens' and exists
    (select 1 from public.lojas l where l.dono_id = auth.uid() and l.id::text = split_part(name, '/', 1)));
