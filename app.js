let loja, produtos = [], pedidos = [], publicacoes = [], promocoes = [];
const linkVideoOk = u => /^https:\/\/([a-z0-9-]+\.)?(youtube\.com|youtu\.be|instagram\.com)\//i.test(u);
const data = d => new Date(d).toLocaleString('pt-BR');
const dia = d => new Date(d).toLocaleDateString('en-CA'); // AAAA-MM-DD no horário local
const aviso = t => { $('#aviso').textContent = t; if (t) $('#aviso').scrollIntoView({block:'nearest'}); };
const linhas = t => t.split('\n').map(x => x.trim()).filter(Boolean);
async function tentar(fn) { try { aviso(''); await fn(); } catch (e) { aviso('Erro: ' + e.message); } }

async function iniciar() {
  const {data: {session}} = await banco.auth.getSession();
  $('#login').hidden = !!session; $('#painel').hidden = true;
  if (!session) return;
  const lojas = await pedir(banco.from('lojas').select('*').eq('dono_id', session.user.id));
  if (lojas.length !== 1) {
    const quem = `${session.user.email} (id ${session.user.id})`;
    await banco.auth.signOut();
    $('#login').hidden = false;
    throw new Error(lojas.length === 0
      ? `O usuário ${quem} não está ligado a nenhuma loja. Confira o dono_id da loja no Supabase.`
      : `O usuário ${quem} é dono de ${lojas.length} lojas. O gerenciador espera uma só por usuário.`);
  }
  loja = lojas[0];
  $('#painel').hidden = false;
  $('#titulo').textContent = loja.nome;
  const f = $('#fLoja').elements;
  for (const c of ['nome','whatsapp','endereco','descricao']) f[c].value = loja[c];
  f.videos.value = loja.videos.join('\n'); f.fotos.value = loja.fotos.join('\n');
  await atualizar();
}

