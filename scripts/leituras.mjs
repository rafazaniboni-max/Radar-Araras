/** Leituras sobre a base aprovada. As apurações datadas têm recorte fixo. */
import {analisesLocais} from './analises-locais.mjs';
import {analiseDespesas} from './analise-despesas.mjs';

export const analises = [analiseDespesas, ...analisesLocais];
export const publicacao = '2026-12-27';
const caminho = item => `/entenda/${item.slug}/`;

export function destaques(escapar, inicio = false) {
  return `<section class="leituras" aria-labelledby="titulo-analises">
    <header><h2 id="titulo-analises">Análises do Radar</h2>
      ${inicio ? '<a href="/entenda/">Todas as análises e guias <span aria-hidden="true">→</span></a>' : '<a href="/sobre/#criterios-editoriais">Como apuramos</a>'}
    </header>
    <div class="leituras-colunas">${analises.map(item => `<article>
      <p class="leituras-tema">${escapar(item.tema)}</p>
      <h3><a href="${caminho(item)}">${escapar(item.titulo)}</a></h3>
      <p>${escapar(item.resumo)}</p>
    </article>`).join('')}</div>
  </section>`;
}

export function materia(item, escapar, data) {
  const outras = analises.filter(a => a !== item);
  return `<article class="seo-texto leitura">
    <header class="page-intro">
      <p class="leituras-tema">${escapar(item.tema)}</p>
      <h1>${escapar(item.titulo)}</h1>
      <p>${escapar(item.resumo)}</p>
      <p class="leitura-credito">Por <a href="/sobre/#criterios-editoriais">Radar Araras</a> · Publicado em <time datetime="${publicacao}">${data(publicacao)}</time></p>
    </header>
    ${item.corpo}
    <footer><p><a href="/fontes/">Fontes e método de coleta</a> · <a href="/contato/">Informar uma correção</a></p>
      <h2>Leia também</h2><ul>${outras.map(a => `<li><a href="${caminho(a)}">${escapar(a.titulo)}</a></li>`).join('')}</ul>
      <a href="/entenda/">Todas as análises e guias</a></footer>
  </article>`;
}

export const criterios = `<section id="criterios-editoriais">
  <h2>Como apuramos as análises</h2>
  <p>As <a href="/entenda/">análises do Radar</a> partem de uma pergunta sobre Araras. Para saber quanto saiu do caixa para o plenário, por exemplo, procuramos os empenhos associados ao contrato, somamos os pagamentos e comparamos o resultado com a despesa do ano. O leitor encontra os filtros, o período e os links usados para refazer a conta.</p>
  <p>Usamos ferramentas de inteligência artificial para organizar registros, comparar documentos e redigir os textos. A assinatura Radar Araras identifica as análises do projeto. Cada matéria traz a data da publicação e distingue o que o documento comprova das questões que ainda precisam de resposta. Os valores e resultados citados se referem ao período investigado. Uma nova coleta atualiza as consultas do site, sem mudar automaticamente o texto de uma análise datada.</p>
  <p>Os exemplos dos guias e os resumos de sessões e lugares são calculados a partir dos dados disponíveis. O mural reúne contribuições de leitores. Para questionar um cálculo ou apontar uma mudança na fonte, <a href="/contato/">envie a página e o documento correspondente</a>.</p>
</section>`;

