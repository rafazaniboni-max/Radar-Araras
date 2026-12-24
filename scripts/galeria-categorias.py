"""Atualiza os totais por categoria da Galeria com os ZIPs detalhados do TCE-SP."""
import argparse
import csv
from datetime import datetime
from decimal import Decimal, InvalidOperation
from http.client import HTTPException
import io
import json
from pathlib import Path
import subprocess
from urllib.request import Request, urlopen
from zipfile import BadZipFile, ZipFile
from zlib import error as ErroCompressao


ORGAO = 'CÂMARA MUNICIPAL DE ARARAS'
FONTE = 'https://transparencia.tce.sp.gov.br/sites/default/files/csv/despesas-araras-{}.zip'
LIMITE_ZIP = 16 * 1024 * 1024
LIMITE_CSV = 80 * 1024 * 1024
CLASSIFICADOR = Path(__file__).resolve().with_name('classificar-despesas-galeria.mjs')
GRUPOS = ('vereadores', 'demais', 'viagens')
CAMPOS = {*GRUPOS, 'registros', 'ultimoPagamento'}


def baixar_zip(ano):
    url = FONTE.format(ano)
    pedido = Request(url, headers={'User-Agent': 'RadarAraras/2.0 (dados oficiais)'})
    with urlopen(pedido, timeout=20) as resposta:
        if resposta.geturl() != url:
            raise ValueError('Endereço do arquivo diferente da fonte oficial.')
        dados = resposta.read(LIMITE_ZIP + 1)
    if len(dados) > LIMITE_ZIP:
        raise ValueError('Arquivo acima do limite de tamanho.')
    return io.BytesIO(dados)


def extrair(arquivo, ano, meses, fim):
    lancamentos = {mes: [] for mes in meses}
    invalidos = set()
    with ZipFile(arquivo) as pacote:
        [csv_despesas] = [item for item in pacote.infolist() if item.filename.endswith('.csv')]
        if csv_despesas.file_size > LIMITE_CSV:
            raise ValueError('CSV acima do limite de tamanho.')
        with pacote.open(csv_despesas) as csv_aberto:
            linhas = csv.DictReader(io.TextIOWrapper(csv_aberto, encoding='latin1'), delimiter=';')
            for linha in linhas:
                if linha['ds_orgao'].strip() != ORGAO or linha['tp_despesa'] != 'Valor Pago':
                    continue
                mes = f"{ano}-{int(linha['mes_referencia']):02d}"
                if mes not in lancamentos:
                    continue
                try:
                    dia = datetime.strptime(linha['dt_emissao_despesa'], '%d/%m/%Y').date().isoformat()
                    if dia > fim:
                        continue
                    valor = Decimal(linha['vl_despesa'].replace('.', '').replace(',', '.')) * 100
                    if not valor.is_finite() or valor != valor.to_integral_value():
                        raise ValueError('Pagamento fora do padrão monetário.')
                    lancamentos[mes].append([dia, int(valor), linha['ds_elemento'], linha['historico_despesa']])
                except (ValueError, InvalidOperation, KeyError, TypeError, AttributeError):
                    invalidos.add(mes)
    return {mes: pagamentos for mes, pagamentos in lancamentos.items() if pagamentos and mes not in invalidos}


def confere(categorias, pagamentos):
    if not isinstance(categorias, dict) or categorias.keys() != CAMPOS:
        return False
    return (all(type(categorias[grupo]) is int for grupo in GRUPOS)
            and sum(categorias[grupo] for grupo in GRUPOS) == pagamentos['centavos']
            and type(categorias['registros']) is int and categorias['registros'] == pagamentos['registros']
            and categorias.get('ultimoPagamento') == pagamentos['ultimoPagamento'])


def classificar(lancamentos):
    processo = subprocess.run(['node', str(CLASSIFICADOR)], input=json.dumps(lancamentos),
                              capture_output=True, encoding='utf-8', timeout=30, check=True)
    return json.loads(processo.stdout)


def atualizar(destino, arquivos_anuais=None):
    destino = Path(destino)
    arquivo_categorias = destino / 'galeria-categorias.json'
    base = json.loads((destino / 'galeria-pagamentos.json').read_text(encoding='utf-8'))
    try:
        anteriores = json.loads(arquivo_categorias.read_text(encoding='utf-8'))
        if not isinstance(anteriores, dict):
            anteriores = {}
    except (FileNotFoundError, UnicodeError, ValueError):
        anteriores = {}

    categorias = {}
    pendentes = {}
    for mes, pagamentos in base['meses'].items():
        if confere(anteriores.get(mes), pagamentos):
            categorias[mes] = anteriores[mes]
        else:
            pendentes.setdefault(int(mes[:4]), []).append(mes)
    if not pendentes and categorias == anteriores:
        return

    for ano, meses in pendentes.items():
        try:
            fonte = arquivos_anuais / f'tce-{ano}.zip' if arquivos_anuais is not None else baixar_zip(ano)
            lancamentos = extrair(fonte, ano, meses, base['consultadoAte'])
            apurados = classificar(lancamentos) if lancamentos else {}
        except (OSError, ValueError, KeyError, TypeError, AttributeError, HTTPException,
                BadZipFile, ErroCompressao, csv.Error, subprocess.SubprocessError):
            print(f'Categorias da Galeria em {ano}: arquivo detalhado indisponível ou inválido.', flush=True)
            continue
        for mes in meses:
            if confere(apurados.get(mes), base['meses'][mes]):
                categorias[mes] = apurados[mes]
            else:
                print(f'Categorias da Galeria em {mes}: detalhamento ainda sem conciliação.', flush=True)

    if categorias != anteriores or not arquivo_categorias.exists():
        temporario = arquivo_categorias.with_suffix('.tmp')
        temporario.write_text(json.dumps(categorias, indent=2, sort_keys=True) + '\n', encoding='utf-8')
        temporario.replace(arquivo_categorias)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--destino', required=True, type=Path, help='Pasta com galeria-pagamentos.json.')
    parser.add_argument('--arquivos-anuais', type=Path, help='Pasta local com os ZIPs oficiais tce-AAAA.zip.')
    args = parser.parse_args()
    atualizar(args.destino, args.arquivos_anuais)
