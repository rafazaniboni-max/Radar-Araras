<?php
declare(strict_types=1);

if (!defined('FALA_API')) {
    http_response_code(404);
    exit;
}

function falaSemAcentos(string $texto): string
{
    if (class_exists(Normalizer::class)) {
        $texto = Normalizer::normalize($texto, Normalizer::FORM_KD) ?: $texto;
    } else {
        $texto = strtr($texto, [
            'á' => 'a', 'à' => 'a', 'ã' => 'a', 'â' => 'a', 'ä' => 'a', 'ç' => 'c',
            'é' => 'e', 'ê' => 'e', 'è' => 'e', 'ë' => 'e', 'í' => 'i', 'ì' => 'i', 'ï' => 'i', 'î' => 'i',
            'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ò' => 'o', 'ö' => 'o', 'ú' => 'u', 'ù' => 'u', 'ü' => 'u', 'û' => 'u',
            'Á' => 'A', 'À' => 'A', 'Ã' => 'A', 'Â' => 'A', 'Ä' => 'A', 'Ç' => 'C',
            'É' => 'E', 'Ê' => 'E', 'È' => 'E', 'Ë' => 'E', 'Í' => 'I', 'Ì' => 'I', 'Ï' => 'I', 'Î' => 'I',
            'Ó' => 'O', 'Ô' => 'O', 'Õ' => 'O', 'Ò' => 'O', 'Ö' => 'O', 'Ú' => 'U', 'Ù' => 'U', 'Ü' => 'U', 'Û' => 'U',
        ]);
        $texto = preg_replace_callback('/[\x{ff01}-\x{ff5e}]/u', static function (array $letra): string {
            $octetos = $letra[0];
            $codigo = 0xf000 + (ord($octetos[1]) & 63) * 64 + (ord($octetos[2]) & 63);
            return chr($codigo - 0xfee0);
        }, $texto);
    }
    return preg_replace('/[\p{M}\p{Cf}]/u', '', $texto);
}

function falaPalavrao(string $texto): bool
{
    $palavrao = '~\b(?:bostas?|carai|caralhos?|cus?|cuz(?:ao|oes|onas?)|fdp|fodas?|fodam|foder(?:am|em)?|fodid[oa]s?|fudeu|fudid[oa]s?|merdas?|porras?|pqp|putas?|putarias?|putos?|vsf|vtnc)\b~';
    if (preg_match($palavrao, $texto)) {
        return true;
    }
    $formas = [];
    $letras = ['a' => 'a4@', 'e' => 'e3', 'i' => 'i1!', 'o' => 'o0', 's' => 's5$', 't' => 't7'];
    foreach (['bosta', 'caralho', 'fdp', 'foda', 'foder', 'merda', 'porra', 'pqp', 'puta', 'vsf'] as $palavra) {
        $separador = strlen($palavra) > 3 ? '[ ._\-]{0,2}' : '[._\-]{0,2}';
        $partes = [];
        foreach (str_split($palavra) as $indice => $letra) {
            $censura = $indice > 0 && $indice < strlen($palavra) - 1 ? '*#' : '';
            $partes[] = '[' . ($letras[$letra] ?? $letra) . $censura . ']';
        }
        $formas[] = implode($separador, $partes);
    }
    return preg_match('~(?<![a-z0-9])(?:' . implode('|', $formas) . ')(?![a-z0-9])~', $texto) === 1;
}

