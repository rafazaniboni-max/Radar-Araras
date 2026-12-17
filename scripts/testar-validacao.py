"""Testa se arquivos incompletos e valores anormais são recusados sem alterar a referência."""

from datetime import date, timedelta
import hashlib
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

RAIZ = Path(__file__).resolve().parents[1]
spec = spec_from_file_location('validacao', RAIZ / 'scripts' / 'validar-atualizacao.py')
validacao = module_from_spec(spec)
spec.loader.exec_module(validacao)
spec_atualizacao = spec_from_file_location('atualizacao', RAIZ / 'scripts' / 'atualizar-site.py')
atualizacao = module_from_spec(spec_atualizacao)
spec_atualizacao.loader.exec_module(atualizacao)


def assinatura(pasta):
    return {str(p.relative_to(pasta)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in pasta.rglob('*') if p.is_file()}


class BloqueioDeColeta(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        (RAIZ / '.build').mkdir(exist_ok=True)
        cls.base = RAIZ / 'dist'
        cls.original = assinatura(cls.base)
        cls.dados = validacao.carregar(cls.base)
        cls.fim = cls.dados['legislativo']['fim']

    def setUp(self):
        self.temporario = tempfile.TemporaryDirectory(dir=RAIZ / '.build')
        self.candidata = Path(self.temporario.name) / 'dist'
        shutil.copytree(self.base, self.candidata, ignore=shutil.ignore_patterns('server'))
        self.addCleanup(self.temporario.cleanup)

    def alterar(self, nome, operacao):
        arquivo, variavel = validacao.ARQUIVOS[nome]
        dados = validacao.ler_dados(self.candidata, arquivo, variavel)
        operacao(dados)
        (self.candidata / arquivo).write_text(f'globalThis.{variavel} = {json.dumps(dados, ensure_ascii=False)};\n', encoding='utf-8')

    def reprovar(self):
        with self.assertRaises(ValueError):
            validacao.validar(self.base, self.candidata, self.fim)
        self.assertEqual(assinatura(self.base), self.original)

    def test_versao_completa_e_aceita(self):
        resultado = validacao.validar(self.base, self.candidata, self.fim)
        self.assertEqual(resultado['propostas'], self.dados['territorio']['total'])

    def test_relatorio_nao_inclui_o_hash_da_propria_versao_anterior(self):
        (self.candidata / 'atualizacao.json').write_text('{"fim":"2026-11-16"}', encoding='utf-8')
        resultado = validacao.validar(self.base, self.candidata, self.fim)
        self.assertNotIn('atualizacao.json', resultado['sha256'])
        self.assertEqual(resultado['sha256']['index.html'], hashlib.sha256((self.candidata / 'index.html').read_bytes()).hexdigest())

    def test_sessao_ausente_e_bloqueada(self):
        self.alterar('legislativo', lambda dados: dados['sessoes'].pop())
        self.reprovar()

    def test_proposta_ausente_e_bloqueada(self):
        arquivo = next((self.candidata / 'propostas').glob('*.json'))
        linhas = json.loads(arquivo.read_text(encoding='utf-8'))
        linhas.pop()
        arquivo.write_text(json.dumps(linhas, ensure_ascii=False), encoding='utf-8')
        self.reprovar()

    def test_valor_financeiro_exagerado_e_bloqueado(self):
        self.alterar('pagamentos', lambda dados: dados['totais'].__setitem__('vereadores', 10**15))
        self.reprovar()

    def test_valor_financeiro_menor_e_bloqueado(self):
        self.alterar('pagamentos', lambda dados: dados['totais'].__setitem__('vereadores', 0))
        self.reprovar()

    def test_falha_nos_pagamentos_nao_bloqueia_a_publicacao_legislativa(self):
        novo_fim = (date.fromisoformat(self.fim) + timedelta(days=1)).isoformat()
        raw = self.candidata.parent
        recortes = validacao.recortes_financeiros(self.base, self.dados)
        tentativas = []

        def executar(*comando, timeout=None):
            grupo = comando[-1]
            tentativas.append(grupo)
            if grupo == 'pagamentos':
                raise subprocess.CalledProcessError(1, comando)

        with (patch.object(atualizacao, 'executar', side_effect=executar),
              patch.object(atualizacao.preparacao_financeira, 'contratos', return_value=self.dados['financas']['contratos']),
              patch.object(atualizacao, 'coletar_tce', side_effect=OSError('Fonte indisponível'))):
            atualizacao.atualizar_financas(self.base, self.candidata, raw, novo_fim)

        for nome, chave in [('legislativo', 'fim'), ('propostas', 'fim'), ('auditoria', 'recorte')]:
            self.alterar(nome, lambda dados: dados.__setitem__(chave, novo_fim))

        self.assertEqual(tentativas, ['pagamentos', 'contratos'])
        resultado = validacao.validar(self.base, self.candidata, novo_fim)
        status = resultado['statusFinanceiro']
        self.assertEqual(status['tentativa'], novo_fim)
        self.assertEqual(status['pagamentos'], {'situacao': 'desatualizado', 'ultimoRecorte': recortes['pagamentos']})
        self.assertEqual(status['contratos'], {'situacao': 'atualizado', 'ultimoRecorte': novo_fim})
        self.assertEqual(status['despesas'], {'situacao': 'desatualizado', 'ultimoRecorte': recortes['despesas']})
        self.assertEqual((self.candidata / 'pagamentos.js').read_bytes(), (self.base / 'pagamentos.js').read_bytes())
        self.assertIn('status-financeiro.json', resultado['sha256'])

        for script in ['gerar-seo.mjs', 'conferir-seo.mjs']:
            subprocess.run(['node', f'scripts/{script}', '--dist', str(self.candidata)], cwd=RAIZ, check=True)

        self.alterar('pagamentos', lambda dados: dados['totais'].__setitem__('vereadores', 0))
        with self.assertRaisesRegex(ValueError, 'histórico de pagamentos preservado foi alterado'):
            validacao.validar(self.base, self.candidata, novo_fim)

    def test_data_incorreta_e_bloqueada(self):
        self.alterar('propostas', lambda dados: dados.__setitem__('fim', '2024-12-31'))
        self.reprovar()

    def test_ata_anterior_ausente_e_bloqueada(self):
        self.alterar('auditoria', lambda dados: dados['sessoes'].pop(next(iter(dados['sessoes']))))
        self.reprovar()


if __name__ == '__main__':
    unittest.main(verbosity=2)
