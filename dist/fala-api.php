<?php
declare(strict_types=1);

define('FALA_API', true);
require __DIR__ . '/fala-moderacao.php';

const FALA_ORIGEM = 'https://radarararas.com.br';
const FALA_CALLBACK = FALA_ORIGEM . '/fala-api.php?rota=retorno';
const FALA_GOOGLE_AUTORIZAR = 'https://accounts.google.com/o/oauth2/v2/auth';
const FALA_GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const FALA_COOKIE_SESSAO = '__Host-fala-sessao';
const FALA_COOKIE_ESTADO = '__Host-fala-estado';
const FALA_TTL_ESTADO = 600;
const FALA_TTL_SESSAO = 43200;
const FALA_CATEGORIAS = ['sugestao', 'pedido', 'critica'];

final class FalaRejeicao extends RuntimeException
{
}

final class FalaArmazenamento
{
    public function __construct(private readonly string $pasta)
    {
    }

    public function consultar(callable $operacao): mixed
    {
        return $this->acessar($operacao, false);
    }

    public function alterar(callable $operacao): mixed
    {
        return $this->acessar($operacao, true);
    }

    private function acessar(callable $operacao, bool $escrever): mixed
    {
        $trava = fopen($this->pasta . '/fala.lock', 'c');
        if ($trava === false) {
            throw new RuntimeException('Armazenamento indisponível');
        }
        try {
            if (!flock($trava, $escrever ? LOCK_EX : LOCK_SH)) {
                throw new RuntimeException('Armazenamento indisponível');
            }
            $caminho = $this->pasta . '/fala-dados.json';
            clearstatcache(true, $caminho);
            $vazio = ['comentarios' => [], 'sessoes' => [], 'estados' => [], 'exclusoes' => []];
            $dados = file_exists($caminho) ? json_decode(file_get_contents($caminho), true, 32, JSON_THROW_ON_ERROR) : $vazio;
            foreach ($vazio as $chave => $_) {
                if (!is_array($dados[$chave] ?? null)) {
                    throw new RuntimeException('Armazenamento inválido');
                }
            }
            if ($escrever) {
                $agora = time();
                $dados['sessoes'] = array_filter($dados['sessoes'], static fn (array $sessao): bool => $sessao['vence'] > $agora);
                $dados['estados'] = array_filter($dados['estados'], static fn (mixed $estado): bool => is_array($estado) && ($estado['vence'] ?? 0) > $agora);
                $dados['exclusoes'] = array_filter($dados['exclusoes'], static fn (array $solicitacao): bool => $solicitacao['vence'] > $agora);
                $resultado = $operacao($dados);
                $this->salvar($caminho, $dados);
                return $resultado;
            }
            return $operacao($dados);
        } finally {
            fclose($trava);
        }
    }

