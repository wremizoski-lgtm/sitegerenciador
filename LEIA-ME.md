# Modelo: site de visita + gerenciador de vendas

São páginas simples (HTML + JavaScript) ligadas ao Supabase. Não precisam de Node.js
para rodar, então funcionam na Vercel ou em hospedagem compartilhada (cPanel).

## 1. Banco (uma vez só)
1. Crie um projeto em supabase.com.
2. SQL Editor > cole todo o `banco.sql` > Run.
3. Authentication: desative o cadastro público de novos usuários ("Allow new users to sign up").

## 2. Configurar
Nos dois arquivos `config.js`, coloque a URL do projeto e a chave pública
(publishable/anon). Nunca use a chave secret/service_role.

## 3. Criar uma loja (repita para cada cliente)
1. Authentication > Users > Add user (e-mail e senha, marcando como confirmado).
2. SQL Editor, trocando os valores:

    insert into public.lojas (dono_id, slug, nome, whatsapp)
    select id, 'mercado-do-ze', 'Mercado do Zé', '5511999999999'
    from auth.users where email = 'ze@exemplo.com';

Cada loja tem 1 login, e cada login cuida de 1 loja.

## 4. Publicar
- `site-visita`: um endereço serve todas as lojas: `https://SEU-SITE/?loja=mercado-do-ze`
  Para um subdomínio por cliente, publique uma cópia da pasta em cada um,
  mudando `LOJA` no `config.js`.
- `site-gerenciador`: um endereço só (ex.: painel.awsuporte.com.br) para todos os lojistas.
- HostGator/cPanel: envie o conteúdo de cada pasta para a pasta do (sub)domínio. Ative o SSL.
- Vercel: um projeto para cada pasta (Framework: Other). Uso comercial exige o plano Pro.

## Como funciona a venda
Cliente finaliza > pedido fica "pendente" e abre o WhatsApp > você recebe o pagamento >
clica "Confirmar venda" > o estoque baixa. Os sites se atualizam a cada 30 segundos.

## Limites desta primeira versão
- Pedido pendente não reserva estoque.
- Não há pagamento on-line nem proteção contra pedidos falsos em massa.
- O relatório considera os 1000 pedidos mais recentes.
- Faça cópias de segurança do banco e confira os limites do plano gratuito do Supabase.

## Cadastro de clientes (atualização)
1. SQL Editor: rode `atualizacao-clientes.sql` uma vez.
2. Authentication > Sign In / Providers: LIGUE "Allow new users to sign up".
3. No provedor Email, desligue "Confirm email" para testar.
4. Em `site-visita/config.js`, `EXIGIR_CADASTRO: true` obriga o cadastro para comprar.
Ainda não há "esqueci minha senha".
