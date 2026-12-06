const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reais = v => Number(v).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
const urlOk = u => /^https:\/\//i.test(u || '');
const banco = supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
// Devolve os dados ou lança o erro do banco
async function pedir(consulta) { const {data, error} = await consulta; if (error) throw error; return data; }