    private function salvar(string $caminho, array $dados): void
    {
        $json = json_encode($dados, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        $temporario = tempnam($this->pasta, 'fala-');
        if ($temporario === false) {
            throw new RuntimeException('Armazenamento indisponível');
        }
        try {
            if (realpath(dirname($temporario)) !== realpath($this->pasta) || file_put_contents($temporario, $json) !== strlen($json) || !rename($temporario, $caminho)) {
                throw new RuntimeException('Gravação incompleta');
            }
        } finally {
            if (is_file($temporario)) {
                unlink($temporario);
            }
        }
    }
}

function falaJson(array $dados, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($dados, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function falaRedirecionar(string $destino): never
{
    header('Location: ' . $destino, true, 303);
    exit;
}

function falaResultadoLogin(string $resultado): never
{
    falaRedirecionar('/fala-araras/?login=' . $resultado . '#participar');
}

function falaCookie(string $nome, string $valor, int $vence): void
{
    setcookie($nome, $valor, ['expires' => $vence, 'path' => '/', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax']);
}

function falaChaveCookie(string $nome): ?string
{
    $chave = $_COOKIE[$nome] ?? null;
    return is_string($chave) && preg_match('/\A[a-f0-9]{64}\z/', $chave) ? hash('sha256', $chave) : null;
}

function falaSessao(array $dados, ?string $chave): ?array
{
    $sessao = $chave === null ? null : ($dados['sessoes'][$chave] ?? null);
    return isset($sessao['sub']) && $sessao['vence'] > time() ? $sessao : null;
}

function falaAutor(array $sessao): array
{
    return ['nome' => $sessao['nome'], 'foto' => $sessao['foto']];
}

function falaAdministrador(?array $sessao, ?string $adminSub): bool
{
    return $sessao !== null && $adminSub !== null && $sessao['sub'] === $adminSub;
}

function falaValidarSessao(array $dados, ?string $chave): array
{
    $sessao = falaSessao($dados, $chave);
    if ($sessao === null) {
        throw new FalaRejeicao('sessao_necessaria', 401);
    }
    if (!hash_equals($sessao['csrf'], $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '')) {
        throw new FalaRejeicao('sem_permissao', 403);
    }
    return $sessao;
}

function falaBase64url(string $valor): string
{
    return rtrim(strtr(base64_encode($valor), '+/', '-_'), '=');
}

function falaGoogleTrocarCodigo(string $codigo, string $verificador, array $config): string
{
    $cliente = curl_init(FALA_GOOGLE_TOKEN);
    if ($cliente === false || !curl_setopt_array($cliente, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => http_build_query([
            'code' => $codigo,
            'code_verifier' => $verificador,
            'client_id' => $config['clientId'],
            'client_secret' => $config['clientSecret'],
            'redirect_uri' => FALA_CALLBACK,
            'grant_type' => 'authorization_code',
        ], '', '&', PHP_QUERY_RFC3986),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROXY => '',
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_HTTPHEADER => ['Accept: application/json', 'Content-Type: application/x-www-form-urlencoded'],
    ])) {
        throw new RuntimeException('Conexão direta com o Google indisponível');
    }
    $resposta = curl_exec($cliente);
    if (!is_string($resposta) || curl_getinfo($cliente, CURLINFO_RESPONSE_CODE) !== 200) {
        throw new RuntimeException('Resposta do Google indisponível');
    }
    $token = json_decode($resposta, true, 16, JSON_THROW_ON_ERROR)['id_token'] ?? null;
    if (!is_string($token)) {
        throw new RuntimeException('Resposta do Google inválida');
    }
    return $token;
}

function falaGooglePerfil(string $token, string $cliente, string $nonce, int $agora): array
{
    // OIDC Core 3.1.3.7 permite confiar no TLS direto do token endpoint nesta troca server-side.
    // A única origem deste token é o POST verificado acima. Não aceitamos tokens do navegador.
    if (strlen($token) > 16384 || !preg_match('/\A([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+\z/', $token, $partes)) {
        throw new RuntimeException('Token do Google inválido');
    }
    $cabecalho = json_decode(base64_decode(strtr($partes[1], '-_', '+/'), true) ?: '', true, 8, JSON_THROW_ON_ERROR);
    $perfil = json_decode(base64_decode(strtr($partes[2], '-_', '+/'), true) ?: '', true, 16, JSON_THROW_ON_ERROR);
    $publico = $perfil['aud'] ?? null;
    $autorizado = $perfil['azp'] ?? $cliente;
    $expira = $perfil['exp'] ?? null;
    $emitido = $perfil['iat'] ?? null;
    $recebido = $perfil['nonce'] ?? null;
    $sub = $perfil['sub'] ?? null;
    $nome = $perfil['name'] ?? null;
    if (($cabecalho['alg'] ?? '') !== 'RS256' || !in_array($perfil['iss'] ?? '', ['https://accounts.google.com', 'accounts.google.com'], true)
        || ($publico !== $cliente && $publico !== [$cliente]) || $autorizado !== $cliente
        || !is_int($expira) || $expira <= $agora || !is_int($emitido) || $emitido < $agora - FALA_TTL_ESTADO - 60 || $emitido > $agora + 60
        || !is_string($recebido) || !hash_equals($nonce, $recebido) || !falaSubValido($sub)
        || !is_string($nome) || trim($nome) === '' || strlen($nome) > 512) {
        throw new RuntimeException('Identidade do Google inválida');
    }
    $email = $perfil['email'] ?? null;
    return [
        'sub' => $sub,
        'nome' => trim($nome),
        'foto' => falaFoto($perfil['picture'] ?? null),
        'email' => ($perfil['email_verified'] ?? null) === true && is_string($email) && strlen($email) <= 254
            && preg_match('/\A[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+\z/u', $email) ? $email : null,
        'vence' => min($agora + FALA_TTL_SESSAO, $expira),
    ];
}

function falaSubValido(mixed $sub): bool
{
    return is_string($sub) && preg_match('/\A[A-Za-z0-9_-]{1,255}\z/', $sub) === 1;
}

function falaFoto(mixed $url): ?string
{
    if (!is_string($url) || strlen($url) > 3072) {
        return null;
    }
    $partes = parse_url($url);
    $host = strtolower($partes['host'] ?? '');
    $hostPermitido = $host === 'googleusercontent.com' || str_ends_with($host, '.googleusercontent.com');
    parse_str($partes['query'] ?? '', $parametros);
    if (($partes['scheme'] ?? '') !== 'https' || !$hostPermitido || isset($partes['user']) || isset($partes['pass']) || isset($partes['port']) || isset($parametros['access_token'])) {
        return null;
    }
    return $url;
}

function falaLogin(FalaArmazenamento $armazenamento, array $config): never
{
    if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site') {
        throw new FalaRejeicao('sem_permissao', 403);
    }
    $estado = bin2hex(random_bytes(32));
    $pedido = [
        'vence' => time() + FALA_TTL_ESTADO,
        'nonce' => falaBase64url(random_bytes(32)),
        'verificador' => falaBase64url(random_bytes(32)),
    ];
    $antigo = falaChaveCookie(FALA_COOKIE_ESTADO);
    $armazenamento->alterar(static function (array &$dados) use ($estado, $pedido, $antigo): void {
        if ($antigo !== null) {
            unset($dados['estados'][$antigo]);
        }
        if (count($dados['estados']) >= 1000) {
            throw new FalaRejeicao('indisponivel', 503);
        }
        $dados['estados'][hash('sha256', $estado)] = $pedido;
    });
    falaCookie(FALA_COOKIE_ESTADO, $estado, $pedido['vence']);
    falaRedirecionar(FALA_GOOGLE_AUTORIZAR . '?' . http_build_query([
        'client_id' => $config['clientId'], 'redirect_uri' => FALA_CALLBACK, 'state' => $estado,
        'response_type' => 'code', 'scope' => 'openid profile email', 'prompt' => 'select_account',
        'nonce' => $pedido['nonce'], 'code_challenge' => falaBase64url(hash('sha256', $pedido['verificador'], true)),
        'code_challenge_method' => 'S256',
    ], '', '&', PHP_QUERY_RFC3986));
}

function falaRetorno(FalaArmazenamento $armazenamento, array $config): never
{
    $chave = falaChaveCookie(FALA_COOKIE_ESTADO);
    $estado = $_GET['state'] ?? '';
    falaCookie(FALA_COOKIE_ESTADO, '', time() - 3600);
    if ($chave === null || !is_string($estado) || !preg_match('/\A[a-f0-9]{64}\z/', $estado) || !hash_equals($chave, hash('sha256', $estado))) {
        falaResultadoLogin('erro');
    }
    $pedido = $armazenamento->alterar(static function (array &$dados) use ($chave): ?array {
        $pedido = $dados['estados'][$chave] ?? null;
        unset($dados['estados'][$chave]);
        return $pedido;
    });
    if ($pedido === null) {
        falaResultadoLogin('erro');
    }
    if (isset($_GET['error'])) {
        falaResultadoLogin($_GET['error'] === 'access_denied' ? 'cancelado' : 'erro');
    }
    $codigo = $_GET['code'] ?? null;
    if (!is_string($codigo) || $codigo === '' || strlen($codigo) > 4096) {
        falaResultadoLogin('erro');
    }
    $token = falaGoogleTrocarCodigo($codigo, $pedido['verificador'], $config);
    $sessao = falaGooglePerfil($token, $config['clientId'], $pedido['nonce'], time());
    $sessao['csrf'] = bin2hex(random_bytes(32));
    $cookie = bin2hex(random_bytes(32));
    $antigo = falaChaveCookie(FALA_COOKIE_SESSAO);
    $armazenamento->alterar(static function (array &$dados) use ($antigo, $cookie, $sessao): void {
        if ($antigo !== null) {
            unset($dados['sessoes'][$antigo]);
        }
        $dados['sessoes'][hash('sha256', $cookie)] = $sessao;
    });
    falaCookie(FALA_COOKIE_SESSAO, $cookie, $sessao['vence']);
    falaResultadoLogin('ok');
}

function falaComentarios(FalaArmazenamento $armazenamento, ?string $chave, ?string $adminSub): never
{
    $categoria = $_GET['categoria'] ?? null;
    if ($categoria !== null && !in_array($categoria, FALA_CATEGORIAS, true)) {
        throw new FalaRejeicao('dados_invalidos', 400);
    }
    $limite = filter_var($_GET['limite'] ?? 20, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 50]]);
    $offset = filter_var($_GET['offset'] ?? 0, FILTER_VALIDATE_INT, ['options' => ['min_range' => 0]]);
    if ($limite === false || $offset === false) {
        throw new FalaRejeicao('dados_invalidos', 400);
    }
    $resultado = $armazenamento->consultar(static function (array $dados) use ($categoria, $limite, $offset, $chave, $adminSub): array {
        $comentarios = $dados['comentarios'];
        if ($categoria !== null) {
            $comentarios = array_filter($comentarios, static fn (array $comentario): bool => $comentario['categoria'] === $categoria);
        }
        $pagina = array_slice(array_reverse($comentarios), $offset, $limite);
        $sessao = falaSessao($dados, $chave);
        return [
            'comentarios' => array_map(static fn (array $item): array => falaComentarioPublico($item, $sessao, $adminSub), $pagina),
            'total' => count($comentarios),
        ];
    });
    falaJson($resultado);
}

function falaPossuiComentario(?array $sessao, array $comentario): bool
{
    return $sessao !== null && $sessao['sub'] === ($comentario['autorSub'] ?? null);
}

function falaComentarioPublico(array $comentario, ?array $sessao, ?string $adminSub): array
{
    $autor = falaAutor($comentario['autor']);
    $exibeEmail = is_string($comentario['emailPublicado']['endereco'] ?? null) && isset($comentario['emailPublicado']['autorizadoEm']);
    if ($exibeEmail) {
        $autor['email'] = $comentario['emailPublicado']['endereco'];
    }
    $dono = falaPossuiComentario($sessao, $comentario);
    return [
        'id' => $comentario['publico'], 'autor' => $autor, 'texto' => $comentario['texto'],
        'categoria' => $comentario['categoria'], 'data' => $comentario['data'],
        'podeExcluir' => $dono || falaAdministrador($sessao, $adminSub),
        'podeOcultarEmail' => $dono && $exibeEmail,
    ];
}

function falaEntradaJson(): array
{
    $tipo = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '', 2)[0]));
    $tamanhoMaximo = 10000;
    $corpo = stream_get_contents(fopen('php://input', 'r'), $tamanhoMaximo + 1);
    $entrada = is_string($corpo) && strlen($corpo) <= $tamanhoMaximo && $tipo === 'application/json' ? json_decode($corpo, true, 8) : null;
    if (!is_array($entrada)) {
        throw new FalaRejeicao('dados_invalidos', 400);
    }
    return $entrada;
}

