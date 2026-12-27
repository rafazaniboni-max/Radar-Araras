export const analiseDespesas = {
  slug: 'pagamentos-camara-2024',
  tema: 'Contas da Câmara',
  relacionadas: ['/contas-da-camara/', '/contas-da-camara/presidencias/2023-2024/', '/entenda/gastos-camara-2023-2024/'],
  titulo: 'Por que os pagamentos da Câmara de Araras dobraram em 2024?',
  resumo: 'Obras, instalações e bens permanentes responderam por 54,2% do aumento em relação a 2023. Oito pagamentos mostram quanto saiu para as mudanças no plenário.',
  corpo: `
    <p>A Câmara de Araras pagou R$ 7.419.345,40 em 2023 e R$ 14.955.290,35 em 2024, segundo os registros do Tribunal de Contas do Estado de São Paulo (TCE-SP). Dos R$ 7.535.944,95 a mais no segundo ano, <strong>R$ 4.084.078,59 vieram do aumento dos pagamentos por obras, instalações e bens permanentes</strong>. Isso representa 54,2% da diferença entre os anos.</p>
    <p>O que mudou para quem frequenta a Câmara? No fim do biênio, a Casa <a href="https://araras.sp.leg.br/noticias/camara-celebra-inauguracoes-da-casa-em-evento-historico">anunciou a inauguração do plenário, do anexo legislativo e da sala da TV Câmara</a>, entre outros espaços. Para saber quanto foi pago pelas intervenções no plenário, é preciso separar as obras que aparecem juntas na mesma conta.</p>

    <h2>Quanto foi para o plenário?</h2>
    <p>O <a href="https://araras.sp.leg.br/Arquivos/Licitacoes/1724767280949-17.pdf">edital do processo 47/2024 da Câmara (PDF)</a> reuniu no mesmo projeto a melhoria da acústica, a adaptação do espaço para a TV Câmara e obras de acessibilidade. Nos registros do Tribunal, a descrição desses serviços aparece associada ao contrato 27/2024.</p>
    <p>O Radar encontrou oito pagamentos vinculados a esse contrato de outubro a dezembro de 2024. Juntos, somaram <strong>R$ 1.820.154,70</strong>.</p>
    <figure class="guia-exemplo">
    <figcaption>Os oito pagamentos do plenário por empenho</figcaption>
    <ul>
      <li>O empenho 421-2024 teve quatro pagamentos que somaram R$ 1.584.000,00.</li>
      <li>O empenho 496-2024, referente a um aditivo, teve dois pagamentos que somaram R$ 176.206,10.</li>
      <li>Os empenhos 547-2024 e 548-2024, ligados ao segundo aditivo, somaram R$ 59.948,60.</li>
    </ul>
    </figure>
    <p>Esses registros não separam o preço de cada melhoria. Para saber quanto custou a acessibilidade, por exemplo, o morador pode pedir à Câmara as planilhas de medição do contrato 27/2024 e dos aditivos. Elas permitem conferir quais serviços foram medidos, em que quantidade e por qual preço.</p>

    <h2>Como a conta se encaixa no total do ano</h2>
    <p>Os pagamentos do plenário já estão incluídos nos R$ 2.543.480,25 registrados em 2024 como obras e instalações. Na mesma categoria, outros R$ 539.381,68 correspondem à ampliação da Câmara, vinculada ao contrato 04/2024. Em 2023, a base consultada não traz pagamentos nessa categoria.</p>
    <p>Os equipamentos e materiais permanentes passaram de R$ 100.469,58 para R$ 1.641.067,92. Entre os pagamentos de 2024 estão R$ 525 mil em veículos e R$ 537.603,00 em equipamentos de processamento de dados. Descontado o valor do ano anterior, a alta dos bens permanentes foi de R$ 1.540.598,34.</p>
    <p>E os outros 45,8% do aumento? A conta de vencimentos e salários, código 31901101, cresceu R$ 1.587.311,80. Ela é separada dos subsídios dos agentes políticos, código 31901175. Estes subiram R$ 63.031,31. As demais contas, somadas as altas e quedas, acrescentaram R$ 1.801.523,25.</p>

    <h2>Como conferir os cálculos</h2>
    <p>Na <a href="/contas-da-camara/presidencias/2023-2024/">página do biênio 2023–2024</a>, escolha um mês para consultar os lançamentos no TCE-SP. Para refazer a comparação anual, baixe os arquivos de despesas detalhadas do Tribunal de <a href="https://transparencia.tce.sp.gov.br/sites/default/files/csv/despesas-araras-2023.zip">2023 (ZIP)</a> e <a href="https://transparencia.tce.sp.gov.br/sites/default/files/csv/despesas-araras-2024.zip">2024 (ZIP)</a>.</p>
    <p>Filtramos o órgão Câmara Municipal de Araras e o tipo “Valor Pago”. Somamos os 1.107 registros de 2023 e os 1.081 de 2024, preservando os valores negativos. Para as obras e instalações, selecionamos os códigos que começam com 449051 na coluna <code>ds_elemento</code>. Para os equipamentos e materiais permanentes, usamos 449052. Os números dos empenhos estão na coluna <code>nr_empenho</code>.</p>
    <p>Os valores são nominais, sem correção pela inflação. O ano do pagamento pode ser diferente do ano da contratação. Como reformas e compras de equipamentos podem se concentrar em poucos meses, o total de 2024, por si só, não permite prever o custo anual de funcionamento da Câmara.</p>
  `
};
