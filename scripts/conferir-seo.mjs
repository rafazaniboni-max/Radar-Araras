/** Verificação de publicação: URLs, fontes, HTML, paginação, mapa e dados estruturados. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {analises, publicacao} from './leituras.mjs';
const raiz=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const i=process.argv.indexOf('--dist');
const dist=path.resolve(i>=0?process.argv[i+1]:path.join(raiz,'dist'));
const ler=p=>fs.readFileSync(path.join(dist,p),'utf8');
const manifesto=JSON.parse(ler('seo-manifest.json'));
const territorio=JSON.parse(ler('territorio.json'));
const statusFinanceiro=fs.existsSync(path.join(dist,'status-financeiro.json')) ? JSON.parse(ler('status-financeiro.json')) : null;
const pagamentosDesatualizados=statusFinanceiro?.pagamentos?.situacao==='desatualizado';
const nomes=new Set(), urls=new Set(manifesto.paginas.map(p=>p.url));
const sitemap=ler('sitemap.xml');
assert.equal(urls.size,manifesto.paginas.length,'URLs duplicadas');
let fontes=0;
for (const p of manifesto.paginas) {
  assert(!nomes.has(p.titulo),'Título duplicado: '+p.titulo); nomes.add(p.titulo);
  const html=ler(p.arquivo);
  assert.equal((html.match(/name="google-adsense-account" content="ca-pub-2804798076254345"/g)||[]).length,1,'Verificação do editor ausente em '+p.url);
  assert.equal((html.match(/<h1\b/g)||[]).length,1,'Uma página precisa ter um título principal: '+p.url);
  assert(html.includes(`rel="canonical" href="${manifesto.origem+p.url}"`),'Canonical incorreto: '+p.url);
  assert(html.includes(`property="og:url" content="${manifesto.origem+p.url}"`),'URL social divergente em '+p.url);
  const imagem = p.url==='/o-idealizador/' ? 'capa-social-rafael-zaniboni.jpg' : 'capa-social-radar-araras.jpg';
  for (const chave of ['property="og:image"', 'name="twitter:image"']) {
    assert(html.includes(`${chave} content="${manifesto.origem}/${imagem}"`),'Imagem de compartilhamento incorreta em '+p.url);
  }
  assert(fs.existsSync(path.join(dist,imagem)), 'Imagem de compartilhamento ausente: '+imagem);
  for (const [chave,valor] of [['width','1200'],['height','630'],['type','image/jpeg']]) {
    assert(html.includes(`property="og:image:${chave}" content="${valor}"`),'Metadados da imagem incompletos em '+p.url);
  }
  assert(/name="twitter:image:alt" content="[^"]+"/.test(html),'Descrição de imagem ausente em '+p.url);
  assert(html.includes('rel="icon" href="/favicon.ico?v='),'Favicon ausente: '+p.url);
  assert(html.includes('rel="apple-touch-icon"'),'Ícone para celular ausente');
  const dados=JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1]||'null');
  assert.equal(dados?.['@context'],'https://schema.org');
  const registroPagina = dados['@graph'].find(item=>item['@id']===manifesto.origem+p.url+'#pagina');
  assert.equal(registroPagina?.url,manifesto.origem+p.url,'Página sem identificação consistente em '+p.url);
  if (p.url!=='/') {
    const etapas = dados['@graph'].find(item=>item['@id']===registroPagina.breadcrumb?.['@id'])?.itemListElement;
    const trilha = html.match(/<nav class="seo-caminho"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || '';
    assert.equal(etapas?.at(-1)?.item,registroPagina.url,'Caminho estruturado incompleto em '+p.url);
    for (const etapa of etapas.slice(0,-1)) {
      assert(trilha.includes(`href="${new URL(etapa.item).pathname}"`),'Etapa do caminho sem link visível em '+p.url);
    }
  }
  if (/^\/entenda\/[^/]+\/$/.test(p.url)) {
    const artigo = dados['@graph'].find(item=>item['@id']===registroPagina.mainEntity?.['@id']);
    assert.equal(artigo?.['@type'],'Article','Guia sem artigo associado em '+p.url);
    assert.equal(artigo.author['@id'],dados['@graph'].find(item=>item['@type']==='Organization')['@id']);
    assert(html.includes('property="og:type" content="article"'),'Guia sem tipo editorial em '+p.url);
  }
  if (p.url==='/o-idealizador/' || /^\/vereadores\/[^/]+\/$/.test(p.url)) {
    const pagina=dados['@graph'].find(item=>item.url===manifesto.origem+p.url);
    assert.equal(pagina?.mainEntity?.['@type'],'Person','Pessoa ausente no perfil '+p.url);
    assert.equal(pagina.mainEntity.url,manifesto.origem+p.url,'Pessoa aponta para outro perfil');
    if (p.url==='/o-idealizador/') {
      assert.equal(pagina['@type'],'ProfilePage');
      const marca=dados['@graph'].find(item=>item['@type']==='Organization');
      assert.equal(marca.founder['@id'],pagina.mainEntity['@id'],'Idealizador sem vínculo com o projeto');
      for (const rede of pagina.mainEntity.sameAs) assert(html.includes(`href="${rede}"`),'Rede social ausente no perfil');
    }
  }
  assert(!html.includes('<div id="painel"></div>'),'Conteúdo vazio');
  if (p.url==='/') {
    assert(!/<script src="\/legislativo\.js/.test(html),'A abertura carrega dados pesados antes do uso');
    assert.equal(html.includes('data-contador-salarios'),!pagamentosDesatualizados,'Contador incompatível com a conferência dos pagamentos');
    assert(html.includes('/abertura.js?v='),'Script de abertura ausente');
  }
  if (pagamentosDesatualizados && (p.url==='/' || p.url==='/contas-da-camara/')) {
    const aviso=html.match(/<aside class="notice aviso-atualizacao-financeira"[^>]*>([\s\S]*?)<\/aside>/)?.[1];
    assert(aviso?.includes('Pagamentos dos contadores'),'Aviso sobre pagamentos ausente em '+p.url);
    assert(aviso.includes(`datetime="${statusFinanceiro.pagamentos.ultimoRecorte}"`),'Última coleta financeira ausente em '+p.url);
  }
  assert(!html.includes('http://127.0.0.1'),'Endereço local publicado');
  assert(!/<a[^>]*href="#(?:vereador|sessao|contas|fontes|idealizador)(?:\/|")/.test(html),'Link de conteúdo ainda depende de hash: '+p.url);
  for (const [,url] of html.matchAll(/href="(\/[^"?#]*)(?:[?#][^"]*)?"/g)) {
    if (url.endsWith('/')||url.endsWith('.html')) assert(urls.has(url),'Link sem página: '+url+' em '+p.url);
    else assert(fs.existsSync(path.join(dist,url.slice(1))),'Arquivo ausente: '+url);
  }
  for (const [,url] of html.matchAll(/src="(\/[^"?#]*)(?:[?#][^"]*)?"/g)) {
    assert(fs.existsSync(path.join(dist,url.slice(1))),'Recurso local ausente: '+url);
  }
  const anuncios=html.match(/<script\b[^>]*src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js[^>]*>/g)||[];
  assert.equal(anuncios.length,p.publicidade ? 1 : 0,'Publicidade fora da seleção ou duplicada: '+p.url);
  assert(html.includes(`data-publicidade="${p.publicidade?'1':'0'}"`),'Seleção de publicidade sem sinalização no HTML');
  if (p.publicidade) {
    assert(!p.noindex,'Página sem indexação com publicidade');
    assert(/^\/entenda\/[^/]+\/$/.test(p.url) && html.includes('guia-exemplo'),
      'Publicidade em página sem guia com exemplo verificável: '+p.url);
    assert(anuncios[0].includes('type="text/plain"')&&anuncios[0].includes('data-publicidade'),'Publicidade deve respeitar preferências');
  }
  if (p.noindex || p.url==='/bairros-e-ruas/' || p.url.includes('/pagina/') || p.url==='/contato/' || p.url==='/privacidade/') {
    assert.equal(anuncios.length,0,'Anúncio em página vazia, de apoio ou listagem: '+p.url);
  }
  assert.equal(sitemap.includes(`<loc>${manifesto.origem+p.url}</loc>`),!p.noindex,'Mapa divergente: '+p.url);
  fontes += (html.match(/https:\/\/araras\.siscam\.com\.br\/Documentos\/Documento\//g)||[]).length;
}
assert(fontes>=territorio.pedidos.length,'Propostas não foram expostas no HTML');
assert(ler('robots.txt').includes('Sitemap: '+manifesto.origem+'/sitemap.xml'));
assert.equal(ler('ads.txt').trim(),'google.com, pub-2804798076254345, DIRECT, f08c47fec0942fa0');
const perfis=manifesto.paginas.filter(p=>/^\/vereadores\/[^/]+\/$/.test(p.url));
const legislativo=ler('legislativo.js');
const base=JSON.parse(legislativo.slice(legislativo.indexOf('=')+1).trim().replace(/;$/,''));
assert.equal(perfis.length,base.vereadores.length,'Há perfil da base oficial sem página');
assert(urls.has('/sobre/'),'Página sobre o projeto ausente');
assert(ler('sobre/index.html').includes('id="criterios-editoriais"'),'Critérios editoriais ausentes');
for (const item of analises) {
  const url = '/entenda/'+item.slug+'/';
  const pagina = manifesto.paginas.find(p=>p.url===url);
  assert(pagina && !pagina.noindex, 'Análise sem página pública '+url);
  const html = ler(pagina.arquivo);
  assert(html.includes('<time datetime="'+publicacao+'">') && html.includes('"datePublished":"'+publicacao+'"'),'Data editorial ausente');
  assert(html.includes('href="/contato/"') && /href="https:\/\/(?:araras\.siscam\.com\.br|transparencia\.tce\.sp\.gov\.br)\//.test(item.corpo),'Análise sem fonte ou contato');
  for (const indice of ['index.html','entenda/index.html']) assert(ler(indice).includes('href="'+url+'"'),'Análise inacessível em '+indice);
  for (const referencia of item.relacionadas) {
    assert(ler(referencia.slice(1)+'index.html').includes('href="'+url+'"'),'Análise ausente em '+referencia);
  }
}
assert(ler('sessoes/1842/index.html').includes('href="/sessoes/1843/"'),'Ligação entre os turnos de novembro de 2025 ausente');
for (const slug of ['indicacao-requerimento-projeto-de-lei','como-conferir-presenca-e-votos','como-entender-gastos-da-camara','como-acompanhar-pedidos-da-sua-rua']) {
  const html=ler('entenda/'+slug+'/index.html');
  assert(html.includes('guia-exemplo'),'Guia sem exemplo verificável de Araras');
}
console.log(`SEO conferido: ${manifesto.paginas.filter(p=>!p.noindex).length} páginas indexáveis, ${perfis.length} perfis, ${fontes} links de documentos, títulos únicos e sitemap consistente.`);