async function atualizar() {
  // as consultas rodam juntas, o painel carrega mais rápido
  const [prod, ped, hist, opin, clientes, aval, pubs, promos] = await Promise.all([
    pedir(banco.from('produtos').select('*').eq('loja_id', loja.id).order('nome')),
    pedir(banco.from('pedidos').select('*, pedido_itens(*)').eq('loja_id', loja.id).order('criado_em', {ascending:false}).limit(1000)),
    pedir(banco.from('historico_produtos').select('*').eq('loja_id', loja.id).order('id', {ascending:false}).limit(100)),
    pedir(banco.from('opinioes').select('*').eq('loja_id', loja.id).order('criado_em', {ascending:false})),
    pedir(banco.from('clientes').select('*').eq('loja_id', loja.id).order('nome')),
    pedir(banco.from('avaliacoes').select('id,autor,nota,texto,oculta,criado_em,produtos(nome)').eq('loja_id', loja.id).order('criado_em', {ascending:false}).limit(200)),
    pedir(banco.from('publicacoes').select('*, produtos(nome)').eq('loja_id', loja.id).order('criado_em', {ascending:false}).limit(100)),
    pedir(banco.from('promocoes').select('*, produtos(nome,valor)').eq('loja_id', loja.id).order('inicio', {ascending:false}).limit(100))
  ]);
  produtos = prod; pedidos = ped; publicacoes = pubs; promocoes = promos;
  // produto da promoção (mantém a escolha atual)
  const selP = $('#selPromo'), atualP = selP.value;
  selP.innerHTML = '<option value="">Escolha o produto</option>' + produtos.map(p => `<option value="${esc(p.id)}">${esc(p.nome)} — ${reais(p.valor)}</option>`).join('');
  selP.value = atualP; precoAtualPromo();
  const t = Date.now();
  $('#listaPromocoes').innerHTML = promos.map(r => {
    const ini = new Date(r.inicio), fim = new Date(r.fim);
    const estado = fim <= t ? 'Encerrada' : ini > t ? 'Agendada' : 'No ar';
    const de = r.produtos ? Number(r.produtos.valor) : 0, pct = de ? Math.round((1 - Number(r.valor_promocional) / de) * 100) : 0;
    return `<div class="card linha">
      <span><strong>${esc(r.produtos ? r.produtos.nome : 'Produto excluído')}</strong> — ${esc(estado)}<br>
        valor da promoção ${reais(r.valor_promocional)}${de ? ` (preço normal hoje ${reais(de)}, ${pct}% de desconto)` : ''}<br>
        <small>${data(r.inicio)} até ${data(r.fim)}</small></span>
      <button class="perigo" data-excluir-promo="${esc(r.id)}" data-estado="${esc(estado)}">${estado === 'Encerrada' ? 'Excluir' : 'Encerrar'}</button></div>`;
  }).join('') || '<p>Nenhuma promoção ainda.</p>';
  // lista de produtos no formulário de publicação (mantém a escolha atual)
  const sel = $('#selProduto'), atual = sel.value;
  sel.innerHTML = '<option value="">Nenhum</option>' + produtos.map(p => `<option value="${esc(p.id)}">${esc(p.nome)}</option>`).join('');
  sel.value = atual;
  const agora = Date.now();
  $('#listaPublicacoes').innerHTML = pubs.map(p => {
    const no_ar = p.tipo === 'story' && new Date(p.expira_em) > agora;
    const estado = p.tipo === 'feed' ? 'Feed'
      : no_ar ? `Story no ar até ${data(p.expira_em)}${p.no_feed ? ' · depois fica no feed' : ''}`
      : `Story expirado${p.no_feed ? ' · continua no feed' : ''}`;
    return `<div class="card linha">
      <span style="display:flex;gap:10px;align-items:flex-start">
        ${urlOk(p.foto_url) ? `<img src="${esc(p.foto_url)}" alt="" style="width:64px;height:64px;object-fit:cover;border-radius:8px;flex:none">` : '<span style="font-size:2rem">🎬</span>'}
        <span><strong>${esc(estado)}</strong><br><small>${data(p.criado_em)}${p.produtos ? ' · ' + esc(p.produtos.nome) : ''}${p.video_url ? ' · com vídeo' : ''}</small>
        ${p.legenda ? '<br>' + esc(p.legenda) : ''}</span></span>
      <span><button class="sec" data-legenda="${esc(p.id)}">Editar legenda</button> <button class="perigo" data-excluir-pub="${esc(p.id)}">Excluir</button></span></div>`;
  }).join('') || '<p>Nenhuma publicação ainda.</p>';
  $('#listaAvaliacoes').innerHTML = aval.map(a => `<div class="card linha">
    <span>${'★'.repeat(a.nota)} <strong>${esc(a.autor)}</strong> sobre ${esc(a.produtos?.nome || 'produto')}${a.oculta ? ' <em>(oculta)</em>' : ''}<br>
    <small>${data(a.criado_em)}</small>${a.texto ? '<br>' + esc(a.texto) : ''}</span>
    <button class="${a.oculta ? 'sec' : 'perigo'}" data-moderar="${esc(a.id)}" data-oculta="${a.oculta ? '0' : '1'}">${a.oculta ? 'Mostrar' : 'Ocultar'}</button></div>`).join('') || '<p>Nenhuma avaliação ainda.</p>';
  $('#tClientes').innerHTML = '<tr><th>Nome</th><th>Telefone</th><th>E-mail</th><th>Endereço</th></tr>' +
    clientes.map(c => `<tr>${[c.nome, c.telefone, c.email, c.endereco].map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('');
  listar();
  $('#pedidos').innerHTML = pedidos.map(p => `<div class="card">
    <strong>Pedido nº ${Number(p.numero)} — ${esc(p.status)}</strong><br><small>${data(p.criado_em)} ${esc(p.cliente)}</small>
    <ul>${p.pedido_itens.map(i => `<li>${Number(i.quantidade)}× ${esc(i.nome)} — ${reais(i.valor * i.quantidade)}</li>`).join('')}</ul>
    <div class="linha"><strong>${reais(p.total)}</strong><span>
    ${p.status === 'pendente' ? `<button data-confirmar="${esc(p.id)}">Confirmar venda</button>` : ''}
    ${p.status !== 'cancelado' ? `<button class="perigo" data-cancelar="${esc(p.id)}">Cancelar</button>` : ''}</span></div></div>`).join('') || '<p>Nenhum pedido ainda.</p>';
  $('#historico').innerHTML = '<tr><th>Quando</th><th>Produto</th><th>Ação</th><th>Detalhes</th></tr>' +
    hist.map(h => `<tr><td>${data(h.criado_em)}</td><td>${esc(h.produto_nome)}</td><td>${esc(h.acao)}</td><td>${esc(h.detalhes)}</td></tr>`).join('');
  $('#listaOpinioes').innerHTML = opin.map(o => `<div class="card linha"><span>${'★'.repeat(o.nota)} ${esc(o.autor)}: ${esc(o.texto)}</span><button class="perigo" data-opiniao="${esc(o.id)}">Excluir</button></div>`).join('');
  relatorio();
}

function listar() {
  const t = $('#busca').value.toLowerCase();
  $('#lista').innerHTML = produtos.filter(p => p.nome.toLowerCase().includes(t)).map(p => `<div class="card linha">
    <span><strong>${esc(p.nome)}</strong><br>${reais(p.valor)} · ${Number(p.quantidade)} em estoque<br><small>${esc(p.descricao)}</small></span>
    <span><button class="sec" data-promocao="${esc(p.id)}">Criar promoção</button> <button class="sec" data-publicar="${esc(p.id)}">Publicar sobre este</button> <button class="sec" data-editar="${esc(p.id)}">Editar</button> <button class="perigo" data-excluir="${esc(p.id)}">Excluir</button></span></div>`).join('') || '<p>Nenhum produto encontrado.</p>';
}

function relatorio() {
  const de = $('#de').value, ate = $('#ate').value;
  const v = pedidos.filter(p => p.status === 'confirmado' && (!de || dia(p.confirmado_em) >= de) && (!ate || dia(p.confirmado_em) <= ate));
  const total = v.reduce((s, p) => s + Number(p.total), 0), itens = {};
  v.forEach(p => p.pedido_itens.forEach(i => itens[i.nome] = (itens[i.nome] || 0) + i.quantidade));
  $('#resumo').innerHTML = `<strong>${v.length} venda(s) · ${reais(total)}</strong><ul>${
    Object.entries(itens).sort((a, b) => b[1] - a[1]).map(([n, q]) => `<li>${esc(n)}: ${q} un.</li>`).join('')}</ul>`;
}

// Fotos de celular são grandes: reduz para no máximo 1280 px antes de enviar (economiza espaço e deixa o site rápido)
async function reduzirImagem(arquivo, lado = 1280) {
  if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type)) return arquivo;
  try {
    const img = await createImageBitmap(arquivo);
    const k = Math.min(1, lado / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // PNG com fundo transparente
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
    return blob && blob.size < arquivo.size ? blob : arquivo;
  } catch { return arquivo; }
}

async function enviarFoto(original) {
  const arquivo = await reduzirImagem(original);
  const ext = arquivo === original ? original.name.split('.').pop().replace(/\W/g, '') : 'jpg';
  const caminho = `${loja.id}/${crypto.randomUUID()}.${ext}`;
  await pedir(banco.storage.from('imagens').upload(caminho, arquivo, {contentType: arquivo.type || undefined, cacheControl: '31536000'}));
  return banco.storage.from('imagens').getPublicUrl(caminho).data.publicUrl;
}

// fotos extras do produto que está sendo editado (a capa fica em foto_url)
let galeria = [];
function mostrarGaleria() {
  $('#galeriaAtual').innerHTML = galeria.map((u, i) => `<span style="display:inline-block;position:relative;margin:0 8px 8px 0">
    <img src="${esc(u)}" alt="Foto ${i + 1}" style="width:64px;height:64px;object-fit:cover;border-radius:6px;display:block">
    <button type="button" class="perigo" data-tirar="${i}" aria-label="Remover foto ${i + 1}" style="position:absolute;top:-6px;right:-6px;padding:0 6px;border-radius:99px">×</button></span>`).join('');
}

// evita envio duplicado
function aoEnviar(form, fn) {
  $(form).onsubmit = async e => {
    e.preventDefault();
    const botao = e.submitter; if (botao) botao.disabled = true;
    await tentar(() => fn(e.target, e.target.elements));
    if (botao) botao.disabled = false;
  };
}

aoEnviar('#login', async (form, f) => {
  await pedir(banco.auth.signInWithPassword({email: f.email.value, password: f.senha.value}));
  form.reset(); await iniciar();
});

aoEnviar('#fProduto', async (form, f) => {
  const novas = [...f.galeria.files];
  if (galeria.length + novas.length > 4) throw new Error('A galeria aceita até 4 fotos extras. Remova alguma antes de enviar mais.');
  const p = {nome: f.nome.value.trim(), descricao: f.descricao.value.trim(), descricao_completa: f.descricao_completa.value.trim(),
    valor: Number(f.valor.value), quantidade: Number(f.quantidade.value)};
  if (f.foto.files[0]) p.foto_url = await enviarFoto(f.foto.files[0]);
  const extras = [];
  for (const a of novas) extras.push(await enviarFoto(a));
  p.fotos = [...galeria, ...extras];
  const id = f.namedItem('id').value;
  await pedir(id ? banco.from('produtos').update(p).eq('id', id) : banco.from('produtos').insert({...p, loja_id: loja.id}));
  form.reset(); await atualizar(); aviso('Produto salvo.');
});
$('#fProduto').onreset = e => {
  e.target.elements.namedItem('id').value = ''; $('#tituloForm').textContent = 'Cadastrar produto';
  galeria = []; mostrarGaleria();
};

aoEnviar('#fLoja', async (form, f) => {
  const d = {nome: f.nome.value.trim(), whatsapp: f.whatsapp.value.replace(/\D/g, ''), endereco: f.endereco.value.trim(),
    descricao: f.descricao.value.trim(), videos: linhas(f.videos.value), fotos: linhas(f.fotos.value)};
  if (f.novaFoto.files[0]) d.fotos.push(await enviarFoto(f.novaFoto.files[0]));
  await pedir(banco.from('lojas').update(d).eq('id', loja.id));
  f.novaFoto.value = ''; await iniciar(); aviso('Dados salvos.');
});

aoEnviar('#fOpiniao', async (form, f) => {
  await pedir(banco.from('opinioes').insert({loja_id: loja.id, autor: f.autor.value, texto: f.texto.value, nota: Number(f.nota.value)}));
  form.reset(); await atualizar();
});

// ---------- Publicações (feed e stories) ----------
const mostrarNoFeed = () => { $('#rotuloNoFeed').hidden = $('#fPublicacao').elements.tipo.value !== 'story'; };
$('#fPublicacao').elements.tipo.onchange = mostrarNoFeed;

aoEnviar('#fPublicacao', async (form, f) => {
  const video = f.video.value.trim(), foto = f.foto.files[0];
  if (!foto && !video) throw new Error('Envie uma foto ou cole um link de vídeo.');
  if (video && !linkVideoOk(video)) throw new Error('O vídeo precisa ser um link https do YouTube ou do Instagram.');
  const story = f.tipo.value === 'story';
  const d = {loja_id: loja.id, tipo: f.tipo.value, legenda: f.legenda.value.trim(), video_url: video,
    produto_id: f.produto_id.value || null, no_feed: story && f.no_feed.checked};
  if (foto) d.foto_url = await enviarFoto(foto);
  await pedir(banco.from('publicacoes').insert(d));
  form.reset(); mostrarNoFeed(); await atualizar(); aviso(story ? 'Story publicado. Ele fica no ar por 24 horas.' : 'Publicado no feed.');
});

// ---------- Promoções ----------
function precoAtualPromo() {
  const p = produtos.find(x => x.id === $('#selPromo').value);
  $('#precoAtualPromo').textContent = p ? `Preço normal agora: ${reais(p.valor)}. É esse valor que aparece como "de" na vitrine.` : 'O preço normal do produto é usado como "de".';
}
$('#selPromo').onchange = precoAtualPromo;

aoEnviar('#fPromocao', async (form, f) => {
  const produto = produtos.find(p => p.id === f.produto_id.value);
  if (!produto) throw new Error('Escolha o produto.');
  const valor = Number(f.valor.value);
  if (!(valor > 0) || valor >= Number(produto.valor)) throw new Error(`O valor da promoção precisa ser menor que o preço atual (${reais(produto.valor)}).`);
  if (!f.fim.value) throw new Error('Informe até quando vale a promoção.');
  const inicio = f.inicio.value ? new Date(f.inicio.value) : new Date(), fim = new Date(f.fim.value);
  if (fim <= inicio) throw new Error('O fim da promoção precisa ser depois do início.');
  if (fim <= new Date()) throw new Error('O fim da promoção precisa estar no futuro.');
  await pedir(banco.from('promocoes').insert({loja_id: loja.id, produto_id: produto.id, valor_promocional: valor,
    inicio: inicio.toISOString(), fim: fim.toISOString()}));
  form.reset(); await atualizar(); aviso('Promoção criada.');
});

function mostrarAba(nome) {
  for (const s of ['estoque','publicacoes','promocoes','vendas','relatorio','clientes','avaliacoes','loja']) $('#' + s).hidden = s !== nome;
  document.querySelectorAll('[data-aba]').forEach(x => x.className = x.dataset.aba === nome ? '' : 'sec');
  tentar(atualizar);
}

document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset;
  if (d.aba) mostrarAba(d.aba);
  if (d.publicar) { mostrarAba('publicacoes'); $('#selProduto').value = d.publicar; $('#fPublicacao').scrollIntoView(); }
  if (d.promocao) { mostrarAba('promocoes'); $('#selPromo').value = d.promocao; precoAtualPromo(); $('#fPromocao').scrollIntoView(); }
  if (d.excluirPromo && confirm(d.estado === 'Encerrada' ? 'Excluir esta promoção do histórico?' : 'Encerrar esta promoção agora? O produto volta ao preço normal.'))
    tentar(async () => { await pedir(banco.from('promocoes').delete().eq('id', d.excluirPromo)); await atualizar(); });
  if (d.legenda) {
    const p = publicacoes.find(x => x.id === d.legenda);
    const nova = p && prompt('Editar legenda (até 500 caracteres):', p.legenda);
    if (nova !== null && nova !== false && p) tentar(async () => { await pedir(banco.from('publicacoes').update({legenda: nova.trim().slice(0, 500)}).eq('id', p.id)); await atualizar(); });
  }
  if (d.excluirPub && confirm('Excluir esta publicação?')) tentar(async () => { await pedir(banco.from('publicacoes').delete().eq('id', d.excluirPub)); await atualizar(); });
  if (b.id === 'sair') tentar(async () => { await banco.auth.signOut(); location.reload(); });
  if (d.editar) {
    const p = produtos.find(x => x.id === d.editar), f = $('#fProduto').elements;
    $('#fProduto').reset();
    f.namedItem('id').value = p.id;
    for (const c of ['nome','descricao','descricao_completa','valor','quantidade']) f[c].value = p[c] ?? '';
    galeria = [...(p.fotos || [])]; mostrarGaleria();
    $('#tituloForm').textContent = 'Editar produto'; $('#tituloForm').scrollIntoView();
  }
  if (d.tirar !== undefined) { galeria.splice(Number(d.tirar), 1); mostrarGaleria(); }
  if (d.moderar) tentar(async () => { await pedir(banco.rpc('moderar_avaliacao', {p_id: d.moderar, p_oculta: d.oculta === '1'})); await atualizar(); });
  if (d.excluir && confirm('Excluir este produto?')) tentar(async () => { await pedir(banco.from('produtos').delete().eq('id', d.excluir)); await atualizar(); });
  if (d.opiniao && confirm('Excluir esta opinião?')) tentar(async () => { await pedir(banco.from('opinioes').delete().eq('id', d.opiniao)); await atualizar(); });
  const pedido = d.confirmar || d.cancelar;
  if (pedido && confirm(d.confirmar ? 'Confirmar a venda e baixar o estoque?' : 'Cancelar este pedido?'))
    tentar(async () => { b.disabled = true; try { await pedir(banco.rpc('mudar_pedido', {p_pedido: pedido, p_status: d.confirmar ? 'confirmado' : 'cancelado'})); } finally { b.disabled = false; } await atualizar(); });
});
$('#busca').oninput = listar;
$('#de').onchange = $('#ate').onchange = relatorio;
// pedidos novos aparecem sozinhos
setInterval(() => !document.hidden && loja && !$('#painel').hidden && atualizar().catch(() => {}), 30000);
tentar(iniciar);
