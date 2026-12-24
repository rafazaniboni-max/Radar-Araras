const mandatos = [
  [2017, 17, 'Pedro Eliseu Sobrinho', 'https://www.araras.sp.gov.br/noticias/18328'],
  [2019, 17, 'Carlos Alberto Jacovetti', 'https://www.araras.sp.leg.br/vereador/expresidentes'],
  [2021, 18, 'Rodrigo Soares dos Santos', 'https://araras.siscam.com.br/Vereadores/Vereador/3833'],
  [2023, 18, 'Mirian Vanessa Pires Franzini', 'https://araras.sp.leg.br/noticias/camara-celebra-inauguracoes-da-casa-em-evento-historico'],
  [2025, 19, 'Rodrigo Soares dos Santos', 'https://www.araras.sp.leg.br/noticias/rodrigo-soares-e-o-novo-presidente-da-camara-municipal-de-araras']
];
export function fontePagamentosCamara(ano, mes = 'All') {
  return `https://transparencia.tce.sp.gov.br/municipio/araras/${ano}/despesas?orgao=CAMARA%20MUNICIPAL%20DE%20ARARAS&mes=${mes}&evento=5`;
}

const fonteMes = periodo => fontePagamentosCamara(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)));
const arquivoAno = ano => `https://transparencia.tce.sp.gov.br/sites/default/files/csv/despesas-araras-${ano}.zip`;
const nomeMes = new Intl.DateTimeFormat('pt-BR', {month:'long', timeZone:'UTC'});
// Retratos da galeria oficial de ex-presidentes da Câmara.
const retratos = {
  'Pedro Eliseu Sobrinho': 'pedro-eliseu',
  'Carlos Alberto Jacovetti': 'carlos-jacovetti',
  'Rodrigo Soares dos Santos': 'rodrigo-soares',
  'Mirian Vanessa Pires Franzini': 'mirian-franzini'
};

const gruposPagamentos = [
  ['vereadores', 'salarios', 'Salários dos vereadores e suplentes', 'Subsídios e outros pagamentos de mandato identificados na folha.'],
  ['demais', 'contratos', 'Contratos e demais despesas', 'Inclui pessoal, encargos, custeio e outros pagamentos da Câmara.'],
  ['viagens', 'viagens', 'Viagens, hospedagem e alimentação', 'Deslocamentos, diárias e outros gastos identificados como despesas de viagem.']
];

function quadroDoBienio(anos, categorias, meses, {oficial, moeda, data}) {
  const pendentes = [];
  const detalhados = anos.map(({ano, disponiveis}) => ({ano, disponiveis: disponiveis.filter(periodo => {
    const resumo = meses[periodo];
    const detalhe = categorias[periodo];
    const valores = gruposPagamentos.map(([grupo]) => detalhe?.[grupo]);
    const confere = valores.every(Number.isSafeInteger) &&
      valores.reduce((soma, valor) => soma + valor, 0) === resumo.centavos &&
      detalhe.registros === resumo.registros && detalhe.ultimoPagamento === resumo.ultimoPagamento;
    if (!confere) pendentes.push(periodo);
    return confere;
  })})).filter(({disponiveis}) => disponiveis.length);
  const ultimo = detalhados.flatMap(({disponiveis}) => disponiveis.map(periodo => meses[periodo].ultimoPagamento)).sort().at(-1);
  const arquivos = anos.filter(({disponiveis}) => disponiveis.length).map(({ano}) =>
    oficial(`Arquivo de ${ano} (ZIP)`, arquivoAno(ano))).join(' · ');
  const cobertura = pendentes.length
    ? `<p>Aguardando detalhamento confirmado de ${pendentes.join(', ')}. Esses meses já entram no total da Galeria. Os quadros abaixo incluem apenas os meses conferidos.</p>`
    : '';
  const quadros = gruposPagamentos.map(([grupo, classe, titulo, descricao]) => {
    const valoresPorAno = detalhados.map(({ano, disponiveis}) => ({
      ano, valor: disponiveis.reduce((soma, periodo) => soma + categorias[periodo][grupo], 0)
    }));
    const total = valoresPorAno.reduce((soma, {valor}) => soma + valor, 0);
    const valores = valoresPorAno.map(({ano, valor}) =>
      `<li>${ano} · ${oficial(moeda(valor), fontePagamentosCamara(ano))}</li>`).join('');
    return `<article class="radar-finance-quadro radar-finance-${classe}">
      <h3>${titulo}</h3>
      <span class="radar-contador-rotulo">Pagamentos identificados no TCE-SP</span>
      <div class="radar-finance-valor">${ultimo ? moeda(total) : 'A confirmar'}</div>
      <p>${descricao}</p>
      ${valores ? `<details class="presidencia-fontes"><summary>Valores por ano e fontes oficiais</summary><ul>${valores}</ul></details>` : ''}
    </article>`;
  }).join('');
  return `<section class="radar-finance presidencia-categorias" aria-labelledby="titulo-grupos-presidencia">
    <header class="radar-bloco-titulo"><h2 id="titulo-grupos-presidencia">Pagamentos por categoria</h2>
      ${ultimo ? `<p>Último pagamento detalhado pelo TCE-SP em ${oficial(data(ultimo), fonteMes(ultimo.slice(0, 7)))}.</p>` : ''}
      ${cobertura}
    </header>
    ${quadros}
    <div class="radar-finance-rodape"><p>${pendentes.length ? '' : 'Os três quadros somam o total do biênio na Galeria. '}O Radar aplica os critérios dos Contadores às rubricas e descrições do TCE-SP. Os links dos valores anuais mostram os lançamentos da Câmara.</p>
    <p>Os Contadores da página inicial usam o portal da Câmara. Os totais podem diferir pela cobertura e pelas datas das duas fontes. A Câmara também divulga um ${oficial('relatório mensal de viagens','https://www.araras.sp.leg.br/Pagina/Listar/605')} com valores próprios.</p>
    <p>Dados detalhados do TCE-SP · ${arquivos}</p></div>
  </section>`;
}