function falaPublicar(FalaArmazenamento $armazenamento, ?string $chave, ?string $adminSub): never
{
    $armazenamento->consultar(static fn (array $dados): array => falaValidarSessao($dados, $chave));
    $entrada = falaEntradaJson();
    $original = $entrada['texto'] ?? null;
    $texto = is_string($original) ? preg_replace('/^\s+|\s+$/u', '', $original) : null;
    $categoria = $entrada['categoria'] ?? null;
    if (!is_string($texto) || !in_array($categoria, FALA_CATEGORIAS, true) || !preg_match('/\A.{12,700}\z/us', $texto) || preg_match('/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/', $texto)) {
        throw new FalaRejeicao('dados_invalidos', 400);
    }
    $motivo = falaMotivoModeracao($texto);
    if ($motivo !== null) {
        throw new FalaRejeicao($motivo, 422);
    }
    $exibirEmail = ($entrada['exibirEmail'] ?? false) === true;
    $comentario = $armazenamento->alterar(static function (array &$dados) use ($chave, $texto, $categoria, $exibirEmail, $adminSub): array {
        $sessao = falaValidarSessao($dados, $chave);
        $agora = time();
        if ($exibirEmail && !is_string($sessao['email'] ?? null)) {
            throw new FalaRejeicao('email_nao_verificado', 400);
        }
        for ($indice = count($dados['comentarios']) - 1; $indice >= 0; $indice--) {
            $anterior = $dados['comentarios'][$indice];
            if ($anterior['criado'] + 30 <= $agora) {
                break;
            }
            if (falaPossuiComentario($sessao, $anterior)) {
                throw new FalaRejeicao('aguarde', 429);
            }
        }
        $comentario = [
            'autorSub' => $sessao['sub'], 'publico' => bin2hex(random_bytes(16)), 'autor' => falaAutor($sessao), 'texto' => $texto,
            'categoria' => $categoria, 'data' => gmdate(DATE_ATOM, $agora), 'criado' => $agora,
        ];
        if ($exibirEmail) {
            $comentario['emailPublicado'] = ['endereco' => $sessao['email'], 'autorizadoEm' => $comentario['data']];
        }
        $dados['comentarios'][] = $comentario;
        return falaComentarioPublico($comentario, $sessao, $adminSub);
    });
    falaJson(['comentario' => $comentario], 201);
}