function falaAtaquePessoal(string $texto): bool
{
    $insulto = implode('|', [
        'arrombad[oa]s?', 'babacas?', 'bandid[oa]s?', 'burr[oa]s?', 'canalhas?', 'corn[oa]s?',
        'corrupt[oa]s?', 'covardes?', 'cretin[oa]s?', 'desgracad[oa]s?', 'escorias?(?: humanas?)?',
        'estupid[oa]s?', 'farsantes?', 'idiotas?', 'imbeci(?:l|s)', 'inutil|inuteis',
        'ladrao|ladra|ladroes|ladras', 'lixos?(?: humanos?)?', 'mentiros[oa]s?', 'otari[oa]s?',
        'palhac[oa]s?', 'parasitas?', 'picaretas?', 'pilantras?', 'porc[oa]s?', 'safad[oa]s?', 'vagabund[oa]s?', 'vermes?',
    ]);
    $cargo = 'vereador(?:a|es|as)?|parlamentar(?:es)?|prefeit[oa]s?|deputad[oa]s?|president[ea]s?|secretari[oa]s?|assessor(?:a|es|as)?|servidor(?:a|es|as)?|politic[oa]s?';
    $alvo = '(?:' . $cargo . '|voce(?:s)?|tu|eles?|elas?|aquele[sa]?|aquela[sa]?|sujeito|esse cara)';
    $artigo = '(?:(?:os?|as?|um[as]?|uns|esses?|essas?|estes?|estas?|aquele[sa]?|aquela[sa]?|meus?|minhas?|seus?|suas?) +)*';
    $intensificador = '(?:(?:um[as]?|uns|verdadeir[oa]s?|tremend[oa]s?|completamente|totalmente|muito|puro|pura) +){0,4}';
    $predicado = '~\b(?:e|eh|es|sao|era|eram|parece(?:m)?|virou|continuam?) +' . $intensificador . '(?:' . $insulto . ')\b~';
    $rotulo = '~\b(?:seu|sua|seus|suas|bando de|' . $alvo . ') +' . $intensificador . '(?:' . $insulto . ')\b~';
    $insultoIsolado = '~^' . $intensificador . '(?:' . $insulto . ')$~';
    $pessoa = '~\b' . $alvo . '\b~';
    $sujeitoPessoal = '~^' . $artigo . $alvo . '\b~';
    $relato = '~\b(?:afirmou|alegou|contou|declarou|disse|explicou|falou|mostrou|respondeu) +que +~';
    $assunto = '~\b(?:argumentos?|asfaltos?|atua(?:cao|coes)|atitudes?|bairros?|camaras?|comentarios?|comportamentos?|condutas?|contratos?|decis(?:ao|oes)|declarac(?:ao|oes)|discus(?:sao|soes)|discursos?|documentos?|escolas?|explica(?:cao|coes)|falas?|faltas?|gastos?|gest(?:ao|oes)|governos?|ideias?|justificativas?|leis?|licita(?:cao|coes)|mandatos?|medidas?|obras?|orcamentos?|parecer(?:es)?|planos?|plenarios?|politicas?|pontes?|port(?:ao|oes)|posi(?:cao|coes)|posturas?|pracas?|predios?|processos?|projetos?|promessas?|propostas?|relatorios?|requerimentos?|respostas?|ruas?|servicos?|sessoes?|sistemas?|textos?|trabalhos?|vota(?:cao|coes)|votos?)\b~';
    $negacao = '~\b(?:nao|nunca|nem|jamais)(?: +(?:sou|foi|seria|seja|considero|considera|acho|mesmo|de forma alguma|que|o|a|isso)){0,4} *$~';
    $violencia = 'matar|espancar|agredir|enforcar';
    $ameaca = '~\b(?:vou|vamos|quero|queremos|precisamos|pretendo) +(?:(?:' . $violencia . ') +' . $artigo . '(?:' . $alvo . '|o senhor|a senhora)|(?:atirar|dar (?:um )?(?:soco|tiro)) +(?:(?:em|no|na) +' . $artigo . '(?:' . $alvo . ')|nel[ea]s?))\b|\bmorte +(?:aos?|as?|para) +' . $artigo . '(?:' . $cargo . ')\b|\b' . $alvo . '\b(?: +[a-z]+){0,4} +(?:merece(?:m)?|devia(?:m)?|deveria(?:m)?) +(?:apanhar|morrer|tomar (?:um )?(?:tiro|soco))\b~';
    $ameacaNominal = '~\b(?:[Vv]ou|[Vv]amos|[Qq]uero|[Qq]ueremos|[Pp]retendo) +(?:' . $violencia . ') +' . $artigo . '([A-Z][a-z]{1,}|@[\w.]+)~';

    foreach (preg_split('/[.!?;,:\n]+/', $texto) as $parte) {
        $original = trim(preg_replace('/\s+/u', ' ', $parte));
        $frase = preg_replace_callback('/[a-z0-9@$]+/', static function (array $ocorrencia): string {
            $palavra = $ocorrencia[0];
            return preg_match('/[a-z]/', $palavra) ? strtr($palavra, '013457@$', 'oieastas') : $palavra;
        }, strtolower($original));

        preg_match_all($ameaca, $frase, $ocorrencias, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($ocorrencias as $ocorrencia) {
            if (!preg_match($negacao, substr($frase, 0, $ocorrencia[0][1]))) {
                return true;
            }
        }
        preg_match_all($ameacaNominal, $original, $ocorrencias, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($ocorrencias as $ocorrencia) {
            if (!preg_match($negacao, strtolower(substr($original, 0, $ocorrencia[0][1]))) && !preg_match($assunto, strtolower($ocorrencia[1][0]))) {
                return true;
            }
        }
        if (preg_match($rotulo, $frase) || preg_match($insultoIsolado, $frase)) {
            return true;
        }
        preg_match_all($predicado, $frase, $ocorrencias, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($ocorrencias as $ocorrencia) {
            $partesSujeito = preg_split($relato, substr($frase, 0, $ocorrencia[0][1]));
            $sujeito = trim(end($partesSujeito));
            if ($sujeito === '' || preg_match($negacao, $sujeito) || (!preg_match($sujeitoPessoal, $sujeito) && preg_match($assunto, $sujeito))) {
                continue;
            }
            if (preg_match($pessoa, $sujeito) || count(explode(' ', $sujeito)) <= 4) {
                return true;
            }
        }
    }
    return false;
}

function falaMotivoModeracao(string $texto): ?string
{
    $original = falaSemAcentos($texto);
    if (falaPalavrao(strtolower($original))) {
        return 'palavrao';
    }
    return falaAtaquePessoal($original) ? 'ataque_pessoal' : null;
}