export function galeriaPresidentes({meses, consultadoAte: fim}, {oficial, moeda, data, existeArquivo, categoriasPresidencias}) {
  const linhas = mandatos.filter(([inicio]) => inicio <= Number(fim.slice(0, 4))).map(([inicio, legislatura, nome, fonte]) => {
    const fimBienio = `${inicio + 1}-12-31`;
    const ate = fim < fimBienio ? fim : fimBienio;
    const periodos = [inicio, inicio + 1].flatMap(ano =>
      Array.from({length: 12}, (_, mes) => `${ano}-${String(mes + 1).padStart(2, '0')}`))
      .filter(periodo => periodo <= ate.slice(0, 7));
    const encontrados = periodos.filter(periodo => meses[periodo]?.ultimoPagamento <= ate);
    const anos = [inicio, inicio + 1].filter(ano => String(ano) <= ate.slice(0, 4)).map(ano => {
      const disponiveis = encontrados.filter(periodo => periodo.startsWith(String(ano)));
      const soma = disponiveis.reduce((valor, periodo) => valor + meses[periodo].centavos, 0);
      return {ano, disponiveis, soma};
    });
    const total = anos.reduce((soma, {soma: valor}) => soma + valor, 0);
    const ultimo = encontrados.map(periodo => meses[periodo].ultimoPagamento).sort().at(-1);
    const faltantes = periodos.filter(periodo => !encontrados.includes(periodo));
    const fechado = ate === fimBienio && faltantes.length === 0;
    const classificavel = encontrados.length > 0 && (ate < fimBienio || encontrados.length === periodos.length);
    const status = !ultimo ? 'Dados a confirmar' : fechado ? 'Biênio encerrado' :
      ate < fimBienio ? 'Biênio em andamento · parcial' : 'Cobertura parcial · fora da classificação';
    const periodo = `${inicio}–${inicio + 1}`;
    const url = `/contas-da-camara/presidencias/${inicio}-${inicio + 1}/`;
    return {inicio, legislatura, nome, fonte, periodo, url, anos, faltantes, fechado, total, ultimo, classificavel, status};
  });
  const detalhes = linhas.map(({inicio, legislatura, nome, fonte, periodo, url, anos, faltantes, total, ultimo, status}) => {
    const titulo = `Pagamentos da Câmara de Araras em ${periodo} | Radar Araras`;
    const descricao = `Confira os pagamentos da Câmara Municipal de Araras em ${periodo}, biênio de ${nome}, com totais por ano e mês e links para os registros oficiais do TCE-SP.`;
    const porAno = anos.map(({ano, disponiveis, soma}) => {
      const pagamentos = disponiveis.map(mes => {
        const rotulo = nomeMes.format(new Date(`${mes}-01T12:00:00Z`));
        return `<li>${oficial(`${rotulo} · ${moeda(meses[mes].centavos)}`, fonteMes(mes))}</li>`;
      }).join('');
      return `<section class="seo-texto"><h2>${ano}</h2>
        <p>${disponiveis.length ? `<strong>${oficial(moeda(soma), fontePagamentosCamara(ano))}</strong> em pagamentos nos meses conferidos.` : 'Sem pagamentos confirmados no recorte.'}</p>
        <p>${oficial(`Ver lançamentos de ${ano} no TCE-SP`, fontePagamentosCamara(ano))}</p>
        ${pagamentos ? `<h3>Pagamentos por mês</h3><ul>${pagamentos}</ul>` : ''}
      </section>`;
    }).join('');
    const categorias = categoriasPresidencias && ultimo ? quadroDoBienio(anos, categoriasPresidencias, meses, {oficial, moeda, data}) : '';
    const corpo = `<a class="back" href="/#galeria-dos-presidentes">Voltar à Galeria dos Presidentes</a>
      <header class="page-intro"><h1>Pagamentos da Câmara de Araras em ${periodo}</h1>
        <p>${oficial(nome, fonte)} · ${legislatura}ª Legislatura · ${status}</p>
      </header>${categorias}
      <section class="resumo-consulta" aria-label="Total e cobertura do biênio">
        <h2>${ultimo ? moeda(total) : 'Dados a confirmar'}</h2>
        <p>Pagamentos da Câmara Municipal no biênio da Mesa eleita em ${inicio}, incluindo períodos de substituição na Presidência. A soma usa os registros “Valor Pago” do TCE-SP, em valores nominais.</p>
        ${ultimo ? `<p>Último pagamento nos dados do Radar em ${oficial(data(ultimo), fonteMes(ultimo.slice(0, 7)))}.</p>` : ''}
        ${faltantes.length ? `<p>Meses sem pagamentos confirmados nesta consulta · ${faltantes.join(', ')}.</p>` : ''}
        <p>Os links abaixo abrem a tabela do TCE-SP com o órgão Câmara Municipal de Araras e o evento Pagamento já selecionados. O cabeçalho “Despesa Total” do TCE-SP continua mostrando o consolidado do município. A fonte oficial pode incluir lançamentos posteriores à coleta do Radar.</p>
      </section>${porAno}`;
    return {url, titulo, descricao, corpo};
  });
  const ordenadas = linhas.sort((a, b) => Number(b.classificavel) - Number(a.classificavel) || b.total - a.total);
  const maximo = Math.max(1, ...ordenadas.filter(linha => linha.classificavel).map(linha => linha.total));
  let posicao = 0;
  const itens = ordenadas.map(({legislatura, nome, fonte, periodo, url, anos, faltantes, fechado, total, ultimo, classificavel, status}) => {
    const ordem = classificavel ? `${++posicao}º` : '—';
    const largura = classificavel ? Math.max(0, Math.round((total / maximo) * 100)) : 0;
    const retrato = retratos[nome] && `retratos-presidencias/${retratos[nome]}.webp`;
    const imagem = retrato && existeArquivo(retrato)
      ? `<img src="/${retrato}" alt="" width="52" height="52" loading="lazy" decoding="async">` : '';
    const links = anos.map(({ano, disponiveis, soma}) =>
      `<li>${ano} · ${disponiveis.length ? oficial(moeda(soma), fontePagamentosCamara(ano)) : 'Sem pagamentos confirmados no recorte'}</li>`).join('');
    return `<li class="presidencia-item">
      <span class="presidencia-posicao" aria-label="${classificavel ? ordem + ' lugar' : 'Fora da classificação'}">${ordem}</span>
      <div class="presidencia-identidade"><span class="presidencia-retrato" aria-hidden="true">${imagem}</span>
      <div><h3>${oficial(nome, fonte)}</h3>
        <p>${periodo} · ${legislatura}ª Legislatura</p><span class="presidencia-status">${status}</span>
        ${!fechado && ultimo ? `<p>Último pagamento disponível em ${oficial(data(ultimo), fonteMes(ultimo.slice(0, 7)))}.</p>` : ''}</div></div>
      <p class="presidencia-valor">${ultimo ? `<a href="${url}" aria-label="${moeda(total)} · ver pagamentos da Câmara em ${periodo}">${moeda(total)}</a>` : '—'}<small>Pagamentos da Câmara no período</small></p>
      <div class="presidencia-barra" aria-hidden="true"><span style="width:${largura}%"></span></div>
      <details class="presidencia-detalhes"><summary>Ver valores por ano e cobertura</summary>
        <ul>${links}</ul>
        ${ultimo ? `<p><a href="${url}">Ver pagamentos por mês e fontes oficiais</a></p>` : ''}
        ${faltantes.length ? `<p>Meses sem pagamentos confirmados nesta consulta · ${faltantes.join(', ')}.</p>` : ''}
      </details>
    </li>`;
  }).join('');
  const html = `<section id="galeria-dos-presidentes" class="radar-section presidencias" aria-labelledby="titulo-presidencias">
    <header class="radar-bloco-titulo"><p class="radar-chamada">Galeria dos Presidentes</p><h2 id="titulo-presidencias">O Custo de Cada Presidência</h2>
    <p>Confira o ranking de despesas da Câmara Municipal de Araras, compare os valores por gestão e descubra quanto custou cada presidência aos cofres públicos.</p></header>
    <ol class="presidencias-lista">${itens}</ol>
    <p class="presidencias-nota">Os valores são nominais, sem correção pela inflação. Cada linha reúne os pagamentos da Câmara no biênio da Mesa eleita, incluindo períodos com substituição temporária. A posição do biênio em andamento é provisória.</p>
    <div class="presidencias-mais">
      <details class="details-row"><summary>Como calculamos o ranking</summary>
        <p>Somamos os lançamentos classificados como “Valor Pago” para a Câmara Municipal de Araras nos meses de referência da API do TCE-SP. Os valores negativos publicados nessa categoria entram com seu sinal. Os valores cobrem o órgão inteiro, incluindo pessoal, custeio e investimentos, e podem refletir compromissos assumidos em períodos anteriores. A base do Tribunal tem calendário próprio de divulgação. Os contadores de despesas acima usam a exportação Betha da Câmara.</p>
        <p>Em 2018, Pedro Eliseu Sobrinho, Carlos Alberto Jacovetti e Anete Monteiro dos Santos Casagrande exerceram a Presidência em momentos diferentes. O recorte mantém juntos os pagamentos de 2017–2018, o biênio da Mesa eleita em 2017. ${oficial('Registro oficial de substituição em 2018','https://araras.sp.leg.br/Noticia/Visualizar/4921')}</p>
        <p>${oficial('Documentação dos dados do TCE-SP','https://transparencia.tce.sp.gov.br/apis')} · ${oficial('Baixar os totais mensais do ranking','/galeria-pagamentos.json')} · ${oficial('Galeria oficial e fonte dos retratos','https://www.araras.sp.leg.br/vereador/expresidentes')}</p>
      </details>
      <details class="details-row"><summary>O que faz a Presidência da Câmara?</summary>
        <p>Os vereadores elegem a Mesa Diretora. A Presidência dirige os trabalhos legislativos e administrativos da Câmara e representa o Legislativo.</p>
        <ul>
          <li><strong>Trabalhos legislativos.</strong> Preside sessões, conduz debates e votações, organiza a pauta e aplica o Regimento Interno.</li>
          <li><strong>Administração.</strong> Dirige os serviços da Câmara e pratica atos de gestão dentro das competências legais.</li>
          <li><strong>Finanças.</strong> Autoriza despesas da Câmara e encaminha a prestação de contas ao Tribunal de Contas. A Mesa tem atribuições próprias, entre elas apresentar balancetes ao Plenário.</li>
          <li><strong>Representação.</strong> Representa a Câmara em juízo e nas relações institucionais.</li>
          <li><strong>Articulação.</strong> Coordena o diálogo parlamentar na condução dos trabalhos. As decisões sobre projetos cabem ao Plenário.</li>
          <li><strong>Fiscalização.</strong> Conduz os procedimentos regimentais. A fiscalização da Prefeitura é exercida pela Câmara, com participação dos vereadores e das comissões.</li>
          <li><strong>Transparência.</strong> Faz publicar os atos da Mesa e os textos que a Presidência promulga, nos casos previstos na Lei Orgânica.</li>
          <li><strong>Substituição do prefeito.</strong> A Lei Orgânica prevê a convocação da Presidência nos casos dos arts. 57 e 58.</li>
        </ul>
        <p>O Regimento define as hipóteses em que a Presidência vota, como na eleição da Mesa e no desempate quando ainda não tiver votado.</p>
        <p>${oficial('Lei Orgânica de Araras','https://araras.siscam.com.br/arquivo?Id=132971')} · ${oficial('Regimento Interno e alterações','https://araras.siscam.com.br/Documentos/Documento/83004')}</p>
      </details>
    </div>
  </section>`;
  return {html, detalhes};
}