function falaAlterarComentario(FalaArmazenamento $armazenamento, ?string $chave, ?string $adminSub, bool $ocultar): never
{
    $id = falaEntradaJson()['id'] ?? null;
    if (!is_string($id) || !preg_match('/\A[a-f0-9]{32}\z/', $id)) {
        throw new FalaRejeicao('dados_invalidos', 400);
    }
    $resultado = $armazenamento->alterar(static function (array &$dados) use ($chave, $adminSub, $id, $ocultar): array {
        $sessao = falaValidarSessao($dados, $chave);
        foreach ($dados['comentarios'] as $indice => $comentario) {
            if ($comentario['publico'] !== $id) {
                continue;
            }
            $dono = falaPossuiComentario($sessao, $comentario);
            if (!$dono && ($ocultar || !falaAdministrador($sessao, $adminSub))) {
                throw new FalaRejeicao('sem_permissao', 403);
            }
            if ($ocultar) {
                unset($comentario['emailPublicado']);
                $dados['comentarios'][$indice] = $comentario;
                return ['comentario' => falaComentarioPublico($comentario, $sessao, $adminSub)];
            }
            array_splice($dados['comentarios'], $indice, 1);
            return ['removido' => $id];
        }
        throw new FalaRejeicao('comentario_indisponivel', 404);
    });
    falaJson($resultado);
}

