from copy import deepcopy
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import unittest
import json
import tempfile

spec=spec_from_file_location('validacao',Path(__file__).with_name('validar-atualizacao.py'))
m=module_from_spec(spec);spec.loader.exec_module(m)


class ConferenciaFinanceira(unittest.TestCase):
    def reconciliar(self, base, nova):
        with tempfile.TemporaryDirectory() as pasta:
            anterior = Path(pasta) / 'base'
            atual = Path(pasta) / 'nova'
            for destino, dados in [(anterior, base), (atual, nova)]:
                destino.mkdir()
                (destino / 'pagamentos.js').write_text(
                    'globalThis.ARARAS_PAGAMENTOS = ' + json.dumps(dados) + ';', encoding='utf-8')
            m.isolar_divergencias_pagamentos(anterior, atual)
            dados = m.ler_dados(atual, 'pagamentos.js', 'ARARAS_PAGAMENTOS')
            m.conferir_empenhos(base, dados)
            return dados

    def test_pagamento_e_anulacao_que_deixam_de_aparecer_viram_pendencia(self):
        base = self.dados()
        id = '1/2026'
        base['empenhosConferidos'][id]['anulacoesPagamento'] = [
            {'data':'2026-11-18', 'motivo':'Devolução do pagamento', 'valorCentavos':2000}]
        nova = deepcopy(base)
        registro = nova['empenhosConferidos'][id]
        registro.pop('anulacoesPagamento')
        registro.update(valorPagoCentavos=None, pagoNoRecorteCentavos=None, parcelasDivulgadas=0)
        nova.update(totais={'vereadores':0}, semValor=1, semValorDetalhes=[
            {'empenho':id, 'dataEmpenho':registro['dataEmpenho'], 'parcelasDivulgadas':0}])

        pendente = self.reconciliar(base, nova)
        self.assertEqual(pendente['semValorDetalhes'][0]['motivo'], 'pagamento_anterior_sem_confirmacao')
        self.assertEqual(pendente['empenhosConferidos'][id]['ultimaConferencia'], base['empenhosConferidos'][id])
        self.assertEqual(pendente, self.reconciliar(pendente, nova))
        recuperado = self.reconciliar(pendente, base)
        self.assertEqual(recuperado['totais']['vereadores'], 10000)
        self.assertFalse(recuperado['parcial'])

    def test_pendencia_anterior_sem_parcelas_continua_fora(self):
        base = self.dados()
        id = '1/2026'
        registro = base['empenhosConferidos'][id]
        registro.update(valorPagoCentavos=None, pagoNoRecorteCentavos=None, parcelasDivulgadas=0)
        base.update(parcial=True, semValor=1, totais={'vereadores':0}, semValorDetalhes=[{
            'empenho':id, 'dataEmpenho':registro['dataEmpenho'], 'parcelasDivulgadas':0,
            'grupo':'vereadores', 'motivo':'conferencia_pagamento_divergente',
            'excluidoDosTotais':True, 'fonte':'https://transparencia.betha.cloud/'}])
        nova = self.dados()
        nova['porAno'] = {'2026':{'vereadores':10000}}
        registro = nova['empenhosConferidos'][id]
        registro.update(parcelasDivulgadas=0, parcelasBrutasCentavos=0, distribuicaoAnual={'2026':10000})
        pendente = self.reconciliar(base, nova)
        self.assertEqual(pendente['totais']['vereadores'], 0)
        self.assertIsNone(pendente['empenhosConferidos'][id]['valorPagoCentavos'])
        registro.update(parcelasDivulgadas=1, parcelasBrutasCentavos=10000)
        self.assertEqual(self.reconciliar(pendente, nova)['totais']['vereadores'], 10000)

    def test_divergencia_isolada_preserva_os_outros_pagamentos(self):
        base=self.dados();nova=deepcopy(base)
        nova['empenhosConferidos']['1/2026'].update(
            valorPagoCentavos=9000,pagoNoRecorteCentavos=9000,
            distribuicaoAnual={'2026':9000},parcelasBrutasCentavos=10000)
        nova['totais']['vereadores']=9000
        nova['porAno']={'2026':{'vereadores':9000}}
        with tempfile.TemporaryDirectory() as pasta:
            anterior=Path(pasta)/'base';atual=Path(pasta)/'nova'
            anterior.mkdir();atual.mkdir()
            for destino,dados in [(anterior,base),(atual,nova)]:
                (destino/'pagamentos.js').write_text(
                    'globalThis.ARARAS_PAGAMENTOS = '+json.dumps(dados)+';',encoding='utf-8')
            pendencias=m.isolar_divergencias_pagamentos(anterior,atual)
            dados=m.ler_dados(atual,'pagamentos.js','ARARAS_PAGAMENTOS')
            self.assertEqual(pendencias[0]['motivo'],'conferencia_pagamento_divergente')
            self.assertEqual(dados['totais']['vereadores'],0)
            self.assertEqual(dados['porAno']['2026']['vereadores'],0)
            m.conferir_empenhos(base,dados)
    def dados(self):
        return {'fim':'2026-11-19','conferenciaVersao':1,'totais':{'vereadores':10000},'semValor':0,'semValorDetalhes':[],
                'empenhosConferidos':{'1/2026':{'ano':2026,'dataEmpenho':'2026-11-12','grupo':'vereadores',
                  'valorPagoCentavos':10000,'pagoNoRecorteCentavos':10000,'parcelasDivulgadas':1}}}

    def adicionar_sem_valor(self,dados):
        dados['semValor']=1
        dados['semValorDetalhes']=[{'empenho':'2/2026','dataEmpenho':'2026-11-13','parcelasDivulgadas':0}]
        dados['empenhosConferidos']['2/2026']={'ano':2026,'dataEmpenho':'2026-11-13','grupo':'vereadores',
            'valorPagoCentavos':None,'pagoNoRecorteCentavos':None,'parcelasDivulgadas':0}

    def test_novo_empenho_sem_parcelas_nao_bloqueia_so_por_aumentar_contagem(self):
        base=self.dados();nova=deepcopy(base);self.adicionar_sem_valor(nova)
        m.conferir_empenhos(base,nova)

    def test_sem_valor_sem_detalhes_continua_bloqueado(self):
        base=self.dados();nova=deepcopy(base);nova['semValor']=1
        with self.assertRaises(ValueError):m.conferir_empenhos(base,nova)

    def test_pagamento_anterior_perdido_continua_bloqueado(self):
        base=self.dados();nova=deepcopy(base)
        nova['empenhosConferidos']['2/2026']=nova['empenhosConferidos'].pop('1/2026')
        with self.assertRaisesRegex(ValueError,'desapareceu'):m.conferir_empenhos(base,nova)

    def test_total_incompativel_com_os_registros_e_bloqueado(self):
        base=self.dados();nova=deepcopy(base);nova['totais']['vereadores']+=1
        with self.assertRaisesRegex(ValueError,'soma'):m.conferir_empenhos(base,nova)

    def test_desconhecido_nao_pode_virar_zero(self):
        base=self.dados();nova=deepcopy(base);self.adicionar_sem_valor(nova)
        nova['empenhosConferidos']['2/2026']['pagoNoRecorteCentavos']=0
        with self.assertRaisesRegex(ValueError,'convertido em zero'):m.conferir_empenhos(base,nova)

    def test_ledger_nao_pode_sumir_na_coleta_seguinte(self):
        base=self.dados();nova={'semValor':0}
        with self.assertRaisesRegex(ValueError,'desapareceu'):m.conferir_empenhos(base,nova)

    def test_pago_ausente_identificado_fica_fora_do_total(self):
        base=self.dados();nova=deepcopy(base)
        nova.update(parcial=True,semValor=1,totais={'vereadores':0},semValorDetalhes=[{
            'empenho':'1/2026','dataEmpenho':'2026-11-12','parcelasDivulgadas':1,
            'grupo':'vereadores','motivo':'valor_pago_consolidado_ausente',
            'excluidoDosTotais':True,'fonte':'https://transparencia.betha.cloud/'}])
        nova['empenhosConferidos']['1/2026'].update(valorPagoCentavos=None,pagoNoRecorteCentavos=None)
        m.conferir_empenhos(base,nova)
        nova['semValorDetalhes'][0]['excluidoDosTotais']=False
        with self.assertRaises(ValueError):m.conferir_empenhos(base,nova)

    def test_devolucao_publicada_justifica_reducao(self):
        base=self.dados();nova=deepcopy(base)
        nova['totais']['vereadores']=8000
        novo=nova['empenhosConferidos']['1/2026']
        novo.update(valorPagoCentavos=8000,pagoNoRecorteCentavos=8000,parcelasBrutasCentavos=10000,
                    anulacoesPagamento=[{'data':'2026-11-18','motivo':'Devolução do pagamento','valorCentavos':2000}])
        m.conferir_empenhos(base,nova)
        nova['totais']['vereadores']=7000
        novo.update(valorPagoCentavos=7000,pagoNoRecorteCentavos=7000)
        with self.assertRaises(ValueError):m.conferir_empenhos(base,nova)

    def test_devolucao_antiga_nao_justifica_nova_reducao(self):
        base=self.dados()
        base['empenhosConferidos']['1/2026']['anulacoesPagamento']=[
            {'data':'2026-11-18','motivo':'Devolução do pagamento','valorCentavos':2000}]
        nova=deepcopy(base);nova['totais']['vereadores']=8000
        nova['empenhosConferidos']['1/2026'].update(valorPagoCentavos=8000,pagoNoRecorteCentavos=8000)
        with self.assertRaises(ValueError):m.conferir_empenhos(base,nova)

if __name__=='__main__':unittest.main(verbosity=2)
