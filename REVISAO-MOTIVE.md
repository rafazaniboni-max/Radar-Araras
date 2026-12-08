# Radar Araras · versão para aprovação

Preparada em 8 de dezembro de 2026 a partir de `429e6e8` do repositório Radar-Araras. Os dados vão de 1º de janeiro de 2025 a 7 de dezembro de 2026. A última coleta aprovada terminou às 08h26 do dia 7, no horário de Brasília.

## Percurso do morador

A abertura permite escolher entre procurar um lugar e consultar um vereador. O formulário de lugar abre os pedidos com datas, autores e links da Câmara. O seletor de vereador abre a ficha individual. Os links permanentes para os dois diretórios funcionam com JavaScript desativado.

No diretório, digitar parte do nome filtra os lugares inclusive sem acentos. Os controles Bairros e Ruas refinam a lista. Quem não encontra um local pode pesquisar a mesma expressão no texto das propostas.

A fotografia da praça, o logotipo e as fontes são os do projeto. Os cartões e botões têm estados de foco e os efeitos de movimento respeitam a preferência do dispositivo. Os oito destinos com publicidade habilitada no código respeitam as preferências de privacidade.

## Método e referências

O kit homologado da MOTIVE é a versão 0.1.0-1, revisão `5d807cd96702a31f75ce19e653e12a231396abb5`. As especialidades consultadas foram experiência, crescimento, qualidade e operação. A implementação usa o gerador estático, os contratos do diretório, os dados e as rotas da aplicação existente. A pesquisa de catálogo no 21st serviu de referência para o seletor da abertura. O Impeccable destacou duas bordas coloridas existentes, uma delas na sinalização de histórico documental.

As fontes variáveis Geist e Rethink Sans são servidas pelo próprio site e suas licenças acompanham a pasta `dist/tipografia`. A arte editável das prévias sociais está em `assets/capas-sociais.html`. As capas da praça e do idealizador têm 1200 × 630 pixels.

## Validação e operação

- A conferência percorreu as 973 páginas HTML do manifesto. Foram validados 971 endereços indexáveis, 15 perfis históricos e em exercício, 198 lugares e 80.458 ocorrências de links de documentos. As duas páginas marcadas com `noindex` ficam fora do sitemap.
- A validação verifica títulos únicos, canônicos, artigos e trilhas em dados estruturados, prévias sociais, links internos e correspondência das páginas com os dados. Ela não testa remotamente a disponibilidade de cada ocorrência de link externo.
- No Edge, a abertura, o diretório, as contas e a página do idealizador couberam em 320, 768, 1024 e 1440 pixels de largura. A consulta funcionou com teclado, sem acentos, sem resultados e com JavaScript desativado pelo diretório. Os testes de consentimento e do selo de conferência passaram.
- O Lighthouse 13.5 em modo celular avaliou a página inicial do pacote servido localmente com compactação e as regras de indexação de produção. Desempenho 92, acessibilidade 100, boas práticas 100 e SEO 100. A medição da maior imagem foi de 3,3 segundos e a mudança acumulada de layout foi zero. São resultados de laboratório. O servidor de aprovação acrescenta um cabeçalho para impedir a indexação da prévia.
- Em 8 de dezembro, o arquivo público `ads.txt` correspondia ao editor cadastrado. O último registro do painel privado é de 3 de dezembro, com revisão solicitada. A autorização de acesso ao navegador da conta foi recusada nesta sessão. A decisão atual do Google permanece sem confirmação.
- A coleta automática de 8 de dezembro interrompeu a etapa de validação com a mensagem “Lista de vereadores vazia”. A referência aprovada foi preservada. [Execução do robô](https://github.com/rafazaniboni-max/Radar-Araras/actions/runs/48047319016)
- Na cópia de trabalho, `python scripts/preparar-publicacao-seo.py` gera e valida a apresentação. `python scripts/promover-atualizacao.py` copia a saída aprovada para o diretório local `dist`. `python scripts/empacotar-hostinger.py` verifica o ZIP para hospedagem. Esses comandos não enviam os arquivos ao domínio.
- A prévia pode ser reaberta na pasta do projeto com `node scripts/previa-local.mjs 53145`. O servidor escuta somente no próprio computador.
- Para uma publicação aprovada, a referência de retorno é a versão de produção que estiver em vigor imediatamente antes do envio. O responsável deve usar a coleta aprovada mais recente e o fluxo de publicação existente. A conferência do domínio é uma etapa posterior ao envio. O robô continua montando o HTML a partir das mesmas fontes do projeto.
