"""Soma os eventos Valor Pago da Câmara na API do TCE-SP, por mês."""
import argparse
from collections import defaultdict
import csv
from datetime import date, datetime
from decimal import Decimal
import json
import io
from pathlib import Path
from zipfile import ZipFile


ORGAO = 'CÂMARA MUNICIPAL DE ARARAS'


def meses_ate(fim):
    return [f'{ano}-{mes:02d}' for ano in range(2017, int(fim[:4]) + 1)
            for mes in range(1, 13) if f'{ano}-{mes:02d}' <= fim[:7]]


def resumir(dados, periodo, fim):
    if not isinstance(dados, list):
        raise ValueError(f'Arquivo de despesas inválido em {periodo}.')
    pagos = [(datetime.strptime(r['dt_emissao_despesa'], '%d/%m/%Y').date().isoformat(),
              Decimal(r['vl_despesa'].replace('.', '').replace(',', '.')) * 100)
             for r in dados if r['orgao'].strip() == ORGAO and r['evento'] == 'Valor Pago']
    pagos = [(dia, valor) for dia, valor in pagos if dia <= fim]
    if not pagos:
        return None
    if any(not valor.is_finite() or valor != valor.to_integral_value() for _, valor in pagos):
        raise ValueError(f'Valor fora do padrão em {periodo}.')
    return {'centavos': int(sum(valor for _, valor in pagos)),
            'ultimoPagamento': max(dia for dia, _ in pagos), 'registros': len(pagos)}


def ler_anuais(origem, fim):
    meses = {}
    for ano in range(2017, int(fim[:4]) + 1):
        registros = defaultdict(list)
        with ZipFile(origem / f'tce-{ano}.zip') as arquivo:
            [csv_nome] = [nome for nome in arquivo.namelist() if nome.endswith('.csv')]
            with arquivo.open(csv_nome) as dados:
                for linha in csv.DictReader(io.TextIOWrapper(dados, encoding='latin1'), delimiter=';'):
                    if linha['ds_orgao'].strip() == ORGAO and linha['tp_despesa'] == 'Valor Pago':
                        periodo = f"{ano}-{int(linha['mes_referencia']):02d}"
                        registros[periodo].append({
                            'orgao': linha['ds_orgao'], 'evento': linha['tp_despesa'],
                            'dt_emissao_despesa': linha['dt_emissao_despesa'], 'vl_despesa': linha['vl_despesa']})
        for periodo, dados in registros.items():
            if periodo <= fim[:7]:
                resumo = resumir(dados, periodo, fim)
                if resumo:
                    meses[periodo] = resumo
    return meses


def atualizar(destino, dados_tce, fim):
    anteriores = json.loads(destino.read_text(encoding='utf-8'))['meses'] if destino.exists() else {}
    meses = dict(anteriores)
    periodos = meses_ate(fim)
    if dados_tce:
        for arquivo in dados_tce.glob('*.json'):
            if arquivo.stem in periodos:
                resumo = resumir(json.loads(arquivo.read_text(encoding='utf-8')), arquivo.stem, fim)
                if resumo and resumo['ultimoPagamento'] >= anteriores.get(arquivo.stem, {}).get('ultimoPagamento', ''):
                    meses[arquivo.stem] = resumo
    gravar(destino, fim, meses)


def gravar(destino, fim, meses):
    destino.write_text(json.dumps({'consultadoAte': fim, 'meses': meses}, ensure_ascii=False, indent=2, sort_keys=True) + '\n', encoding='utf-8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--destino', type=Path, required=True)
    parser.add_argument('--fim', type=date.fromisoformat, required=True)
    parser.add_argument('--arquivos-anuais', type=Path, required=True, help='Pasta com os ZIPs oficiais tce-AAAA.zip.')
    args = parser.parse_args()
    fim = args.fim.isoformat()
    gravar(args.destino, fim, ler_anuais(args.arquivos_anuais, fim))
