const mandatos = [
  [2017, 17, 'Pedro Eliseu Sobrinho', 'https://www.araras.sp.gov.br/noticias/18328'],
  [2019, 17, 'Carlos Alberto Jacovetti', 'https://www.araras.sp.leg.br/vereador/expresidentes'],
  [2021, 18, 'Rodrigo Soares dos Santos', 'https://araras.siscam.com.br/Vereadores/Vereador/3833'],
  [2023, 18, 'Mirian Vanessa Pires Franzini', 'https://araras.sp.leg.br/noticias/camara-celebra-inauguracoes-da-casa-em-evento-historico'],
  [2025, 19, 'Rodrigo Soares dos Santos', 'https://www.araras.sp.leg.br/noticias/rodrigo-soares-e-o-novo-presidente-da-camara-municipal-de-araras']
];
const fonteAno = ano => `https://transparencia.tce.sp.gov.br/municipio/araras/${ano}/despesas`;
// Retratos da galeria oficial de ex-presidentes da Câmara.
const retratos = {
  'Pedro Eliseu Sobrinho': 'pedro-eliseu',
  'Carlos Alberto Jacovetti': 'carlos-jacovetti',
  'Rodrigo Soares dos Santos': 'rodrigo-soares',
  'Mirian Vanessa Pires Franzini': 'mirian-franzini'
};

export function galeriaPresidentes({meses, consultadoAte: fim}, {oficial, moeda, data, existeArquivo}) {
  const linhas = mandatos.filter(([inicio]) => inicio <= Number(fim.slice(0, 4))).map(([inicio, legislatura, nome, fonte]) => {
    const fimBienio = `${inicio + 1}-12-31`;
    const ate = fim < fimBienio ? fim : fimBienio;
    const periodos = [inicio, inicio + 1].flatMap(ano =>
      Array.from({length: 12}, (_, mes) => `${ano}-${String(mes + 1).padStart(2, '0')}`))
      .filter(periodo => periodo <= ate.slice(0, 7));
    const encontrados = periodos.filter(periodo => meses[periodo]?.ultimoPagamento <= ate);
    const total = encontrados.reduce((soma, periodo) => soma + meses[periodo].centavos, 0);
    const ultimo = encontrados.map(periodo => meses[periodo].ultimoPagamento).sort().at(-1);
    const classificavel = encontrados.length > 0 && (ate < fimBienio || encontrados.length === periodos.length);
    return {inicio, legislatura, nome, fonte, fimBienio, ate, periodos, encontrados, total, ultimo, classificavel};
  });
  const ordenadas = linhas.sort((a, b) => Number(b.classificavel) - Number(a.classificavel) || b.total - a.total);
  const maximo = Math.max(1, ...ordenadas.filter(linha => linha.classificavel).map(linha => linha.total));
  let posicao = 0;
  const itens = ordenadas.map(linha => {
    const {inicio, legislatura, nome, fonte, fimBienio, ate, periodos, encontrados, total, ultimo, classificavel} = linha;
    const faltantes = periodos.filter(periodo => !encontrados.includes(periodo));
    const fechado = ate === fimBienio && faltantes.length === 0;
    const ordem = classificavel ? `${++posicao}º` : '—';
    const status = !ultimo ? 'Dados a confirmar' : fechado ? 'Biênio encerrado' :
      ate < fimBienio ? 'Biênio em andamento · parcial' : 'Cobertura parcial · fora da classificação';
    const largura = classificavel ? Math.max(0, Math.round((total / maximo) * 100)) : 0;
    const retrato = retratos[nome] && `retratos-presidencias/${retratos[nome]}.webp`;
    const imagem = retrato && existeArquivo(retrato)
      ? `<img src="/${retrato}" alt="" width="52" height="52" loading="lazy" decoding="async">` : '';
    const links = [inicio, inicio + 1].filter(ano => String(ano) <= ate.slice(0, 4)).map(ano => {
      const disponiveis = encontrados.filter(periodo => periodo.startsWith(String(ano)));
      const soma = disponiveis.reduce((valor, periodo) => valor + meses[periodo].centavos, 0);
      return `<li>${oficial(String(ano), fonteAno(ano))} · ${disponiveis.length ? oficial(moeda(soma), fonteAno(ano)) : 'Sem pagamentos confirmados no recorte'}</li>`;
    }).join('');
    return `<li class="presidencia-item">
      <span class="presidencia-posicao" aria-label="${classificavel ? ordem + ' lugar' : 'Fora da classificação'}">${ordem}</span>
      <div class="presidencia-identidade"><span class="presidencia-retrato" aria-hidden="true">${imagem}</span>
      <div><h3>${oficial(nome, fonte)}</h3>
        <p>${inicio}–${inicio + 1} · ${legislatura}ª Legislatura</p><span class="presidencia-status">${status}</span>
        ${!fechado && ultimo ? `<p>Último pagamento disponível em ${oficial(data(ultimo), fonteAno(Number(ultimo.slice(0,4))))}.</p>` : ''}</div></div>
      <p class="presidencia-valor">${ultimo ? oficial(moeda(total), fonteAno(Number(ultimo.slice(0,4)))) : '—'}<small>Pagamentos da Câmara no período</small></p>
      <div class="presidencia-barra" aria-hidden="true"><span style="width:${largura}%"></span></div>
      <details class="presidencia-detalhes"><summary>Ver valores por ano e cobertura</summary>
        <ul>${links}</ul>
        ${ultimo ? `<p>Último pagamento na fonte em ${oficial(data(ultimo), fonteAno(Number(ultimo.slice(0,4))))}.</p>` : ''}
        ${faltantes.length ? `<p>Meses sem pagamentos confirmados nesta consulta · ${faltantes.join(', ')}.</p>` : ''}
      </details>
    </li>`;
  }).join('');
  return `<section id="galeria-dos-presidentes" class="radar-section presidencias" aria-labelledby="titulo-presidencias">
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
}
