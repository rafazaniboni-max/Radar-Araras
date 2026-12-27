"""Coleta todas as fontes oficiais e prepara uma versão candidata, sem publicar."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from hashlib import sha256
from io import BytesIO
import json
from math import ceil
from pathlib import Path
import re
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.parse import urlencode, urljoin
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from lxml import html
from pypdf import PdfReader

from importlib.util import module_from_spec, spec_from_file_location

RAIZ = Path(__file__).resolve().parents[1]


def modulo(nome):
    spec = spec_from_file_location(nome.replace('-', '_'), RAIZ / 'scripts' / f'{nome}.py')
    resultado = module_from_spec(spec)
    spec.loader.exec_module(resultado)
    return resultado


coletor = modulo('coletar-legislativo')
propostas = modulo('ler-propostas-por-autor')
classificacao = modulo('classificar-propostas')
validacao = modulo('validar-atualizacao')
historico = modulo('historico-documentos')
galeria = modulo('galeria-presidentes')
categorias_galeria = modulo('galeria-categorias')
preparacao_financeira = modulo('preparar-financas')
ETAPA_ATUAL = 'preparação'


def executar(*comando, timeout=None):
    subprocess.run([str(p) for p in comando], cwd=RAIZ, check=True, timeout=timeout)


def baixar_bytes(url):
    for tentativa in range(3):
        try:
            with urlopen(Request(url, headers={'User-Agent': 'RadarAraras/2.0 (dados oficiais)'}), timeout=35) as resposta:
                conteudo = resposta.read(50_000_001)
            if len(conteudo) > 50_000_000:
                raise ValueError('Arquivo oficial maior que o limite de leitura.')
            return conteudo
        except OSError:
            if tentativa == 2:
                raise
            time.sleep(2 * (tentativa + 1))


def coletar_relacionados(identificador, cache, pasta, fim):
    """Segue as listas oficiais menores de emendas e substitutivos, descobertas na contagem."""
    contagem_url = f'{coletor.BASE}/Vereadores/Contagem/{identificador}'
    pagina = coletor.buscar(contagem_url, cache)
    if not any(coletor.chave(coletor.texto(c)) == 'tipo' for c in pagina.xpath('//table//tr/th|//table//thead/tr/td')):
        raise ValueError(f'Contagem oficial sem tabela de tipos para o autor {identificador}.')
    tipos = {'emendas', 'substitutivos'}
    links = [a for a in pagina.xpath('//table//a[@href]') if propostas.chave(coletor.texto(a)) in tipos]
    registros, fontes = {}, [contagem_url]
    for link in links:
        endereco = urljoin(coletor.BASE, link.get('href'))
        if not endereco.startswith(f'{coletor.BASE}/Vereadores/Proposituras/{identificador}?documento='):
            raise ValueError('Endereço inesperado na lista oficial de documentos relacionados.')
        documento = re.search(r'[?&]documento=(\d+)(?:&|$)', endereco)
        if not documento:
            raise ValueError('A lista oficial não identificou o tipo de documento relacionado.')
        coletor.buscar(endereco, cache, timeout=45)
        destino = pasta / 'relacionados' / documento[1]
        destino.mkdir(parents=True, exist_ok=True)
        arquivo = destino / f'{identificador}.html'
        arquivo.write_bytes((cache/f'{sha256(endereco.encode()).hexdigest()}.html').read_bytes())
        lista = propostas.ler_perfil(arquivo, '2025-01-01', fim)
        if any(propostas.chave(r['tipo']) not in tipos for r in lista['registros']):
            raise ValueError('A lista filtrada retornou outro tipo de documento.')
        for registro in lista['registros']:
            if str(registro['id']) in registros:
                raise ValueError('Documento relacionado duplicado entre listas oficiais.')
            registros[str(registro['id'])] = registro
        fontes.append(endereco)
    return list(registros.values()), fontes


def coletar_propostas(pessoas, anteriores, cache, raw, fim):
    ids = sorted(set(anteriores) | {str(p['id']) for p in pessoas if p.get('id')})
    pasta = raw / 'propostas'
    pasta.mkdir(parents=True, exist_ok=True)
    _, registros_anteriores = historico.registros_anteriores(RAIZ / 'dist')
    fora_exercicio = {str(p['id']) for p in pessoas if p.get('id') and p.get('emExercicio') is False}

    def por_autor(identificador):
        url = f'{coletor.BASE}/Vereadores/Proposituras/{identificador}'
        arquivo = pasta / f'{identificador}.html'

        def pela_pesquisa():
            def pesquisa(pagina):
                parametros = {'AutoriaId': identificador, 'Modulo': 8, 'Pesquisa': 'Avancada',
                              'AnoInicial': 2025, 'AnoFinal': fim[:4], 'Pagina': pagina}
                endereco = f'{coletor.BASE}/Documentos/Pesquisa/74?{urlencode(parametros)}'
                pagina_html = coletor.buscar(endereco, cache)
                destino = pasta / f'{identificador}-pesquisa-{pagina}.html'
                destino.write_bytes((cache / f'{sha256(endereco.encode()).hexdigest()}.html').read_bytes())
                return pagina_html, destino
            primeira, caminho = pesquisa(1)
            total = re.search(r'(\d+)\s+registro\(s\) encontrado\(s\)', primeira.text_content())
            if not total:
                raise ValueError(f'Pesquisa oficial sem total para o autor {identificador}.')
            with ThreadPoolExecutor(max_workers=3) as paginas:
                caminhos = [caminho] + list(paginas.map(lambda pagina: pesquisa(pagina)[1], range(2, ceil(int(total[1]) / 15) + 1)))
            pesquisa_completa = propostas.ler_pesquisa(identificador, caminhos, '2025-01-01', fim)
            relacionados_anteriores = [r for r in registros_anteriores.get(identificador, [])
                                      if propostas.chave(r['tipo']) in ('emenda', 'emendas', 'substitutivo', 'substitutivos')]
            print(f'Autor {identificador}: pesquisa conferida; consultando as listas oficiais menores de emendas e substitutivos.', flush=True)
            try:
                relacionados, fontes_relacionados = coletar_relacionados(identificador, cache, pasta, fim)
            except (RuntimeError, ValueError):
                if identificador not in fora_exercicio or relacionados_anteriores:
                    raise
                pesquisa_completa['relacionadosNaoConferidos'] = True
                print(f'Autor {identificador}: fora de exercício, sem perfil integral; documentos relacionados sem confirmação nesta consulta.', flush=True)
                return pesquisa_completa
            registros = {str(r['id']): r for r in pesquisa_completa['registros']}
            registros.update({str(r['id']): r for r in relacionados})
            pesquisa_completa['registros'] = list(registros.values())
            pesquisa_completa['fontesComplementares'] = [pesquisa_completa['fonte'], *fontes_relacionados]
            pesquisa_completa['fonte'] = fontes_relacionados[0]
            return pesquisa_completa

        try:
            coletor.buscar(url, cache, timeout=45)
            arquivo.write_bytes((cache / f'{sha256(url.encode()).hexdigest()}.html').read_bytes())
            perfil = propostas.ler_perfil(arquivo, '2025-01-01', fim)
        except (RuntimeError, ValueError) as erro:
            print(f'Autor {identificador}: lista integral não conferida ({erro}); consultando a pesquisa oficial.', flush=True)
            perfil = pela_pesquisa()
        else:
            esperados = {str(r['id']) for r in registros_anteriores.get(identificador, [])
                         if r.get('acompanhamento', {}).get('estado') != 'nao_localizado'}
            faltantes = esperados - {str(r['id']) for r in perfil['registros']}
            if len(faltantes) > max(2, ceil(len(esperados) * .005)):
                print(f'Autor {identificador}: lista do perfil sem {len(faltantes)} registros anteriores; conferindo pela pesquisa oficial paginada.', flush=True)
                perfil = pela_pesquisa()
        tipos_anteriores = {str(r['id']): r['tipo'] for r in registros_anteriores.get(identificador, [])}
        for registro in perfil['registros']:
            anterior = tipos_anteriores.get(str(registro['id']))
            if anterior and propostas.tipo_canonico(anterior) == propostas.tipo_canonico(registro['tipo']):
                # Uma variação de singular/plural entre fontes não é alteração da matéria.
                registro['tipo'] = anterior
        (pasta / f'{identificador}.json').write_text(json.dumps(perfil, ensure_ascii=False), encoding='utf-8')
        print(f'Autor {identificador}: {len(perfil["registros"])} propostas lidas.', flush=True)
        return len(perfil['registros'])

    with ThreadPoolExecutor(max_workers=4) as pool:
        contagens = list(pool.map(por_autor, ids))
    print(f'Propostas coletadas em {len(ids)} perfis. {sum(contagens)} registros de autoria.', flush=True)
    return pasta


def coletar_atas(sessoes, cache, raw):
    pasta = raw / 'atas'
    pasta.mkdir(parents=True, exist_ok=True)

    def ler_sessao(sessao, tentativa):
        pagina = coletor.buscar(sessao['url'], cache)
        anexos = []
        for link in pagina.xpath("//h4/a[starts-with(@href,'/Sessoes/Documento/')]"):
            if coletor.chave(coletor.texto(link)) != 'ata':
                continue
            item = link.getparent().getparent()
            pdfs = item.xpath(".//a[contains(@href,'arquivo?') and .//*[contains(@class,'file-pdf')]]")
            if not pdfs:
                detalhe = coletor.buscar(urljoin(coletor.BASE, link.get('href')), cache)
                pdfs = detalhe.xpath("//a[contains(@href,'arquivo?') and .//*[contains(@class,'file-pdf')]]")
            anexos.extend(pdfs)
        anexos.sort(key=lambda link: 'assinado' in (link.get('title') or '').lower(), reverse=True)
        if not anexos:
            return {'id': sessao['id'], 'pdf': None}, None
        url = urljoin(coletor.BASE, anexos[0].get('href'))
        tentativa['pdf'] = url
        if not url.startswith(coletor.BASE + '/arquivo?'):
            raise ValueError('Anexo da ata fora do endereço oficial.')
        conteudo = baixar_bytes(url)
        if not conteudo.startswith(b'%PDF-'):
            raise ValueError(f'O anexo da sessão {sessao["id"]} não é um PDF.')
        leitor = PdfReader(BytesIO(conteudo))
        if not leitor.pages:
            raise ValueError('Ata sem páginas.')
        return {'id': sessao['id'], 'pdf': url}, leitor.pages[0].extract_text()

    def por_sessao(sessao):
        tentativa = {chave: sessao[chave] for chave in ('id', 'titulo', 'data', 'url')}
        try:
            resultado = ler_sessao(sessao, tentativa)
            tentativa['situacao'] = 'lida' if resultado[0]['pdf'] else 'sem_pdf_publicado'
            return resultado, tentativa
        except Exception as erro:
            tentativa.update(situacao='falha', erro=f'{type(erro).__name__}: {erro}')
            print(f'Falha na ata: {sessao["titulo"]} ({sessao["data"]}), {sessao["url"]}; PDF: {tentativa.get("pdf", "não identificado")}; {erro}', flush=True)
            return None, tentativa

    with ThreadPoolExecutor(max_workers=4) as pool:
        tentativas = list(pool.map(por_sessao, sessoes))
    diagnostico = [r[1] for r in tentativas]
    (pasta / 'diagnostico.json').write_text(json.dumps(diagnostico, ensure_ascii=False, indent=2), encoding='utf-8')
    resultados = [r[0] for r in tentativas if r[0] is not None]
    (pasta / 'downloads.json').write_text(json.dumps([r[0] for r in resultados], ensure_ascii=False), encoding='utf-8')
    textos = {r[0]['id']: r[1] for r in resultados if r[1] is not None}
    (pasta / 'primeiras-paginas.json').write_text(json.dumps(textos, ensure_ascii=False), encoding='utf-8')
    print(f'Atas oficiais baixadas e lidas em {len(textos)} de {len(sessoes)} sessões.', flush=True)
    falhas = [r for r in diagnostico if r['situacao'] == 'falha']
    if falhas:
        raise ValueError(f'Falha ao consultar {len(falhas)} ata(s). Sessões: {", ".join(r["id"] for r in falhas)}. Consulte raw/atas/diagnostico.json para os links e erros.')
    return pasta


def coletar_tce(raw, fim):
    pasta = raw / 'tcesp-desde-2025'
    pasta.mkdir(parents=True, exist_ok=True)
    periodos = [f'{ano}-{mes:02d}' for ano in range(2025, int(fim[:4]) + 1)
                for mes in range(1, 13) if f'{ano}-{mes:02d}' <= fim[:7]]

    def por_mes(periodo):
        ano, mes = periodo.split('-')
        url = f'https://transparencia.tce.sp.gov.br/api/json/despesas/araras/{ano}/{int(mes)}'
        dados = json.loads(baixar_bytes(url).decode('utf-8-sig'))
        if not isinstance(dados, list):
            raise ValueError(f'O TCE-SP retornou um arquivo inválido para {periodo}.')
        (pasta / f'{periodo}.json').write_text(json.dumps(dados, ensure_ascii=False), encoding='utf-8')
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(por_mes, periodos))
    print(f'TCE-SP consultado em {len(periodos)} meses.', flush=True)


def atualizar_financas(base, destino, raw, fim):
    """Cada fonte só substitui o conjunto financeiro que passou na conferência."""
    nomes = ('pagamentos', 'financas')
    anteriores = {nome: validacao.ler_dados(base, *validacao.ARQUIVOS[nome]) for nome in nomes}
    contas = anteriores['financas'].copy()
    recortes = validacao.recortes_financeiros(base, anteriores)
    status = {grupo: {'situacao': 'desatualizado', 'ultimoRecorte': data} for grupo, data in recortes.items()}

    def tentar(rotulo, coletar):
        try:
            coletar()
        except (OSError, ValueError, KeyError, TypeError, ArithmeticError, AttributeError, subprocess.SubprocessError) as erro:
            print(f'{rotulo}: mantida a última base aprovada ({erro}).', flush=True)
            return False
        return True

    def atualizar_grupo(grupo, coletar):
        if tentar(grupo, coletar):
            status[grupo] = {'situacao': 'atualizado', 'ultimoRecorte': fim}

    # Diretório novo evita ler exportações de uma tentativa anterior após uma falha.
    with TemporaryDirectory(prefix='financas-', dir=raw) as pasta:
        temporaria = Path(pasta)
        preparacao_financeira.AMOSTRAS = temporaria

        def betha(grupo):
            try:
                executar('node', 'scripts/coletar-financas.mjs', temporaria, temporaria, fim, grupo, timeout=420)
            finally:
                diagnostico = temporaria / f'diagnostico-financeiro-{grupo}.json'
                if diagnostico.is_file():
                    shutil.copyfile(diagnostico, raw / diagnostico.name)

        def pagamentos():
            betha('pagamentos')
            pendencias = validacao.isolar_divergencias_pagamentos(base, temporaria)
            novos = validacao.ler_dados(temporaria, *validacao.ARQUIVOS['pagamentos'])
            validacao.validar_pagamentos(anteriores['pagamentos'], novos, fim)
            (temporaria / 'pagamentos.js').replace(destino / 'pagamentos.js')
            print(f'Pagamentos pendentes, excluídos dos totais: {pendencias}', flush=True)

        def contratos():
            betha('contratos')
            novos = preparacao_financeira.contratos('2025-01-01', fim)
            validacao.validar_contratos(contas['contratos'], novos)
            contas['contratos'] = novos

        def despesas():
            novas = preparacao_financeira.montar_despesas('2025-01-01', fim)
            validacao.validar_despesas(contas['despesas'], novas['despesas'])
            contas.update(novas)

        def historico_galeria():
            nome = 'galeria-pagamentos.json'
            shutil.copyfile(base / nome, temporaria / nome)
            galeria.atualizar(temporaria / nome, temporaria / 'tcesp-desde-2025', fim)
            (temporaria / nome).replace(destino / nome)

        atualizar_grupo('pagamentos', pagamentos)
        atualizar_grupo('contratos', contratos)
        if tentar('TCE-SP', lambda: coletar_tce(temporaria, fim)):
            atualizar_grupo('despesas', despesas)
            if 'galeria' in status:
                atualizar_grupo('galeria', historico_galeria)
        if (destino / 'galeria-pagamentos.json').is_file():
            tentar('Detalhamento da Galeria', lambda: categorias_galeria.atualizar(destino))

    contas['fim'] = min(status[grupo]['ultimoRecorte'] for grupo in ('despesas', 'contratos'))
    (destino / 'financas.js').write_text(
        'globalThis.ARARAS_FINANCAS = ' + json.dumps(contas, ensure_ascii=False) + ';\n', encoding='utf-8')
    (destino / 'status-financeiro.json').write_text(
        json.dumps({'tentativa': fim, **status}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def versionar_dados(destino):
    """Cada base aprovada tem URLs próprias para evitar dados antigos no cache do navegador."""
    nomes = ('legislativo', 'auditoria-presencas', 'financas', 'pagamentos', 'propostas', 'territorio-resumo', 'historico-documentos', 'app', 'radar')
    assinatura = sha256()
    for nome in nomes:
        assinatura.update((destino / f'{nome}.js').read_bytes())
    assinatura.update((destino / 'territorio.json').read_bytes())
    for nome in ('estilos', 'radar'):
        assinatura.update((destino/f'{nome}.css').read_bytes())
    for caminho in ('navegacao.js', 'privacidade.js', 'iniciar-interativos.js', 'movimento.js', 'praca-de-araras.webp', 'seo.css', 'imagens.json', 'favicon.json', 'galeria-pagamentos.json', 'galeria-categorias.json', 'status-financeiro.json'):
        if (destino / caminho).exists():
            assinatura.update((destino / caminho).read_bytes())
    for caminho in ('templates/base.html', 'config/seo.json', 'scripts/gerar-seo.mjs', 'scripts/conteudo-cidadao.mjs',
                    'scripts/galeria-presidentes.mjs', 'scripts/leituras.mjs', 'scripts/analise-despesas.mjs',
                    'scripts/analises-locais.mjs'):
        if (RAIZ / caminho).exists():
            assinatura.update((RAIZ / caminho).read_bytes())
    versao = assinatura.hexdigest()[:20]
    arquivo = destino / 'index.html'
    texto = arquivo.read_text(encoding='utf-8')
    texto = re.sub(r'\sdata-coleta="[^"]*"', '', texto, count=1)
    texto = texto.replace('<html ', f'<html data-coleta="{versao}" ', 1)
    for nome in nomes:
        texto = re.sub(r'(<script src="' + re.escape(nome) + r'\.js)(?:\?[^"\s]*)?(" defer)', rf'\1?v={versao}\2', texto)
    texto = re.sub(r'(href="(?:estilos|radar)\.css)(?:\?[^"\s]*)?(")', rf'\1?v={versao}\2', texto)
    arquivo.write_text(texto, encoding='utf-8')
    return versao


def atualizar(trabalho, fim):
    global ETAPA_ATUAL
    destino = trabalho / 'dist'
    raw = trabalho / 'raw'
    cache = trabalho / 'cache' / 'siscam'
    raw.mkdir(parents=True, exist_ok=True)
    cache.mkdir(parents=True, exist_ok=True)
    if (destino / 'propostas').is_dir():
        for arquivo in (destino / 'propostas').glob('*.json'):
            arquivo.unlink()
    shutil.copytree(RAIZ / 'dist', destino, dirs_exist_ok=True, ignore=shutil.ignore_patterns('server', 'propostas'))
    ETAPA_ATUAL = 'sessões, presença e votos'
    executar(sys.executable, '-u', 'scripts/coletar-legislativo.py', '--inicio', '2025-01-01', '--ate', fim,
             '--cache', cache, '--saida', destino / 'legislativo.js')
    legislativo = validacao.ler_dados(destino, 'legislativo.js', 'ARARAS_LEGISLATIVO')
    anteriores = validacao.ler_dados(RAIZ / 'dist', 'propostas.js', 'ARARAS_PROPOSTAS')['perfis']
    ETAPA_ATUAL = 'propostas e histórico'
    origem_propostas = coletar_propostas(legislativo['vereadores'], anteriores, cache, raw, fim)
    acompanhamento = historico.reconciliar(RAIZ / 'dist', origem_propostas, destino, fim)
    print(f'Histórico das propostas: {acompanhamento}', flush=True)
    classificacao.publicar(origem_propostas, destino, '2025-01-01', fim)
    executar(sys.executable, 'scripts/gerar-territorio.py', '--destino', destino)
    ETAPA_ATUAL = 'atas e conferência de presença'
    pasta_atas = coletar_atas(legislativo['sessoes'], cache, raw)
    executar('node', 'scripts/auditar-presencas.js', '--site', '--dist', destino, '--atas', pasta_atas)
    ETAPA_ATUAL = 'contas da Câmara'
    atualizar_financas(RAIZ / 'dist', destino, raw, fim)
    ETAPA_ATUAL = 'validação final'
    executar(sys.executable, 'scripts/otimizar-imagens.py', '--dist', destino)
    executar(sys.executable, 'scripts/gerar-favicons.py', '--dist', destino)
    versionar_dados(destino)
    executar('node', 'scripts/gerar-seo.mjs', '--dist', destino)
    executar('node', 'scripts/conferir-seo.mjs', '--dist', destino)
    return destino, validacao.validar(RAIZ / 'dist', destino, fim)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--trabalho', type=Path, default=RAIZ / '.build' / 'atualizacao')
    args = parser.parse_args()
    trabalho = args.trabalho.resolve()
    if not trabalho.is_relative_to(RAIZ / '.build'):
        raise ValueError('A pasta temporária precisa ficar dentro de .build no projeto.')
    agora = datetime.now(ZoneInfo('America/Sao_Paulo'))
    fim = min(agora.date().isoformat(), '2028-12-31')
    relatorio = {'iniciadoEm': agora.isoformat(), 'inicio': '2025-01-01', 'fim': fim,
                 'aprovado': False, 'etapa': 'coleta e validação'}
    trabalho.mkdir(parents=True, exist_ok=True)
    referencia = {str(p.relative_to(RAIZ / 'dist')): sha256(p.read_bytes()).hexdigest()
                  for p in (RAIZ / 'dist').rglob('*') if p.is_file()}
    try:
        destino, verificacoes = atualizar(trabalho, fim)
        relatorio.update(aprovado=True, verificacoes=verificacoes, concluidoEm=datetime.now(ZoneInfo('America/Sao_Paulo')).isoformat())
        (destino / 'atualizacao.json').write_text(json.dumps(relatorio, ensure_ascii=False, indent=2), encoding='utf-8')
        print(f'COLETA APROVADA. {verificacoes["sessoes"]} sessões e {verificacoes["propostas"]} propostas. Pasta candidata {destino}', flush=True)
        return 0
    except Exception as erro:
        relatorio['etapa'] = ETAPA_ATUAL
        relatorio['erro'] = str(erro)
        print(f'PUBLICAÇÃO BLOQUEADA. {erro}', file=sys.stderr, flush=True)
        return 1
    finally:
        depois = {str(p.relative_to(RAIZ / 'dist')): sha256(p.read_bytes()).hexdigest()
                  for p in (RAIZ / 'dist').rglob('*') if p.is_file()}
        relatorio['referenciaPreservada'] = referencia == depois
        try:
            coletado = validacao.carregar(trabalho / 'dist')
            relatorio['coletado'] = {
                'vereadoresEmExercicio': sum(p['emExercicio'] for p in coletado['legislativo']['vereadores']),
                'sessoes': len(coletado['legislativo']['sessoes']),
                'propostas': coletado['territorio']['total'],
                'contratos': len(coletado['financas']['contratos']['lista']),
                'mesesDespesas': len(coletado['financas']['despesas']),
                'conferenciaPresenca': coletado['auditoria']['totais'],
            }
        except (OSError, ValueError, KeyError):
            pass
        (trabalho / 'relatorio.json').write_text(json.dumps(relatorio, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    sys.exit(main())