// Um link de documento em comum permite acompanhar uma matéria entre sessões.
// Nunca atribuir votos individuais a partir de presença ou de um resultado coletivo.
export function cruzarSessoes(sessoes, {escapar, oficial, data, secreta}) {
  const porDocumento = new Map();
  for (const s of sessoes) for (const voto of s.votacoes) {
    if (!/^https:\/\/araras\.siscam\.com\.br\/Documentos\/Documento\/\d+$/.test(voto.url)) continue;
    if (!porDocumento.has(voto.url)) porDocumento.set(voto.url, []);
    porDocumento.get(voto.url).push({s, voto});
  }
  function placar(v) {
    if (secreta(v) || v.tipo !== 'Nominal' || !v.votos?.length) return '';
    const contar = situacao => v.votos.filter(r => r.situacao === situacao).length;
    const sim = contar('A favor'), nao = contar('Contra'), ab = contar('Abstenção');
    return ` · ${sim} a favor, ${nao} contra e ${ab} ${ab === 1 ? 'abstenção' : 'abstenções'}`;
  }
  return sessao => {
    const documentos = [...new Set(sessao.votacoes.map(v => v.url))];
    const grupos = documentos.map(url => porDocumento.get(url))
      .filter(grupo => grupo?.some(({s}) => s.id !== sessao.id));
    if (!grupos.length) return '';
    return `<section class="resumo-consulta comparacao-votos">
      <h2>Como a mesma matéria foi votada em outras sessões</h2>
      <p>O Radar cruzou as fichas pelo link do documento na Câmara. Cada linha mostra uma votação. O placar nominal conta votos a favor, contrários e abstenções. A ficha da sessão identifica também quem estava ausente ou não votou.</p>
      ${grupos.map(grupo => {
        const ordem = [...grupo].sort((a,b) => a.s.data.localeCompare(b.s.data) || Number(a.s.id)-Number(b.s.id));
        const primeira = ordem[0].voto;
        return `<details><summary>${escapar(primeira.titulo)}</summary>
          <p>${escapar(primeira.assunto)} <a href="${escapar(primeira.url)}">Documento oficial</a></p>
          <ul>${ordem.map(({s,voto}) => `<li>${s.id === sessao.id ? '<strong>Nesta sessão</strong>' : `<a href="/sessoes/${s.id}/">${escapar(s.titulo)}</a>`} · ${oficial(data(s.data),s.url)} · ${escapar(voto.fase || voto.tipo)} · ${escapar(voto.resultado || 'sem resultado publicado')}${placar(voto)}</li>`).join('')}</ul>
          </details>`;
      }).join('')}
      <p><a href="/entenda/como-conferir-presenca-e-votos/">Entenda a diferença entre chamada e voto</a>.</p>
    </section>`;
  };
}

export function temasDoLocal(lista, local, {escapar, oficial, data}) {
  const temas = new Map();
  for (const p of lista) for (const tema of new Set(p.temas || [])) {
    if (!temas.has(tema)) temas.set(tema, []);
    temas.get(tema).push(p);
  }
  const ordem = [...temas].filter(([,itens]) => itens.length >= 2)
    .sort((a,b) => b[1].length - a[1].length || a[0].localeCompare(b[0],'pt-BR'));
  if (!ordem.length) return '';
  const ficha = p => oficial(data(p.data), 'https://araras.siscam.com.br/Documentos/Documento/' + p.id);
  return `<section class="resumo-consulta temas-local"><h2>Assuntos recorrentes em ${escapar(local.nome)}</h2>
    <p>O Radar agrupou as menções a este local pelo assunto dos documentos. Abra as datas para comparar o endereço e a providência pedida.</p>
    <ul>${ordem.map(([tema,itens]) => {
      const datas = [...itens].sort((a,b) => a.data.localeCompare(b.data) || Number(a.id)-Number(b.id));
      const dias = new Set(datas.map(p => p.data)).size;
      const periodo = dias === 1 ? `no mesmo dia, ${ficha(datas[0])}` :
        `em ${dias} datas, de ${ficha(datas[0])} a ${ficha(datas.at(-1))}`;
      return `<li><strong>${escapar(tema)}</strong> · ${itens.length} documentos ${periodo}.</li>`;
    }).join('')}</ul>
    <p>Entram aqui os temas identificados em pelo menos dois documentos. Um documento pode tratar de mais de um tema. Os pedidos podem se referir a trechos diferentes. <a href="/entenda/como-acompanhar-pedidos-da-sua-rua/">Veja como conferir o andamento de um pedido</a>.</p></section>`;
}
