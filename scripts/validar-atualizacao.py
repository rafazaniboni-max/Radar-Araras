"""Confere a coleta candidata contra os arquivos da última versão validada."""

from collections import Counter
from datetime import date
import hashlib
import json
from pathlib import Path
import re


ARQUIVOS = {
    "legislativo": ("legislativo.js", "ARARAS_LEGISLATIVO"),
    "propostas": ("propostas.js", "ARARAS_PROPOSTAS"),
    "territorio": ("territorio-resumo.js", "ARARAS_TERRITORIO_RESUMO"),
    "financas": ("financas.js", "ARARAS_FINANCAS"),
    "pagamentos": ("pagamentos.js", "ARARAS_PAGAMENTOS"),
    "auditoria": ("auditoria-presencas.js", "ARARAS_AUDITORIA_PRESENCAS"),
}


def ler_dados(pasta, arquivo, variavel):
    conteudo = (Path(pasta) / arquivo).read_text(encoding="utf-8-sig")
    atribuicao = re.fullmatch(r"\s*globalThis\." + re.escape(variavel) + r"\s*=\s*(.*);\s*", conteudo, re.S)
    if not atribuicao:
        raise ValueError(f"Formato inválido em {arquivo}")
    return json.loads(atribuicao[1])


def carregar(pasta):
    return {nome: ler_dados(pasta, arquivo, variavel) for nome, (arquivo, variavel) in ARQUIVOS.items()}


def exigir(condicao, mensagem):
    if not condicao:
        raise ValueError(mensagem)


def documentos(pasta, perfis):
    unicos = {}
    for autor, perfil in perfis.items():
        exigir(perfil.get("completo") is True, f"Propostas incompletas para o autor {autor}.")
        soma = 0
        for grupo, total in perfil["grupos"].items():
            arquivo = Path(pasta) / "propostas" / f"{autor}-{grupo}.json"
            linhas = json.loads(arquivo.read_text(encoding="utf-8")) if arquivo.exists() else []
            exigir(len(linhas) == total, f"Contagem divergente para {autor}/{grupo}.")
            exigir(len({str(linha['id']) for linha in linhas}) == total, f"Documentos duplicados em {autor}/{grupo}.")
            soma += total
            for linha in linhas:
                identificador = str(linha["id"])
                exigir(linha["url"] == f"https://araras.siscam.com.br/Documentos/Documento/{identificador}", "Proposta sem fonte oficial.")
                if identificador in unicos:
                    exigir(unicos[identificador][0] == grupo, f"Classificação divergente em {identificador}.")
                unicos[identificador] = (grupo, linha)
        exigir(soma == perfil["total"], f"Total divergente para o autor {autor}.")
    return unicos


