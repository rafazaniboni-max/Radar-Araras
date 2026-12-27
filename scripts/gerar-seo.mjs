/** Gera HTML público a partir da mesma base oficial usada pela interface. Sem requisições de rede. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {conteudoCidadao} from './conteudo-cidadao.mjs';
import {galeriaPresidentes} from './galeria-presidentes.mjs';
import {analises, publicacao, destaques, materia, criterios, cruzarSessoes, temasDoLocal} from './leituras.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argumento = process.argv.indexOf('--dist');
const dist = path.resolve(argumento >= 0 ? process.argv[argumento + 1] : path.join(raiz, 'dist'));
if (dist !== path.join(raiz,'dist') && !dist.startsWith(path.join(raiz,'.build') + path.sep)) throw Error('Destino fora do projeto.');
const config = JSON.parse(fs.readFileSync(path.join(raiz,'config/seo.json'),'utf8'));
const previaFala = process.argv.includes('--previa-fala');
if (previaFala && dist === path.join(raiz, 'dist')) throw Error('A prévia do Fala, Araras! deve ficar em .build.');
const falaPublico = config.falaAraras === true;
const validarFala = config.falaAraras === 'validacao';
const falaHabilitado = falaPublico || validarFala || previaFala;
const mostrarMuralFala = falaPublico || previaFala;
const lerTemplate = nome => fs.readFileSync(path.join(raiz,'templates',nome),'utf8');
const origem = config.origem;
if (origem !== 'https://radarararas.com.br') throw Error('Domínio público inesperado.');
const ler = nome => fs.readFileSync(path.join(dist,nome),'utf8');
const gravar = (nome, conteudo) => { const alvo = path.resolve(dist,nome); if (!alvo.startsWith(dist+path.sep)) throw Error('Caminho inválido.'); fs.mkdirSync(path.dirname(alvo),{recursive:true}); fs.writeFileSync(alvo,conteudo); };
const hash = texto => createHash('sha256').update(texto).digest('hex');
const escapar = valor => String(valor ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const slug = texto => String(texto).normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const jsonSeguro = valor => JSON.stringify(valor).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
const anterior = fs.existsSync(path.join(dist,'seo-manifest.json')) ? JSON.parse(ler('seo-manifest.json')) : null;
const relatorio = JSON.parse(ler('atualizacao.json'));
if (relatorio.aprovado !== true) throw Error('SEO exige uma base aprovada.');
const revisao = ler('index.html').match(/data-coleta="([a-f0-9]{20})"/)?.[1];
if (!revisao) throw Error('A base não tem revisão.');
const territorio = JSON.parse(ler('territorio.json'));
const historicoCompleto = JSON.parse(ler('historico-documentos.json'));
const imagens = fs.existsSync(path.join(dist,'imagens.json')) ? JSON.parse(ler('imagens.json')) : null;
const favicon = JSON.parse(ler('favicon.json'));
const revisaoFavicon = favicon.mestreSha256.slice(0,12);
const fakePanel = { addEventListener() {}, querySelector() {return null;} };
const contexto = vm.createContext({console,Intl,URL,URLSearchParams,document:{
  addEventListener() {},
  querySelector(s) { return s === '#painel' ? fakePanel : {getBoundingClientRect(){return {height:90};}}; },
  documentElement:{dataset:{coleta:revisao},style:{setProperty(){}}}
},ResizeObserver:class{observe(){}}, setInterval(){},clearInterval(){}});
for (const nome of ['legislativo','auditoria-presencas','financas','pagamentos','propostas','historico-documentos','territorio-resumo','radar']) vm.runInContext(ler(nome+'.js'),contexto,{filename:nome+'.js'});
const aplicativo = ler('app.js').split("panel.addEventListener('click', event => {")[0];
vm.runInContext(aplicativo,contexto,{filename:'app.js'});
const executar = expressao => vm.runInContext(expressao,contexto);
contexto.statusFinanceiroSEO = fs.existsSync(path.join(dist,'status-financeiro.json')) ? JSON.parse(ler('status-financeiro.json')) : null;
const pessoas = executar('people.map(p => ({...p,nomePublico:publicName(p),chave:personKey(p)}))');
const sessoes = executar('sessions');
const grupos = contexto.ARARAS_PROPOSTAS.grupos;
const fim = contexto.ARARAS_PROPOSTAS.fim;
const pagamentos = contexto.ARARAS_PAGAMENTOS;
const n = valor => new Intl.NumberFormat('pt-BR').format(valor);
const data = valor => new Intl.DateTimeFormat('pt-BR',{dateStyle:'long',timeZone:'UTC'}).format(new Date(valor+'T12:00:00Z'));
const fontePropostas = 'https://araras.siscam.com.br/index/74/8';
const fonteSessoes = 'https://araras.siscam.com.br/sessoes';
const fonteBetha = 'https://transparencia.betha.cloud/#/3EqrsBn0TZZ9CBAkiNBwSw==/dados-abertos';
const oficial = (texto,fonte) => `<a href="${escapar(fonte)}" target="_blank" rel="noopener">${escapar(texto)}</a>`;
const periodo = `<p class="section-note" data-periodo-coleta>Dados de ${oficial(data('2025-01-01'),fontePropostas)} a ${oficial(data(fim),fontePropostas)}. <a href="/fontes/">Fontes, critérios e limites da coleta</a>.</p>`;
const paginas = [];
const rotas = {};
function adicionar(url,titulo,descricao,corpo,opcoes={}) {
  if (paginas.some(p=>p.url===url)) throw Error('URL duplicada: '+url);
  const pagina = {url,titulo,descricao,corpo,...opcoes};
  paginas.push(pagina);
  for (const rota of opcoes.rotas || []) rotas[rota] = url;
  return pagina;
}
const mapaPessoas = new Map(pessoas.map(p=>[String(p.id),p]));
const perfilUrl = p => `/vereadores/${slug(p.nomePublico)}-${p.id || 'registros'}/`;
const grupoUrl = grupo => `/propostas/${{melhorias:'pedidos-de-melhoria',perguntas:'perguntas-e-cobrancas',homenagens:'homenagens',leis:'propostas-de-lei',outros:'outros'}[grupo]}/`;
function paginacao(base,pagina,total) {
  const url = i => i===1 ? base : `${base}pagina/${i}/`;
  return total>1 ? `<nav class="seo-paginacao" aria-label="Paginação">${pagina>1?`<a rel="prev" href="${url(pagina-1)}">Página anterior</a>`:''}<span>Página ${pagina} de ${total}</span>${pagina<total?`<a rel="next" href="${url(pagina+1)}">Próxima página</a>`:''}</nav>` : '';
}
function listarPropostas(lista,base,titulo,descricao,cabecalho,opcoes={}) {
  const total = Math.max(1,Math.ceil(lista.length/40));
  for (let i=1;i<=total;i++) {
    const url = i===1?base:`${base}pagina/${i}/`;
    const lote = lista.slice((i-1)*40,i*40);
    contexto.loteSEO = lote;
    const linhas = executar('loteSEO.map(pedidoNoRadar).join("")');
    const datas = lote.map(p => p.data).sort();
    const faixa = i > 1 ? (datas[0] === datas.at(-1) ? 'em ' + data(datas[0]) :
      'de ' + data(datas[0]) + ' a ' + data(datas.at(-1))) : '';
    const abertura = i === 1 ? cabecalho + conteudo.resumoPropostas(lista) :
      `<a class="back" href="${base}">Resumo e documentos mais recentes</a><header class="page-intro">
        <h1>${escapar(titulo)} — página ${i}</h1>
        <p>Registros ${faixa}. <a href="/fontes/">Critérios de classificação</a>.</p></header>`;
    const corpo = `${abertura}${paginacao(base,i,total)}<ul class="radar-pedidos">${linhas}</ul>${paginacao(base,i,total)}`;
    adicionar(url,`${titulo}${i>1?` — página ${i}`:''} | Radar Araras`,`${descricao}${i>1?` Página ${i}, com registros ${faixa}.`:''}`,corpo,{...opcoes,noindex:!lista.length || opcoes.noindex,rotas:i===1?opcoes.rotas:[]});
  }
}
const galeriaDados = fs.existsSync(path.join(dist, 'galeria-pagamentos.json')) ? JSON.parse(ler('galeria-pagamentos.json')) : null;
const categoriasPresidencias = fs.existsSync(path.join(dist, 'galeria-categorias.json'))
  ? JSON.parse(ler('galeria-categorias.json')) : null;
const conteudo = conteudoCidadao({territorio,pessoas,sessoes,pagamentos,galeriaDados,auditoria:contexto.ARARAS_AUDITORIA_PRESENCAS,
  grupos,fim,escapar,oficial,data,n,perfilUrl,fontePropostas,fonteBetha,fonteSessoes});
contexto.pedidosSEO = territorio.pedidos;
contexto.repetidosSEO = territorio.repetidos;
contexto.cartoesRepetidosSEO = executar('listaDeRepeticoes(repetidosSEO, new Map(pedidosSEO.map(p => [p.id,p])))');
const galeria = galeriaDados
  ? galeriaPresidentes(galeriaDados, {
      oficial, data, moeda: valor => new Intl.NumberFormat('pt-BR', {style:'currency',currency:'BRL'}).format(valor / 100),
      existeArquivo: caminho => fs.existsSync(path.join(dist, caminho)), categoriasPresidencias
    }) : {html:'', detalhes:[]};
contexto.galeriaSEO = galeria.html;
const pendenciasPagamentos = executar('avisoPendenciasPagamentos()');
contexto.muralSEO = mostrarMuralFala ? lerTemplate('fala-mural.html') : '';
contexto.analisesSEO = destaques(escapar,true);
adicionar('/','Radar Araras | Vereadores e gastos da Câmara Municipal de Araras','Consulte as despesas da Câmara por presidência desde 2017 e acompanhe salários, contratos, viagens, propostas, presenças e votos dos vereadores de Araras/SP.',executar('dashboard(pedidosSEO, cartoesRepetidosSEO, galeriaSEO, statusFinanceiroSEO, {mural: muralSEO, analises: analisesSEO, renderizarPendencias: false})')+conteudo.inicio+pendenciasPagamentos,{interativo:true,rotas:['inicio']});
if (falaHabilitado) {
  const avisoValidacao = validarFala ? '<p class="notice">O login está em validação. O mural abre para comentários após a conferência.</p>' : '';
  adicionar('/fala-araras/','Fala, Araras! | Radar Araras','Espaço dos moradores de Araras para sugestões, pedidos de melhoria e críticas à atuação dos vereadores. Leia o mural e participe com sua conta Google.',avisoValidacao+lerTemplate('fala-araras.html'),{noindex:!falaPublico || previaFala});
}
adicionar('/vereadores/','Vereadores de Araras: propostas, presença e votos | Radar Araras','Consulte a atuação dos vereadores de Araras/SP, com dados oficiais de presença, propostas e votações desde 2025.',executar('home()').replace(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/,'<h1$1>$2</h1>'),{interativo:true,ativo:'vereadores',rotas:['vereadores']});
for (const p of pessoas) {
  const base = perfilUrl(p);
  const id = JSON.stringify(p.chave);
  const expr = `peopleByRoute.get(${id})`;
  const rota = `vereador/${p.chave}`;
  const comum = {ativo:'vereadores',pessoa:p};
  const identificacao = p.nomePublico === p.nome ? p.nomePublico : `${p.nomePublico} (${p.nome})`;
  adicionar(base,`${p.nomePublico}: presença, propostas e votos em Araras | Radar Araras`,`Acompanhe ${identificacao} na Câmara Municipal de Araras/SP. Consulte presenças, propostas e votos desde 2025 nos registros oficiais.`,executar(`personPage(${expr},'presenca')`),{...comum,rotas:[rota,rota+'/presenca']});
  adicionar(base+'votos/',`Como votou ${p.nomePublico} na Câmara de Araras | Radar Araras`,`Votos individuais publicados pela Câmara de Araras para ${p.nomePublico}, com sessão e documento oficial.`,executar(`personPage(${expr},'votos')`),{...comum,rotas:[rota+'/votos']});
  adicionar(base+'votos/contrarios-e-abstencoes/',`Votos contrários e abstenções de ${p.nomePublico} | Radar Araras`,`Consulte os votos contrários e as abstenções publicados para ${p.nomePublico}, com links para as sessões da Câmara de Araras.`,executar(`personPage(${expr},'votos','nao-sim')`),{...comum,noindex:!executar(`activityByPerson.get(personKey(${expr})).votes.some(row => ['nao','abstencao'].includes(tipoDeVoto(row)))`),rotas:[rota+'/votos/nao-sim']});
  adicionar(base+'propostas/',`Propostas de ${p.nomePublico} em Araras | Radar Araras`,`Leia as propostas de ${p.nomePublico}, separadas por assunto e com links oficiais da Câmara de Araras.`,executar(`personPage(${expr},'propostas')`),{...comum,noindex:!contexto.ARARAS_PROPOSTAS.perfis[p.id],rotas:[rota+'/propostas']});
  if (!contexto.ARARAS_PROPOSTAS.perfis[p.id]) continue;
  for (const [grupo,[rotulo]] of Object.entries(grupos)) {
    const lista = territorio.pedidos.filter(r=>r.grupo===grupo && r.autores.includes(String(p.id)));
    const cabecalho = `<a class="back" href="${base}propostas/">Todos os grupos de ${escapar(p.nomePublico)}</a><header class="page-intro"><h1>${escapar(rotulo)} de ${escapar(p.nomePublico)}</h1><p>${escapar(grupos[grupo][1])}</p></header>${periodo}<p>${oficial(n(lista.length),contexto.ARARAS_PROPOSTAS.perfis[p.id]?.fonte||fontePropostas)} propostas neste grupo.</p>`;
    listarPropostas(lista,base+'propostas/'+grupo+'/',`${rotulo} de ${p.nomePublico}`,`Leia ${rotulo.toLowerCase()} de ${p.nomePublico} na Câmara de Araras, com datas e fontes oficiais.`,cabecalho,{...comum,noindex:lista.length===0,rotas:[rota+`/propostas/${grupo}`]});
  }
}
adicionar('/sessoes/','Sessões da Câmara Municipal de Araras: presenças e votos | Radar Araras','Consulte as sessões ordinárias e extraordinárias de Araras desde 2025, com chamadas, atas e votos publicados.',executar('sessionIndex()'),{ativo:'sessoes',rotas:['sessoes']});
const comparar = cruzarSessoes(sessoes,{escapar,oficial,data,secreta:executar('secret')});
for (const s of sessoes) {
  const detalhes = executar(`sessionPage(${JSON.stringify(String(s.id))})`);
  const corpo = detalhes.replace('<h2 class="data-heading">Votações</h2>', trecho => comparar(s) + trecho);
  adicionar(`/sessoes/${s.id}/`,`${s.titulo} de Araras | Radar Araras`,`Registros de ${data(s.data)}: chamada, ata e votações da ${s.titulo}, na Câmara de Araras.`,corpo,{ativo:'sessoes',rotas:[`sessao/${s.id}`]});
}
const meses = [...contexto.ARARAS_FINANCAS.despesas,...(contexto.ARARAS_FINANCAS.lacunasDespesas||[])];
const quadro = executar('quadroPagamentos(radarPagamentos,false,undefined,statusFinanceiroSEO)');
function listagemContas(tipo, recorte = '') {
  const conta = executar(`accounts(${JSON.stringify(tipo)},${JSON.stringify(recorte)})`);
  const status = contexto.statusFinanceiroSEO?.[tipo];
  if (!status) return conta;
  const fonte = tipo === 'contratos' ? 'bethaSource' : 'financeSource';
  const periodoEspecifico = executar(`periodLabel(${fonte},finances.inicio,${JSON.stringify(status.ultimoRecorte)})`);
  const aviso = executar(`avisoAtualizacaoFinanceira(statusFinanceiroSEO,[${JSON.stringify(tipo)}])`);
  return conta.replace(/<p class="section-note account-period">[\s\S]*?<\/p>/,
    aviso || `<p class="section-note account-period">${periodoEspecifico}</p>`);
}
adicionar('/contas-da-camara/','Gastos da Câmara de Araras: salários, contratos e viagens | Radar Araras','Consulte os pagamentos registrados pela Câmara de Araras desde 2025, separados em vereadores, demais despesas e viagens.',`<header class="page-intro"><h1>Contas da Câmara Municipal de Araras</h1><p>Valores pagos registrados nas fontes oficiais.</p></header>${quadro}${conteudo.contas}<nav class="seo-atalhos"><a href="/contas-da-camara/despesas/">Despesas por mês</a><a href="/contas-da-camara/contratos/">Contratos publicados</a></nav>${pendenciasPagamentos}`,{ativo:'contas',rotas:['contas']});
for (const {url, titulo, descricao, corpo} of galeria.detalhes) adicionar(url,titulo,descricao,corpo,{ativo:'contas'});
adicionar('/contas-da-camara/despesas/','Despesas mensais da Câmara de Araras | Radar Araras','Pagamentos, valores liquidados e empenhados da Câmara Municipal de Araras, por mês e com fonte oficial.',listagemContas('despesas'),{ativo:'contas',rotas:['contas/despesas']});
for (const mes of meses) adicionar(`/contas-da-camara/despesas/${mes.periodo}/`,`Despesas da Câmara de Araras em ${mes.periodo} | Radar Araras`,`Consulte pagamentos registrados no período ${mes.periodo}, com valores, fornecedores e fonte oficial.`,listagemContas('despesas',mes.periodo),{ativo:'contas',rotas:[`contas/despesas/${mes.periodo}`]});
for (const ano of ['',...(contexto.ARARAS_FINANCAS.contratos.anos || [])]) adicionar(`/contas-da-camara/contratos/${ano?ano+'/':''}`,`Contratos da Câmara de Araras${ano?' em '+ano:''} | Radar Araras`,'Contratos publicados pela Câmara de Araras: fornecedores, objetos, valores e vigência, com links oficiais.',listagemContas('contratos',String(ano)),{ativo:'contas',rotas:[`contas/contratos${ano?'/'+ano:''}`]});
adicionar('/fontes/','Fontes oficiais, metodologia e limites dos dados | Radar Araras','Saiba de onde vêm os números do Radar Araras, como as propostas são classificadas e quais dados não puderam ser confirmados.',executar('sources()')+`<section class="seo-texto"><h2>Baixar os dados organizados</h2><p>Base de propostas deduplicadas e lugares identificados automaticamente nos textos oficiais: <a href="/territorio.json">baixar JSON</a>. <a href="/atualizacao.json">Consultar o relatório da coleta aprovada</a>.</p><p>O Radar Araras é uma iniciativa independente. A organização e os cálculos são do projeto; os registros de origem são da Câmara e do TCE-SP.</p></section>`,{ativo:'fontes',rotas:['fontes','transparencia']});
adicionar('/o-idealizador/','Rafael Zaniboni, idealizador do Radar Araras', 'Conheça Rafael Zaniboni e a proposta do Radar Araras, iniciativa independente de transparência e fiscalização cidadã em Araras/SP.',executar('idealizador()'),{ativo:'idealizador',rotas:['idealizador']});
const territorioHTML = executar('secaoBairros(pedidosSEO) + secaoRepetidos(cartoesRepetidosSEO) + dialogoRadar()');
adicionar('/bairros-e-ruas/','O que pediram para seu bairro ou rua em Araras? | Radar Araras','Busque pedidos por bairro ou rua em Araras. Veja autores, datas, documentos e solicitações que voltaram a aparecer.',`<header class="page-intro"><h1>Bairros e ruas de Araras</h1><p>Encontre o que os vereadores pediram para cada lugar.</p></header><div id="radar">${territorioHTML}</div><p><a href="/bairros-e-ruas/locais/">Abrir a lista dos locais identificados</a></p>`,{interativo:true,ativo:'bairros',rotas:['bairros','repetidos']});
// Publica páginas locais somente com mais evidências; os demais termos continuam pesquisáveis.
const ruasRecorrentes = new Set(territorio.repetidos.filter(r=>r.pedidos.length>=3).map(r=>r.ruaKey));
const locais = territorio.lugares.filter(l=>l.total>=3 && l.nome.length<=80 && l.nome.trim().length>=3 &&
  (l.tipo==='rua' ? ruasRecorrentes.has(l.key) : /^bairro:(?:centro$|jardim |parque |vila |residencial |loteamento |conjunto habitacional |nucleo habitacional |distrito |fazenda |assentamento )/.test(l.key)));
const locaisUrl = new Map(locais.map(l=>[l.key,`/${l.tipo==='bairro'?'bairros':'ruas'}/${slug(l.nome)}-${hash(l.key).slice(0,6)}/`]));
const diretorio = `<section class="diretorio-busca" aria-label="Consultar locais"><form class="seo-busca" action="/bairros-e-ruas/" method="get" role="search" aria-label="Locais citados">
  <label for="busca-diretorio">Nome do bairro ou da rua</label>
  <div><input id="busca-diretorio" type="search" name="busca" placeholder="Ex.: Belvedere" maxlength="130">
  <button type="submit">Buscar nas propostas</button></div></form>
  <fieldset hidden data-tipos-local><legend>Mostrar na lista</legend>
  <label><input type="radio" name="tipo" value="todos" checked> Todos</label>
  <label><input type="radio" name="tipo" value="bairro"> Bairros</label>
  <label><input type="radio" name="tipo" value="rua"> Ruas</label></fieldset>
  <p hidden role="status" data-resultado-diretorio></p>
</section>
<ul id="lista-locais" class="seo-links">${locais.map(l=>`<li data-tipo="${l.tipo}"><a href="${locaisUrl.get(l.key)}">${escapar(l.nome)}</a><p>${oficial(n(l.total),executar(`fonteLocal(${JSON.stringify(l.nome)})`))} propostas citam este local.</p></li>`).join('')}</ul>`;
adicionar('/bairros-e-ruas/locais/','Bairros e ruas citados nas propostas de Araras | Radar Araras','Consulte locais citados nas propostas e ruas com pedidos recorrentes nos documentos da Câmara de Araras.',`<header class="page-intro"><h1>Locais citados nas propostas</h1><p>Abra um bairro ou uma rua para ver os pedidos, as datas e quem os apresentou. A lista reúne bairros citados em pelo menos três propostas e ruas com pelo menos três pedidos do mesmo tipo. Os nomes vêm dos documentos da Câmara. Você também pode buscar outros lugares no texto das propostas.</p></header>${periodo}${diretorio}`,{ativo:'bairros'});
for (const l of locais) {
  const lista = territorio.pedidos.filter(p=>p[l.tipo+'s'].includes(l.key));
  if (lista.length!==l.total) throw Error('Contagem de local divergente: '+l.key);
  const base = locaisUrl.get(l.key);
  const repetidos = territorio.repetidos.filter(r=>(r.ruaKey===l.key||r.bairroKey===l.key));
  const repeticoes = repetidos.length ? `<h2>Pedidos que voltaram a aparecer</h2>${repetidos.map(r=>`<details class="details-row"><summary>${escapar(r.rua)} · ${escapar(r.tema)} · ${oficial(n(r.pedidos.length),executar(`fonteLocal(${JSON.stringify(r.rua)})`))} pedidos</summary><ul>${r.pedidos.map(id=>{const p=territorio.pedidos.find(p=>p.id===id);return `<li>${oficial(data(p.data),`https://araras.siscam.com.br/Documentos/Documento/${p.id}`)} — ${p.autores.map(id=>escapar(mapaPessoas.get(id)?.nomePublico||id)).join(', ')}</li>`;}).join('')}</ul></details>`).join('')}` : '';
  const cabecalho = `<a class="back" href="/bairros-e-ruas/locais/">Todos os locais</a><header class="page-intro"><h1>O que pediram para ${escapar(l.nome)}, em Araras?</h1><p>Leia os documentos, quem apresentou cada proposta e as datas.</p></header>${periodo}<p>${oficial(n(lista.length),executar(`fonteLocal(${JSON.stringify(l.nome)})`))} propostas citam este local. A identificação é automática a partir dos textos oficiais e pode exigir correção.</p><p class="notice">${escapar(executar('avisoRepeticao'))}</p>${repeticoes}<h2>Propostas que citam este local</h2>`;
  const temas = temasDoLocal(lista,l,{escapar,oficial,data});
  listarPropostas(lista,base,`Pedidos e propostas para ${l.nome}, em Araras`,`Propostas que citam ${l.nome}, em Araras: autores, datas, fontes oficiais e pedidos recorrentes.`,cabecalho.replace('</header>',() => '</header>' + temas),{ativo:'bairros'});
}
const categorias = Object.entries(grupos).map(([id,[titulo,descricao]])=>`<li><a href="${grupoUrl(id)}">${escapar(titulo)}</a><p>${escapar(descricao)}</p></li>`).join('');
adicionar('/propostas/','Propostas dos vereadores de Araras, por assunto | Radar Araras','Leia pedidos de melhoria, perguntas e cobranças, homenagens e propostas de lei dos vereadores de Araras.',`<header class="page-intro"><h1>Homenagem ou trabalho?</h1><p>Abra um grupo e leia proposta por proposta.</p></header>${periodo}<ul class="seo-links">${categorias}</ul><p><a href="/fontes/">Entenda a regra aplicada a todos os vereadores</a>.</p>`,{rotas:['propostas']});
for (const [id,[titulo,descricao]] of Object.entries(grupos)) {
  const lista = territorio.pedidos.filter(p=>p.grupo===id);
  listarPropostas(lista,grupoUrl(id),`${titulo} na Câmara de Araras`,`${titulo} apresentados pelos vereadores de Araras, com autoria, data e fonte oficial.`,`<a class="back" href="/propostas/">Todos os grupos</a><header class="page-intro"><h1>${escapar(titulo)}</h1><p>${escapar(descricao)}</p></header>${periodo}<p>${oficial(n(lista.length),fontePropostas)} propostas. Cada documento conta uma vez, mesmo com mais de um autor.</p>`);
}
const guias = conteudo.guias;
adicionar('/entenda/','Análises e guias da Câmara de Araras | Radar Araras','Acompanhe decisões da Câmara, pagamentos e demandas dos bairros de Araras com documentos oficiais, comparações e guias de consulta.',`
  <header class="page-intro"><h1>Análises e guias</h1><p>O que mudou em Araras, como os vereadores votaram e onde conferir cada gasto.</p></header>
  ${destaques(escapar)}
  <h2>Guias e comparações</h2><ul class="seo-links">${guias.map(([url,titulo])=>`<li><a href="/entenda/${url}/">${escapar(titulo)}</a></li>`).join('')}</ul>${conteudo.apresentacaoGuias}`,{ativo:'entenda'});
for (const item of analises) {
  adicionar(`/entenda/${item.slug}/`,item.titulo+' | Radar Araras',item.resumo,materia(item,escapar,data),
    {editorial:true, publicadoEm:publicacao,ativo:'entenda'});
}
for (const [url,titulo,texto] of guias) adicionar(`/entenda/${url}/`,`${titulo} | Radar Araras`,titulo+' Veja como consultar os registros oficiais no Radar Araras.',`<article class="seo-texto"><a class="back" href="/entenda/">Todos os guias</a><header class="page-intro"><h1>${titulo}</h1><p>Explicação editorial do Radar Araras.</p></header>${texto}<h2>Confira nas fontes oficiais</h2><p>${oficial('Regimento Interno da Câmara de Araras','https://legislacaodigital.com.br/Araras-SP/Resolucoes/1-2015')} · ${oficial('Lei Orgânica de Araras','https://legislacaodigital.com.br/Araras-SP/LeisOrganicas/0')} · ${oficial('Consulta de documentos no Siscam',fontePropostas)}.</p><p><a href="/fontes/">Critérios e limites dos dados</a>.</p></article>`,{editorial:true});
const recentes = territorio.pedidos.slice(0,12);
adicionar('/sobre/','Sobre o Radar Araras e seus critérios de transparência','Conheça a origem dos dados, a organização das informações, a manutenção e o procedimento de correções do Radar Araras.',conteudo.sobre.replace('</article>',criterios+'</article>'),{editorial:true});
contexto.recentesSEO = recentes;
adicionar('/boletim/','Registros recentes da Câmara de Araras | Radar Araras','Veja as propostas mais recentes e a última sessão nos dados oficiais coletados pelo Radar Araras.',`<header class="page-intro"><h1>Registros recentes da Câmara de Araras</h1><p>Resumo automático dos documentos da última base aprovada, sem avaliação política.</p></header>${periodo}<h2>Última sessão nos dados</h2><p><a href="/sessoes/${sessoes[0].id}/">${escapar(sessoes[0].titulo)}</a> · ${oficial(data(sessoes[0].data),sessoes[0].url)}</p><h2>Propostas mais recentes</h2><ul class="radar-pedidos">${executar('recentesSEO.map(pedidoNoRadar).join("")')}</ul><p><a href="/propostas/">Ler todos os grupos</a>.</p><p>Atualizar a coleta não significa que a Câmara publicou novos documentos. Os registros podem ser divulgados com atraso.</p>`);
adicionar('/contato/','Contato e correções de dados | Radar Araras','Entre em contato com Rafael Zaniboni, idealizador do Radar Araras, para informar erros e sugerir melhorias.',`<article class="seo-texto"><header class="page-intro"><h1>Contato e correções</h1></header><p>O Radar Araras é uma iniciativa independente idealizada por Rafael Zaniboni.</p><p>Encontrou uma divergência? Envie o endereço da página e o link do registro oficial para que possamos conferir.</p><p><a href="https://wa.me/5519997538385" target="_blank" rel="noopener">Falar com Rafael Zaniboni pelo WhatsApp</a></p><p>O contato abre um serviço externo. Informações enviadas nessa conversa são recebidas pelo responsável pelo projeto.</p><p><a href="/o-idealizador/">Conheça o idealizador</a> · <a href="/fontes/">Fontes e critérios</a>.</p></article>`);
adicionar('/privacidade/','Privacidade e uso de cookies | Radar Araras','Entenda os serviços de medição e publicidade, as preferências de cookies e os canais de contato do Radar Araras.',`<article class="seo-texto"><header class="page-intro"><h1>Privacidade e uso de cookies</h1></header><p>O Radar Araras é uma iniciativa independente de Rafael Zaniboni. Esta página explica o funcionamento dos serviços utilizados no site.</p><h2>Consulta dos dados públicos</h2><p>Você pode consultar os dados sem criar conta. Os documentos dos vereadores e os registros financeiros vêm das fontes oficiais indicadas nas páginas. A identificação de bairros e ruas é automática e pode exigir correção.</p><h2>Google Analytics</h2><p>Quando você permite os serviços opcionais, usamos Google Analytics para medir visitas, páginas consultadas e origem dos acessos. O Google processa informações técnicas da conexão e do dispositivo. O site configura a medição sem recursos de personalização de anúncios e sem enviar os termos digitados na nossa busca.</p><h2>Google AdSense</h2><p>Quando permitido nas preferências, o código de publicidade do Google AdSense é carregado. O Google e seus parceiros podem usar cookies para publicidade e medição, inclusive considerando visitas anteriores a este e a outros sites, conforme as configurações e políticas desses serviços. A exibição depende da aprovação e disponibilidade do AdSense.</p><p>Consulte <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noopener">como o Google usa informações dos sites parceiros</a>, a <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">política de privacidade do Google</a> e os <a href="https://myadcenter.google.com/" target="_blank" rel="noopener">controles de personalização de anúncios</a>.</p><h2>Consentimento na Europa, Reino Unido e Suíça</h2><p>Nessas regiões, a plataforma certificada de consentimento do Google apresenta opções para consentir, não consentir ou gerir as escolhas, com a lista de parceiros e finalidades. O Analytics aguarda os sinais de consentimento dessa plataforma antes de carregar. Se o Google não confirmar uma escolha válida ou que a regra não se aplica, a medição permanece bloqueada.</p><p>Quando disponível para sua região, use “Privacidade dos anúncios”, no rodapé, para rever ou retirar o consentimento junto ao Google. A escolha local de continuar sem serviços opcionais mantém publicidade e Analytics bloqueados no site.</p><p>Você também pode consultar as <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener">opções de publicidade de fornecedores participantes</a>.</p><h2>Suas escolhas</h2><p>A preferência fica guardada no armazenamento local do navegador. Os serviços opcionais não são carregados pelo site antes da sua permissão. Você pode revisar sua escolha em “Preferências de privacidade”, no rodapé. Ao retirar a permissão, a página é recarregada; cookies anteriores também podem ser apagados nas configurações do navegador.</p><h2>Hospedagem e links externos</h2><p>A Hostinger entrega os arquivos do site e pode processar registros técnicos de acesso para operar e proteger a hospedagem. As fontes de texto são carregadas da própria hospedagem. Retratos externos e links para outros sites podem estabelecer conexões com seus respectivos provedores. Ao abrir WhatsApp e redes sociais, aplicam-se também as políticas desses serviços.</p><h2>Contato</h2><p>Para dúvidas de privacidade ou correções, <a href="/contato/">entre em contato com o responsável pelo projeto</a>.</p></article>`,{editorial:true});
adicionar('/404.html','Página não encontrada | Radar Araras','O endereço solicitado não corresponde a uma página do Radar Araras.',`<header class="page-intro"><h1>Página não encontrada</h1><p>O endereço pode ter mudado. <a href="/">Voltar ao início</a> ou <a href="/bairros-e-ruas/">buscar um bairro ou rua</a>.</p></header>`,{noindex:true});
if (falaHabilitado) {
  const privacidade = paginas.find(p => p.url === '/privacidade/');
  privacidade.corpo = privacidade.corpo.replace('<h2>Contato</h2>',`${lerTemplate('privacidade-fala.html')}<h2>Contato</h2>`);
}

// Reaproveita o mesmo conteúdo HTML para moradores e buscadores, sem renderização por user-agent.
const template = fs.readFileSync(path.join(raiz,'templates/base.html'),'utf8');
const urlsGuias = new Set([...guias.map(([url]) => `/entenda/${url}/`),...analises.map(a => `/entenda/${a.slug}/`)]);
// Reutiliza as funções puras já testadas; a abertura não precisa carregar a base legislativa inteira.
const funcoesAbertura = executar('[tempoDesdeConferencia,estimarSalarios].map(fn=>fn.toString()).join("\\n")');
gravar('abertura.js',`'use strict';\n(() => {\n${funcoesAbertura}\n
  const dados = JSON.parse(document.querySelector('#dados-abertura').textContent);
  const formato = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
  let relogio;
  function contador() {
    if (document.documentElement.dataset.interativosProntos === '1') { clearInterval(relogio); return; }
    const alvo = document.querySelector('[data-contador-salarios]');
    const estimativa = estimarSalarios(dados);
    if (alvo && estimativa) {
      const valor = formato.format(estimativa.valor / 100);
      alvo.textContent = valor;
      alvo.setAttribute('aria-label','Salários desde a posse, estimativa em tempo real '+valor);
    }
  }
  contador();
  relogio = setInterval(contador,1000);
  const selo = document.querySelector('[data-status-coleta]');
  const texto = selo?.querySelector('[data-status-texto]');
  fetch('/atualizacao.json?v='+document.documentElement.dataset.coleta,{cache:'no-store'})
    .then(r=>{if(!r.ok)throw Error();return r.json();}).then(r=>{
      if (!texto) return;
      if (r.aprovado!==true || r.fim!==dados.fim || r.verificacoes?.revisao!==document.documentElement.dataset.coleta) {
        texto.textContent='nova conferência disponível · atualize a página'; return;
      }
      let intervalo;
      function atualizar() {
        if (document.documentElement.dataset.interativosProntos==='1') {clearInterval(intervalo);return;}
        const tempo=tempoDesdeConferencia(r.concluidoEm);
        texto.textContent=tempo?'dados conferidos '+tempo:'confira a última atualização em Fontes';
        if(tempo) {
          texto.dateTime=r.concluidoEm;
          selo.title='Conferência concluída em '+new Intl.DateTimeFormat('pt-BR',{dateStyle:'long',timeStyle:'short',timeZone:'America/Sao_Paulo'}).format(new Date(r.concluidoEm))+'. A coleta é diária; consulte as fontes e os limites.';
        }
      }
      atualizar(); intervalo=setInterval(atualizar,60000);
    }).catch(()=>{if(texto)texto.textContent='confira a última atualização em Fontes';});
})();\n`);
const perfilIdealizador = origem + '/o-idealizador/';
const fundador = {'@type':'Person','@id':perfilIdealizador+'#pessoa',name:config.editor,url:perfilIdealizador};
const marca = { '@type':'Organization','@id':origem+'/#organizacao',name:config.nome,url:origem+'/',description:'Iniciativa independente de transparência e fiscalização cidadã em Araras/SP.',logo:origem+'/logo-radar-araras.png',founder:fundador};
const secoes = [
  ['/vereadores/', 'Vereadores'], ['/sessoes/', 'Sessões'], ['/contas-da-camara/', 'Contas da Câmara'],
  ['/entenda/', 'Análises e guias'], ['/propostas/', 'Propostas'], ['/bairros-e-ruas/', 'Bairros e ruas']
];

function montarTrilha(pagina, titulo) {
  if (pagina.url === '/') return [];
  const itens = [{url: '/', nome: 'Início'}];
  const area = pagina.ativo === 'bairros' ? '/bairros-e-ruas/' : pagina.url;
  const secao = secoes.find(([url]) => area.startsWith(url));
  if (secao && secao[0] !== pagina.url) itens.push({url: secao[0], nome: secao[1]});
  if (pagina.pessoa && perfilUrl(pagina.pessoa) !== pagina.url) {
    itens.push({url: perfilUrl(pagina.pessoa), nome: pagina.pessoa.nomePublico});
  }
  itens.push({url: pagina.url, nome: titulo});
  return itens;
}

function metadadosSociais(pagina, tipo) {
  const idealizador = origem + pagina.url === perfilIdealizador;
  const imagem = origem + (idealizador ? '/capa-social-rafael-zaniboni.jpg' : '/capa-social-radar-araras.jpg');
  const alt = idealizador ? 'Rafael Zaniboni, idealizador do Radar Araras.' :
    'Radar Araras. A Câmara de Araras em dados. Ao lado, a praça com o letreiro de Araras.';
  const tags = [
    ['property', 'og:type', tipo], ['property', 'og:locale', 'pt_BR'],
    ['property', 'og:site_name', config.nome], ['property', 'og:url', origem + pagina.url],
    ['property', 'og:title', pagina.titulo], ['property', 'og:description', pagina.descricao],
    ['property', 'og:image', imagem], ['property', 'og:image:type', 'image/jpeg'],
    ['property', 'og:image:width', '1200'], ['property', 'og:image:height', '630'], ['property', 'og:image:alt', alt],
    ['name', 'twitter:card', 'summary_large_image'], ['name', 'twitter:title', pagina.titulo],
    ['name', 'twitter:description', pagina.descricao], ['name', 'twitter:image', imagem], ['name', 'twitter:image:alt', alt]
  ];
  return tags.map(([atributo, chave, valor]) => `<meta ${atributo}="${chave}" content="${escapar(valor)}">`).join('\n');
}
function converter(html) {
  return html.replace(/<img\b[^>]*src="\/?(logo-radar-araras|rafael-zaniboni|praca-de-araras)\.(?:png|webp)"[^>]*>/g,(tag,nome)=>{
    const variantes=imagens?.[nome]?.variantes;
    if (!variantes?.length) return tag;
    const principal=variantes.at(-1);
    const hero=tag.includes('alt="Radar Araras"');
    const tamanhos=nome==='praca-de-araras'?'(max-width: 760px) 100vw, 58vw':
      nome==='logo-radar-araras'?(hero?'(max-width: 510px) 86vw, (max-width: 760px) 440px, (max-width: 1320px) 45vw, 590px':'150px'):'(max-width: 760px) 90vw, 340px';
    return tag.replace(/src="[^"]*"/,`src="/${principal.arquivo}" srcset="${variantes.map(v=>`/${v.arquivo} ${v.largura}w`).join(', ')}" sizes="${tamanhos}"${hero?' fetchpriority="high"':''}`);
  }).replace(/<details data-historico-id="(\d+)"><summary>Ver versões registradas<\/summary><div data-versoes><p>Abra para consultar o histórico\.<\/p><\/div><\/details>/g,(original,id)=>{
    const item = historicoCompleto.documentos[id];
    if (!item) return original;
    return `<details data-historico-id="${id}" data-carregado="sim"><summary>Ver versões registradas</summary><div data-versoes><p>Estas são cópias dos dados da listagem oficial coletados pelo Radar. Não substituem o arquivo original nem confirmam retirada ou validade da proposta.</p><ol>${[...item.versoes].reverse().map(v=>`<li><p><strong>Versão observada em ${escapar(data(v.observadaEm))}</strong></p><p>${oficial(v.dados.titulo,v.dados.url)}</p><p>Data publicada: ${escapar(data(v.dados.data))}. Tipo: ${escapar(v.dados.tipo)}.</p><p>${escapar(v.dados.assunto)}</p><p>Autoria: ${v.dados.autores.map(id=>escapar(mapaPessoas.get(id)?.nomePublico||`Identificador oficial ${id}`)).join(', ')}.</p></li>`).join('')}</ol></div></details>`;
  }).replace(/href="#([^"\s]*)"/g,(todo,rota)=>rotas[rota]?`href="${rotas[rota]}"`:todo)
    .replace(/\b(src|href)="(?!https?:|\/|#|data:)([^"\s]+\.(?:png|webp|jpg|svg|css|js|json)(?:\?[^"\s]*)?)"/g,'$1="/$2"');
}
const conteudoAnterior = new Map((anterior?.paginas||[]).map(p=>[p.url,p]));
for (const pagina of paginas) {
  pagina.publicidade = urlsGuias.has(pagina.url) && !pagina.noindex;
  if (urlsGuias.has(pagina.url)) pagina.ativo = 'entenda';
  const relacionada = analises.find(item => item.relacionadas.includes(pagina.url));
  if (relacionada) {
    const link = `<aside class="resumo-consulta"><strong>Análise do Radar</strong><p><a href="/entenda/${relacionada.slug}/">${escapar(relacionada.titulo)}</a></p><p>${escapar(relacionada.resumo)}</p></aside>`;
    pagina.corpo = pagina.corpo.includes('</header>') ? pagina.corpo.replace('</header>', () => '</header>'+link) : pagina.corpo+link;
  }
  let corpo = converter(pagina.corpo);
  const caminho = pagina.url==='/'?'index.html':pagina.url==='/404.html'?'404.html':pagina.url.slice(1)+'index.html';
  const conteudoSignificativo = corpo.replace(/<(p|span)\b[^>]*data-periodo-coleta[^>]*>[\s\S]*?<\/\1>/g,'')
    .replace(/([?&](?:amp;)?dataFinal=)[^&"\s]+/g,'$1recorte')
    .replace(/([?&](?:amp;)?v=)[a-f0-9]{20}/g,'$1revisao');
  const assinatura = hash(conteudoSignificativo+pagina.titulo+pagina.descricao);
  pagina.assinatura = assinatura;
  pagina.arquivo = caminho;
  // Não troca a data só por uma nova execução ou pela passagem do contador.
  pagina.modificadoEm = conteudoAnterior.get(pagina.url)?.assinatura===assinatura ? conteudoAnterior.get(pagina.url).modificadoEm : new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format(new Date());
  const tituloSemMarca = pagina.titulo.replace(/ \| Radar Araras$/,'');
  const etapas = montarTrilha(pagina, tituloSemMarca);
  const trilha = etapas.length ? `<nav class="seo-caminho" aria-label="Caminho da página">${etapas.map(({url,nome}) => url === pagina.url
    ? `<span aria-current="page">${escapar(nome)}</span>` : `<span><a href="${escapar(url)}">${escapar(nome)}</a></span>`).join('')}</nav>` : '';
  const urlPagina = origem + pagina.url;
  const registroPagina = {'@type':'WebPage','@id':urlPagina+'#pagina',url:urlPagina,name:pagina.titulo,description:pagina.descricao,inLanguage:'pt-BR',isPartOf:{'@id':origem+'/#site'}};
  const dados = [marca,{'@type':'WebSite','@id':origem+'/#site',url:origem+'/',name:config.nome,inLanguage:'pt-BR',publisher:{'@id':marca['@id']}},registroPagina];
  if (etapas.length) {
    registroPagina.breadcrumb = {'@id':urlPagina+'#caminho'};
    dados.push({'@type':'BreadcrumbList','@id':registroPagina.breadcrumb['@id'],itemListElement:etapas.map(({url,nome},i) => (
      {'@type':'ListItem',position:i+1,name:nome,item:origem+url}
    ))});
  }
  const guia = urlsGuias.has(pagina.url);
  if (guia) {
    registroPagina.mainEntity = {'@id':urlPagina+'#guia'};
    dados.push({'@type':'Article','@id':registroPagina.mainEntity['@id'],headline:tituloSemMarca,description:pagina.descricao,
      datePublished:pagina.publicadoEm,dateModified:pagina.modificadoEm,image:origem+'/capa-social-radar-araras.jpg',
      inLanguage:'pt-BR',mainEntityOfPage:{'@id':registroPagina['@id']},author:{'@id':marca['@id']},publisher:{'@id':marca['@id']}});
  }
  if (pagina.pessoa) {
    const p = pagina.pessoa;
    const url = origem+perfilUrl(p);
    const pessoa = {'@type':'Person','@id':url+'#pessoa',url,name:p.nomePublico};
    if (p.nome !== p.nomePublico) pessoa.alternateName = p.nome;
    if (p.perfil) pessoa.sameAs = p.perfil;
    if (urlPagina === url) registroPagina.mainEntity = pessoa;
    else registroPagina.about = pessoa;
  }
  if (origem+pagina.url === perfilIdealizador) {
    registroPagina['@type'] = 'ProfilePage';
    registroPagina.mainEntity = {
      ...fundador, description:'Idealizador do Radar Araras.', image:origem+'/rafael-zaniboni.png',
      sameAs:['https://www.instagram.com/rafazaniboni/','https://www.facebook.com/rafael.zaniboni.1','https://www.linkedin.com/in/rafaelzaniboni/']
    };
  }
  if (pagina.url==='/fontes/') dados.push({'@type':'Dataset',name:'Propostas dos vereadores de Araras e locais citados desde 2025',description:'Base organizada pelo Radar Araras a partir das listagens oficiais da Câmara, com identificação automática de lugares, autoria e classificação por assunto. Limites e critérios descritos nesta página.',url:origem+'/fontes/',creator:{'@id':origem+'/#organizacao'},temporalCoverage:'2025-01-01/'+fim,spatialCoverage:{'@type':'Place',name:'Araras, São Paulo, Brasil'},isBasedOn:fontePropostas,distribution:{'@type':'DataDownload',contentUrl:origem+'/territorio.json',encodingFormat:'application/json'}});
  const tipoSocial = guia ? 'article' : registroPagina.mainEntity?.['@type'] === 'Person' ? 'profile' : 'website';
  const metadata = `<link rel="canonical" href="${urlPagina}"><meta name="robots" content="${pagina.noindex?'noindex,follow':'index,follow,max-image-preview:large'}">
    ${metadadosSociais(pagina,tipoSocial)}
    <meta name="google-adsense-account" content="${config.adsense}"><script type="application/ld+json">${jsonSeguro({'@context':'https://schema.org','@graph':dados})}</script>`;
  let html = template.replace(/<html[^>]*>/,`<html lang="pt-BR" data-coleta="${revisao}" data-seo="1" data-interativo="${pagina.interativo?'1':'0'}" data-publicidade="${pagina.publicidade?'1':'0'}" data-analytics="${escapar(config.analytics)}">`)
    .replace(/<title>[^<]*<\/title>/,`<title>${escapar(pagina.titulo)}</title>`)
    .replace(/<meta name="description"[^>]*>/,`<meta name="description" content="${escapar(pagina.descricao)}">`)
    .replace('<div id="painel"></div>',`<div id="painel">${trilha}${corpo}</div>`)
    .replace(/<noscript>[\s\S]*?<\/noscript>/,'<noscript><style>.entry[hidden]{display:flex!important}.more{display:none!important}</style><p class="section-note">Os registros abaixo podem ser lidos sem JavaScript. A busca interativa e os contadores precisam dele.</p></noscript>')
    .replace('<script async src="https://pagead2.', '<script type="text/plain" data-publicidade async src="https://pagead2.')
    .replace('</head>',`${metadata}<link rel="stylesheet" href="/seo.css?v=${revisao}"><script src="/rotas.js?v=${revisao}" defer></script><script src="/navegacao.js?v=${revisao}" defer></script><script src="/privacidade.js?v=${revisao}" defer></script></head>`)
    .replace('<div class="footer-creditos">','<div class="footer-privacidade"><a href="/entenda/">Entenda a Câmara</a><a href="/contato/">Contato</a><a href="/privacidade/">Privacidade</a><button type="button" data-preferencias>Preferências de privacidade</button><button type="button" data-preferencias-google hidden style="display:none">Privacidade dos anúncios</button></div><div class="footer-creditos">');
  html=html.replace('</head>',`<link rel="icon" href="/favicon.ico?v=${revisaoFavicon}" sizes="16x16 32x32 48x48 64x64"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=${revisaoFavicon}"><link rel="icon" type="image/png" sizes="48x48" href="/favicon-48x48.png?v=${revisaoFavicon}"><link rel="icon" type="image/png" sizes="96x96" href="/favicon-96x96.png?v=${revisaoFavicon}"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=${revisaoFavicon}"></head>`);
  if (!pagina.interativo || pagina.url==='/') html=html.replace(/\s*<script src="(?:legislativo|auditoria-presencas|financas|pagamentos|propostas|historico-documentos|territorio-resumo|radar|app)\.js[^>]*><\/script>/g,'');
  if (pagina.url==='/') {
    const dadosAbertura = {inicio:pagamentos.inicio,fim:contexto.ARARAS_LEGISLATIVO.fim,consultadoEm:pagamentos.consultadoEm,salariosParciais:pagamentos.salariosParciais,totais:{vereadores:pagamentos.totais.vereadores}};
    const scriptsInterativos = ['legislativo','auditoria-presencas','financas','pagamentos','propostas','historico-documentos','territorio-resumo','radar','app'].map(nome=>'/'+nome+'.js?v='+revisao);
    html=html.replace('</head>',`<script id="dados-abertura" type="application/json">${jsonSeguro(dadosAbertura)}</script><script id="scripts-interativos" type="application/json">${jsonSeguro(scriptsInterativos)}</script><script src="/abertura.js?v=${revisao}" defer></script><script src="/movimento.js?v=${revisao}" defer></script><script src="/iniciar-interativos.js?v=${revisao}" defer></script></head>`);
  }
  if ((mostrarMuralFala && pagina.url === '/') || pagina.url === '/fala-araras/') {
    const nome = pagina.url === '/' ? 'fala-mural' : 'fala-araras';
    const css = hash(ler(nome+'.css')).slice(0,12);
    const js = hash(ler(nome+'.js')).slice(0,12);
    html = html.replace('</head>',`<link rel="stylesheet" href="/${nome}.css?v=${css}"><script src="/${nome}.js?v=${js}" defer></script></head>`);
  }
  html=converter(html).replace(/(src="\/(?:app|radar|legislativo|auditoria-presencas|financas|pagamentos|propostas|historico-documentos|territorio-resumo)\.js)(?:\?[^"\s]*)?"/g,`$1?v=${revisao}"`).replace(/(href="\/(?:estilos|radar)\.css)(?:\?[^"\s]*)?"/g,`$1?v=${revisao}"`);
  html=html.replace('<div class="footer-privacidade">','<div class="footer-privacidade"><a href="/sobre/">Sobre o projeto</a>');
  if (!pagina.publicidade) html=html.replace(/<script\b[^>]*src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js[^>]*><\/script>/g,'');
  if (pagina.ativo) html=html.replace(new RegExp(`data-page="${pagina.ativo}"`),'$& aria-current="page"');
  gravar(caminho,html.replace(/[\t ]+$/gm,''));
}
const manifest = {versao:1,origem,revisao,fim,paginas:paginas.map(({url,titulo,arquivo,assinatura,modificadoEm,noindex,publicidade})=>({url,titulo,arquivo,assinatura,modificadoEm,noindex:!!noindex,publicidade}))};
const atuais = new Set(manifest.paginas.map(p=>p.arquivo));
for (const p of anterior?.paginas || []) {
  if (atuais.has(p.arquivo)) continue;
  const alvo=path.resolve(dist,p.arquivo);
  if (!alvo.startsWith(dist+path.sep)||!p.arquivo.endsWith('/index.html')) throw Error('Arquivo gerenciado inválido.');
  if (fs.existsSync(alvo)) fs.unlinkSync(alvo);
}
gravar('rotas.js',`globalThis.ARARAS_ROTAS = ${jsonSeguro(rotas)};\n`);
gravar('seo-manifest.json',JSON.stringify(manifest,null,2)+'\n');
gravar('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+manifest.paginas.filter(p=>!p.noindex).map(p=>`<url><loc>${escapar(origem+p.url)}</loc><lastmod>${p.modificadoEm}</lastmod></url>`).join('')+'</urlset>\n');
gravar('robots.txt',`User-agent: *\nAllow: /\nSitemap: ${origem}/sitemap.xml\n`);
if (!/^ca-pub-\d{16}$/.test(config.adsense)) throw Error('Identificador do AdSense inválido');
gravar('ads.txt',`google.com, ${config.adsense.slice(3)}, DIRECT, f08c47fec0942fa0\n`);
console.log(`SEO gerado: ${paginas.filter(p=>!p.noindex).length} páginas indexáveis, ${pessoas.length} perfis, ${locais.length} locais; base ${fim}; revisão ${revisao}.`);