function falaExcluirMeusDados(FalaArmazenamento $armazenamento, ?string $chave): never
{
    $codigo = $armazenamento->alterar(static function (array &$dados) use ($chave): string {
        $sub = falaValidarSessao($dados, $chave)['sub'];
        $dados['comentarios'] = array_values(array_filter($dados['comentarios'], static fn (array $comentario): bool => ($comentario['autorSub'] ?? null) !== $sub));
        $dados['sessoes'] = array_filter($dados['sessoes'], static fn (array $sessao): bool => ($sessao['sub'] ?? null) !== $sub);
        $codigo = bin2hex(random_bytes(16));
        $dados['exclusoes'][$codigo] = ['vence' => time() + 30 * 86400];
        return $codigo;
    });
    falaCookie(FALA_COOKIE_SESSAO, '', time() - 3600);
    falaJson(['url' => FALA_ORIGEM . '/fala-api.php?rota=confirmar-exclusao&codigo=' . $codigo, 'confirmation_code' => $codigo]);
}

function falaConfirmarExclusao(FalaArmazenamento $armazenamento): never
{
    $codigo = $_GET['codigo'] ?? '';
    $valido = is_string($codigo) && preg_match('/\A[a-f0-9]{32}\z/', $codigo) && $armazenamento->consultar(static fn (array $dados): bool => ($dados['exclusoes'][$codigo]['vence'] ?? 0) > time());
    http_response_code($valido ? 200 : 404);
    header('Content-Type: text/html; charset=utf-8');
    $mensagem = $valido ? 'Os dados da sua conta vinculados ao Fala, Araras! foram excluídos.' : 'O código é inválido ou já expirou.';
    echo '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Exclusão de dados | Radar Araras</title><main><h1>Exclusão de dados</h1><p>' . $mensagem . '</p><a href="/fala-araras/">Voltar ao Fala, Araras!</a></main></html>';
    exit;
}