def reducao_comprovada(anterior, atual, fim):
    antigas = anterior.get('anulacoesPagamento', [])
    novas = atual.get('anulacoesPagamento', [])
    exigir(isinstance(novas, list), 'Lista de anulações inválida.')
    for item in novas:
        exigir(type(item.get('valorCentavos')) is int and item['valorCentavos'] > 0
               and isinstance(item.get('motivo'), str) and bool(item['motivo'].strip())
               and isinstance(item.get('data'), str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', item['data'])
               and item['data'] <= fim, 'Anulação sem valor, data ou motivo oficial.')
    restantes = list(novas)
    for item in antigas:
        exigir(item in restantes, 'Anulação anteriormente publicada desapareceu.')
        restantes.remove(item)
    if type(atual.get('valorPagoCentavos')) is int and type(anterior.get('valorPagoCentavos')) is int and atual['valorPagoCentavos'] < anterior['valorPagoCentavos']:
        exigir(type(atual.get('parcelasBrutasCentavos')) is int
               and atual['parcelasBrutasCentavos'] - sum(item['valorCentavos'] for item in novas)
               == atual['valorPagoCentavos'], 'As parcelas e anulações não conferem com o valor pago.')
    return sum(item['valorCentavos'] for item in restantes)


def exclusoes_pendentes(atual):
    return {r['empenho']: r for r in atual.get('semValorDetalhes', [])
            if r.get('motivo') in ('valor_pago_consolidado_ausente', 'conferencia_pagamento_divergente',
                                  'pagamento_anterior_sem_confirmacao')
            and r.get('excluidoDosTotais') is True}


def isolar_divergencias_pagamentos(base, candidata):
    anterior = ler_dados(base, 'pagamentos.js', 'ARARAS_PAGAMENTOS')
    atual = ler_dados(candidata, 'pagamentos.js', 'ARARAS_PAGAMENTOS')
    sem_valor = {item['empenho']: item for item in atual['semValorDetalhes']}
    pendencias_anteriores = exclusoes_pendentes(anterior)
    fonte = 'https://transparencia.betha.cloud/#/3EqrsBn0TZZ9CBAkiNBwSw==/dados-abertos'
    for id, registro in atual.get('empenhosConferidos', {}).items():
        antigo = anterior.get('empenhosConferidos', {}).get(id)
        if not antigo:
            continue
        referencia = antigo.get('ultimaConferencia', antigo)
        divergencia_sem_historico = (referencia.get('valorPagoCentavos') is None
                                    and pendencias_anteriores.get(id, {}).get('motivo') == 'conferencia_pagamento_divergente')
        if registro.get('valorPagoCentavos') is None:
            if (referencia.get('valorPagoCentavos') or 0) > 0 or referencia.get('anulacoesPagamento'):
                # A fonte ainda lista o empenho, mas já não confirma um pagamento ou estorno anterior.
                sem_valor[id].update(motivo='pagamento_anterior_sem_confirmacao', grupo=registro['grupo'],
                                     excluidoDosTotais=True, fonte=fonte)
                registro['ultimaConferencia'] = referencia
            elif divergencia_sem_historico:
                sem_valor[id].update(motivo='conferencia_pagamento_divergente', grupo=registro['grupo'],
                                     excluidoDosTotais=True, fonte=fonte)
            continue
        try:
            devolucao = reducao_comprovada(referencia, registro, atual['fim'])
            if divergencia_sem_historico:
                anulacoes = sum(item['valorCentavos'] for item in registro.get('anulacoesPagamento', []))
                bruto = registro.get('parcelasBrutasCentavos')
                exigir(registro['parcelasDivulgadas'] > 0 and type(bruto) is int
                       and bruto - anulacoes == registro['valorPagoCentavos'],
                       'A divergência anterior ainda não tem parcelas que confirmem o valor pago.')
            exigir(registro['valorPagoCentavos'] >= (referencia.get('valorPagoCentavos') or 0) - devolucao,
                   'Redução do pagamento sem conciliação confirmada.')
        except ValueError as erro:
            distribuicao = registro.get('distribuicaoAnual', {})
            exigir(sum(distribuicao.values()) == registro['pagoNoRecorteCentavos'],
                   f'Distribuição anual ausente para excluir o empenho {id}.')
            for ano, valor in distribuicao.items():
                atual['porAno'][str(ano)][registro['grupo']] -= valor
            atual['totais'][registro['grupo']] -= registro['pagoNoRecorteCentavos']
            atual['semValorDetalhes'].append({
                'empenho': id, 'dataEmpenho': registro['dataEmpenho'],
                'parcelasDivulgadas': registro['parcelasDivulgadas'], 'grupo': registro['grupo'],
                'motivo': 'conferencia_pagamento_divergente', 'detalhe': str(erro),
                'excluidoDosTotais': True, 'fonte': fonte})
            if referencia.get('valorPagoCentavos') is not None:
                registro['ultimaConferencia'] = referencia
            registro['valorInformadoCentavos'] = registro['valorPagoCentavos']
            registro['valorPagoCentavos'] = None
            registro['pagoNoRecorteCentavos'] = None
            atual['semValor'] += 1
    pendencias = exclusoes_pendentes(atual)
    atual['parcial'] = bool(pendencias)
    atual['salariosParciais'] = any(r['grupo'] == 'vereadores' for r in pendencias.values())
    (Path(candidata) / 'pagamentos.js').write_text(
        'globalThis.ARARAS_PAGAMENTOS = ' + json.dumps(atual, ensure_ascii=False) + ';\n', encoding='utf-8')
    return list(pendencias.values())


def conferir_empenhos(anterior, atual):
    """Campos vazios sem parcelas não são tratados como pagamento zero nem como perda automática."""
    if atual.get('conferenciaVersao') != 1:
        exigir(anterior.get('conferenciaVersao') != 1, 'A conferência individual dos empenhos desapareceu.')
        exigir(atual['semValor'] <= anterior['semValor'], 'Aumentou a quantidade de pagamentos sem valor e sem identificação.')
        return
    registros = atual.get('empenhosConferidos')
    detalhes = atual.get('semValorDetalhes')
    exigir(isinstance(registros, dict) and bool(registros), 'Conferência de empenhos vazia.')
    exigir(isinstance(detalhes, list), 'Empenhos sem valor não foram identificados.')
    ausentes = {r['empenho']: r for r in detalhes}
    exigir(len(ausentes) == len(detalhes) == atual['semValor'], 'Contagem de empenhos sem valor divergente.')
    nulos = set()
    pendencias = exclusoes_pendentes(atual)
    somas = {grupo: 0 for grupo in atual['totais']}
    for id, registro in registros.items():
        exigir(re.fullmatch(r'\d+/\d{4}', id) is not None, 'Identificador de empenho inválido.')
        exigir(str(registro.get('ano')) == id.split('/')[1], f'Exercício divergente no empenho {id}.')
        exigir(registro.get('grupo') in atual['totais'], f'Grupo inválido no empenho {id}.')
        data = registro.get('dataEmpenho', '')
        exigir(isinstance(data, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', data) is not None and data <= atual['fim'], f'Data inválida no empenho {id}.')
        parcelas = registro.get('parcelasDivulgadas')
        exigir(type(parcelas) is int and parcelas >= 0, f'Parcelas inválidas no empenho {id}.')
        valor = registro.get('valorPagoCentavos')
        if valor is None:
            nulos.add(id)
            detalhe = ausentes.get(id, {})
            pendente = id in pendencias
            exigir((parcelas == 0 or pendente) and detalhe.get('parcelasDivulgadas') == parcelas and detalhe.get('dataEmpenho') == data,
                   f'Valor pago ausente sem explicação no empenho {id}.')
            if pendente:
                exigir(atual.get('parcial') is True and detalhe.get('grupo') == registro['grupo']
                       and detalhe.get('fonte', '').startswith('https://transparencia.betha.cloud/'),
                       f'Pendência sem identificação pública no empenho {id}.')
            exigir(registro.get('pagoNoRecorteCentavos') is None, f'Valor desconhecido convertido em zero no empenho {id}.')
        else:
            exigir(type(valor) is int and valor >= 0, f'Valor pago inválido no empenho {id}.')
            periodo = registro.get('pagoNoRecorteCentavos')
            exigir(type(periodo) is int and 0 <= periodo <= valor, f'Valor do recorte inválido no empenho {id}.')
            somas[registro['grupo']] += periodo
    exigir(nulos == ausentes.keys(), 'Lista de empenhos sem valor divergente da conferência individual.')
    exigir(somas == atual['totais'], 'A soma da conferência dos empenhos diverge dos totais publicados.')
    for id, registro in anterior.get('empenhosConferidos', {}).items():
        referencia = registro.get('ultimaConferencia', registro)
        pago = referencia.get('valorPagoCentavos')
        if pago is not None and pago > 0:
            if id in pendencias and id in nulos:
                continue
            novo = registros.get(id, {}).get('valorPagoCentavos')
            comprovado = reducao_comprovada(referencia, registros.get(id, {}), atual['fim'])
            exigir(type(novo) is int and novo >= pago - comprovado, f'Pagamento anteriormente informado desapareceu ou diminuiu sem anulação oficial no empenho {id}.')


def validar_pagamentos(anterior, atual, fim):
    exigir(atual.get('inicio') == '2025-01-01' and atual.get('fim') == fim,
           'Período dos pagamentos incorreto.')
    dias = max(1, (date.fromisoformat(fim) - date.fromisoformat(anterior['fim'])).days)
    pendencias = exclusoes_pendentes(atual)
    exigir(atual['totais'].keys() == anterior['totais'].keys(), 'Grupos de pagamentos incompletos.')
    for grupo, valor in atual['totais'].items():
        antigo = anterior['totais'][grupo]
        devolucoes = sum(reducao_comprovada(registro, atual.get('empenhosConferidos', {}).get(id, {}), fim)
                        for id, registro in anterior.get('empenhosConferidos', {}).items()
                        if registro.get('grupo') == grupo and id not in pendencias
                        and 'ultimaConferencia' not in registro)
        excluido = sum(registro.get('pagoNoRecorteCentavos') or 0
                       for id, registro in anterior.get('empenhosConferidos', {}).items()
                       if registro.get('grupo') == grupo and id in pendencias)
        exigir(type(valor) is int and valor >= antigo - devolucoes - excluido,
               f'Pagamento de {grupo} diminuiu sem anulação oficial ou ficou inválido.')
        exigir(valor - antigo <= max(100_000_000, antigo // 4) * dias, f'Aumento financeiro inesperado em {grupo}.')
        exigir(sum(ano[grupo] for ano in atual['porAno'].values()) == valor, f'Totais anuais divergentes em {grupo}.')
    conferir_empenhos(anterior, atual)


def validar_contratos(anterior, atual):
    numeros = {registro['numero'] for registro in atual['lista']}
    exigir(len(numeros) == len(atual['lista']), 'Contratos duplicados.')
    exigir({registro['numero'] for registro in anterior['lista']} <= numeros, 'Contratos anteriores desapareceram.')


def validar_despesas(anterior, atual):
    meses = {mes['periodo']: mes for mes in atual}
    exigir(len(meses) == len(atual), 'Meses de despesas duplicados.')
    for mes in anterior:
        exigir(mes['periodo'] in meses, f"As despesas de {mes['periodo']} desapareceram.")
        if mes['nomeFonte'] == 'TCE-SP':
            exigir(meses[mes['periodo']]['nomeFonte'] == 'TCE-SP', f"O arquivo do TCE-SP de {mes['periodo']} ficou indisponível.")


def recortes_financeiros(pasta, dados):
    arquivo = Path(pasta) / 'status-financeiro.json'
    preservados = json.loads(arquivo.read_text(encoding='utf-8')) if arquivo.exists() else {}
    recortes = {grupo: preservados.get(grupo, {}).get('ultimoRecorte', dados['financas']['fim'])
                for grupo in ('despesas', 'contratos')}
    recortes['pagamentos'] = dados['pagamentos']['fim']
    galeria = Path(pasta) / 'galeria-pagamentos.json'
    if galeria.exists():
        recortes['galeria'] = json.loads(galeria.read_text(encoding='utf-8'))['consultadoAte']
    return recortes


def validar_financas(base, candidata, anterior, atual, fim):
    arquivo = Path(candidata) / 'status-financeiro.json'
    status = json.loads(arquivo.read_text(encoding='utf-8')) if arquivo.exists() else None
    velha, nova = anterior['financas'], atual['financas']
    exigir(nova.get('inicio') == '2025-01-01', 'Início incorreto em financas.')
    if not arquivo.exists():
        exigir(nova.get('fim') == fim, 'Data de coleta incorreta em financas.')
        validar_pagamentos(anterior['pagamentos'], atual['pagamentos'], fim)
        validar_despesas(velha['despesas'], nova['despesas'])
        validar_contratos(velha['contratos'], nova['contratos'])
        return None

    recortes = recortes_financeiros(base, anterior)
    exigir(isinstance(status, dict) and status.get('tentativa') == fim and status.keys() == recortes.keys() | {'tentativa'},
           'Relatório das etapas financeiras incompleto ou fora da data de coleta.')
    for grupo, recorte in recortes.items():
        etapa = status[grupo]
        exigir(isinstance(etapa, dict) and etapa.get('situacao') in ('atualizado', 'desatualizado'),
               f'Situação inválida em {grupo}.')
        esperado = fim if etapa['situacao'] == 'atualizado' else recorte
        exigir(etapa.get('ultimoRecorte') == esperado, f'Data divulgada incorreta em {grupo}.')

    def renovado(grupo):
        return status[grupo]['situacao'] == 'atualizado'

    pagamentos = atual['pagamentos']
    if renovado('pagamentos'):
        validar_pagamentos(anterior['pagamentos'], pagamentos, fim)
    else:
        exigir(pagamentos == anterior['pagamentos'], 'O histórico de pagamentos preservado foi alterado.')
    if renovado('contratos'):
        validar_contratos(velha['contratos'], nova['contratos'])
    else:
        exigir(nova['contratos'] == velha['contratos'], 'Os contratos preservados foram alterados.')
    if renovado('despesas'):
        validar_despesas(velha['despesas'], nova['despesas'])
    else:
        for chave in ('despesas', 'lacunasDespesas'):
            exigir(nova.get(chave) == velha.get(chave), f'A série preservada em {chave} foi alterada.')
    if 'galeria' in status:
        antes = (Path(base) / 'galeria-pagamentos.json').read_bytes()
        depois = (Path(candidata) / 'galeria-pagamentos.json').read_bytes()
        if renovado('galeria'):
            exigir(json.loads(depois).get('consultadoAte') == fim, 'Data da consulta histórica incorreta.')
        else:
            exigir(depois == antes, 'Os dados históricos preservados foram alterados.')
    exigir(nova.get('fim') == min(status[grupo]['ultimoRecorte'] for grupo in ('despesas', 'contratos')),
           'Recorte geral das contas incompatível com as etapas.')
    return status


def validar(base, candidata, fim):
    anterior = carregar(base)
    atual = carregar(candidata)
    for nome in ["legislativo", "propostas"]:
        exigir(atual[nome].get("inicio") == "2025-01-01", f"Início incorreto em {nome}.")
        exigir(atual[nome].get("fim") == fim, f"Data de coleta incorreta em {nome}.")
    pessoas = atual["legislativo"]["vereadores"]
    exigir(sum(p.get("emExercicio") is True for p in pessoas) == 11, "A lista oficial não contém os 11 vereadores em exercício.")
    exigir(all(p.get("id") for p in pessoas if p.get("emExercicio")), "Vereador em exercício sem identificador oficial.")
    antigas = {str(s["id"]): s for s in anterior["legislativo"]["sessoes"]}
    sessoes = {str(s["id"]): s for s in atual["legislativo"]["sessoes"]}
    exigir(len(sessoes) == len(atual["legislativo"]["sessoes"]), "Sessões duplicadas.")
    exigir(antigas.keys() <= sessoes.keys(), "Sessões anteriores desapareceram da coleta.")
    for identificador, sessao in sessoes.items():
        exigir("2025-01-01" <= sessao["data"] <= fim, "Sessão fora do período.")
        exigir(sessao["url"] == f"https://araras.siscam.com.br/Sessoes/Sessao/{identificador}", "Sessão sem fonte oficial.")
        velha = antigas.get(identificador)
        if velha:
            exigir(len(sessao["chamadas"]) >= len(velha["chamadas"]), f"Chamadas desapareceram da sessão {identificador}.")
            exigir(len(sessao["votacoes"]) >= len(velha["votacoes"]), f"Votações desapareceram da sessão {identificador}.")
            exigir(sum(len(c["registros"]) for c in sessao["chamadas"]) >= sum(len(c["registros"]) for c in velha["chamadas"]), f"Registros de presença desapareceram da sessão {identificador}.")
            exigir(sum(len(v["votos"]) for v in sessao["votacoes"]) >= sum(len(v["votos"]) for v in velha["votacoes"]), f"Votos desapareceram da sessão {identificador}.")
    perfis = atual["propostas"]["perfis"]
    exigir(anterior["propostas"]["perfis"].keys() <= perfis.keys(), "Autores anteriores desapareceram.")
    exigir(all(str(p["id"]) in perfis for p in pessoas if p.get("emExercicio")), "Há vereador em exercício sem coleta de propostas.")
    docs = documentos(candidata, perfis)
    docs_anteriores = documentos(base, anterior["propostas"]["perfis"])
    ausentes = sorted(docs_anteriores.keys() - docs.keys())
    exigir(not ausentes, f"Propostas anteriores desapareceram. Identificadores oficiais ausentes: {', '.join(ausentes[:20])}.")
    # A preservação é explícita e cumulativa; remover a trava sem reconciliar continua proibido.
    from importlib.util import module_from_spec, spec_from_file_location
    spec = spec_from_file_location('historico_validado', Path(__file__).with_name('historico-documentos.py'))
    historico = module_from_spec(spec)
    spec.loader.exec_module(historico)
    historico.validar_historico(base, candidata)
    dias = max(1, (date.fromisoformat(fim) - date.fromisoformat(anterior["propostas"]["fim"])).days)
    exigir(len(docs) - len(docs_anteriores) <= 300 * dias, "Aumento inesperado de propostas. A coleta precisa de revisão.")
    exigir(all("2025-01-01" <= linha["data"] <= fim for _, linha in docs.values()), "Proposta fora do período.")
    territorio = json.loads((Path(candidata) / "territorio.json").read_text(encoding="utf-8"))
    exigir({str(p["id"]) for p in territorio["pedidos"]} == docs.keys(), "O índice de bairros não corresponde às propostas.")
    exigir(atual["territorio"]["total"] == len(docs), "Total de propostas divergente no resumo.")
    exigir(dict(Counter(grupo for grupo, _ in docs.values())) == atual["territorio"]["porGrupo"], "Totais dos grupos divergentes.")
    for repetido in territorio["repetidos"]:
        exigir(len(set(repetido["pedidos"])) >= 2 and set(repetido["pedidos"]) <= docs.keys(), "Agrupamento de pedidos repetidos inválido.")
    status_financeiro = validar_financas(base, candidata, anterior, atual, fim)
    pagamentos = atual["pagamentos"]
    contratos = atual["financas"]["contratos"]["lista"]
    meses = {m["periodo"]: m for m in atual["financas"]["despesas"]}
    auditoria = atual["auditoria"]
    exigir(auditoria["recorte"] == fim, "A conferência das atas não foi atualizada.")
    exigir(sum(auditoria["totais"].values()) == len(sessoes), "Auditoria de presença incompleta.")
    exigir(auditoria["totais"].get("ata_ambigua", 0) <= anterior["auditoria"]["totais"].get("ata_ambigua", 0), "A leitura das atas ficou ambígua.")
    for identificador in anterior["auditoria"]["sessoes"]:
        exigir(identificador in auditoria["sessoes"], f"Ata anteriormente disponível desapareceu da sessão {identificador}.")
    hashes = {str(p.relative_to(candidata)).replace('\\', '/'): hashlib.sha256(p.read_bytes()).hexdigest()
              for p in sorted(Path(candidata).rglob('*')) if p.is_file() and p.name != 'atualizacao.json'}
    revisao = re.search(r'data-coleta="([a-f0-9]{20})"', (Path(candidata)/'index.html').read_text(encoding='utf-8'))
    return {"revisao": revisao[1] if revisao else None, "vereadoresEmExercicio": 11, "sessoes": len(sessoes), "sessoesAnteriores": len(antigas),
            "propostas": len(docs), "propostasAnteriores": len(docs_anteriores), "contratos": len(contratos),
            "mesesDespesas": len(meses), "pagamentosCentavos": pagamentos["totais"],
            "pagamentosParciais": bool(pagamentos.get('parcial')),
            "statusFinanceiro": status_financeiro,
            "pendenciasPagamentos": list(exclusoes_pendentes(pagamentos).values()),
            "perfisSemConferenciaDeRelacionados": [id for id, p in atual['propostas']['perfis'].items() if p.get('relacionadosNaoConferidos')],
            "presencaConferida": auditoria["totais"], "sha256": hashes}