function falaAtender(): never
{
    ini_set('display_errors', '0');
    umask(0077);
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('X-Robots-Tag: noindex, nofollow');
    header('Referrer-Policy: no-referrer');
    header('Content-Security-Policy: default-src \'none\'; frame-ancestors \'none\'');
    $rota = $_GET['rota'] ?? '';
    $metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $metodos = [
        'comentarios' => ['GET', 'POST'], 'sessao' => ['GET'], 'entrar' => ['GET'], 'retorno' => ['GET'],
        'sair' => ['POST'], 'excluir' => ['POST'], 'ocultar-email' => ['POST'],
        'excluir-meus-dados' => ['POST'], 'confirmar-exclusao' => ['GET'],
    ];
    try {
        if (($_SERVER['HTTP_HOST'] ?? '') !== 'radarararas.com.br' || ($_SERVER['HTTPS'] ?? '') !== 'on') {
            throw new FalaRejeicao('sem_permissao', 403);
        }
        if (!is_string($rota) || !isset($metodos[$rota])) {
            throw new FalaRejeicao('dados_invalidos', 404);
        }
        if (!in_array($metodo, $metodos[$rota], true)) {
            header('Allow: ' . implode(', ', $metodos[$rota]));
            throw new FalaRejeicao('dados_invalidos', 405);
        }
        if ($metodo === 'POST' && ($_SERVER['HTTP_ORIGIN'] ?? '') !== FALA_ORIGEM) {
            throw new FalaRejeicao('sem_permissao', 403);
        }
        $pasta = dirname(__DIR__) . '/.radar-araras';
        $configuracao = $pasta . '/fala-config.json';
        if (!is_readable($configuracao)) {
            throw new FalaRejeicao('indisponivel', 503);
        }
        $config = json_decode(file_get_contents($configuracao), true, 8, JSON_THROW_ON_ERROR);
        if (!is_string($config['clientId'] ?? null) || !preg_match('/\A\d+-[a-z0-9_-]+\.apps\.googleusercontent\.com\z/i', $config['clientId'])
            || !is_string($config['clientSecret'] ?? null) || !preg_match('/\A[a-z0-9_-]{16,128}\z/i', $config['clientSecret'])) {
            throw new FalaRejeicao('indisponivel', 503);
        }

        $aberto = ($config['publicacoesAbertas'] ?? false) === true;
        $adminSub = falaSubValido($config['adminSub'] ?? null) ? $config['adminSub'] : null;
        if (!$aberto && $metodo === 'POST' && $rota !== 'sair') {
            throw new FalaRejeicao('indisponivel', 503);
        }
        $armazenamento = new FalaArmazenamento($pasta);
        $chave = falaChaveCookie(FALA_COOKIE_SESSAO);
        match ($rota) {
            'comentarios' => $metodo === 'GET' ? falaComentarios($armazenamento, $chave, $adminSub) : falaPublicar($armazenamento, $chave, $adminSub),
            'sessao' => falaSessaoAtiva($armazenamento, $chave, $adminSub, $aberto),
            'entrar' => falaLogin($armazenamento, $config),
            'retorno' => falaRetorno($armazenamento, $config),
            'sair' => falaSair($armazenamento, $chave),
            'excluir' => falaAlterarComentario($armazenamento, $chave, $adminSub, false),
            'ocultar-email' => falaAlterarComentario($armazenamento, $chave, $adminSub, true),
            'excluir-meus-dados' => falaExcluirMeusDados($armazenamento, $chave),
            'confirmar-exclusao' => falaConfirmarExclusao($armazenamento),
        };
    } catch (FalaRejeicao $rejeicao) {
        falaJson(['erro' => $rejeicao->getMessage()], $rejeicao->getCode());
    } catch (Throwable) {
        error_log('Fala, Araras! Falha interna ao processar a solicitação.');
        if ($rota === 'retorno') {
            falaResultadoLogin('erro');
        }
        falaJson(['erro' => 'indisponivel'], 503);
    }
}

function falaSessaoAtiva(FalaArmazenamento $armazenamento, ?string $chave, ?string $adminSub, bool $aberto): never
{
    $sessao = $chave === null ? null : $armazenamento->consultar(static fn (array $dados): ?array => falaSessao($dados, $chave));
    $usuario = $sessao === null ? null : falaAutor($sessao) + ['email' => $sessao['email'] ?? null, 'administrador' => falaAdministrador($sessao, $adminSub)];
    falaJson(['usuario' => $usuario, 'csrf' => $sessao['csrf'] ?? null, 'configurado' => true, 'publicacoesAbertas' => $aberto]);
}

function falaSair(FalaArmazenamento $armazenamento, ?string $chave): never
{
    $armazenamento->alterar(static function (array &$dados) use ($chave): void {
        falaValidarSessao($dados, $chave);
        unset($dados['sessoes'][$chave]);
    });
    falaCookie(FALA_COOKIE_SESSAO, '', time() - 3600);
    falaJson(['usuario' => null, 'csrf' => null]);
}

if (PHP_SAPI !== 'cli') {
    falaAtender();
}
