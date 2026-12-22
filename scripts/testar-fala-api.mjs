import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// Os dados simulados são criados apenas no diretório temporário deste teste.
const pasta = await mkdtemp(join(tmpdir(), 'fala-araras-'));
const publica = join(pasta, 'public_html');
const privada = join(pasta, '.radar-araras');
const origem = 'https://radarararas.com.br';
const clientId = '123456789012-fala-automacao.apps.googleusercontent.com';
const clientSecret = randomBytes(16).toString('hex');
const adminSub = '123456789000000000003';
const texto = 'O vereador precisa explicar o voto nesse projeto.';
const nome = 'Perfil de teste';
const email = 'local@example.test';
const enviar = (headers, dados) => ({ method: 'POST', headers, body: JSON.stringify(dados) });
const comentar = (headers, texto, dados = {}) => enviar(headers, { texto, categoria: 'critica', ...dados });
const sessaoDeTeste = (sub, email) => {
  const cookie = randomBytes(32).toString('hex');
  const csrf = randomBytes(32).toString('hex');
  return {
    hash: createHash('sha256').update(cookie).digest('hex'),
    headers: { cookie: '__Host-fala-sessao=' + cookie, 'x-csrf-token': csrf, origin: origem, 'content-type': 'application/json' },
    sessao: { sub, nome, foto: null, email, csrf, vence: Math.floor(Date.now() / 1000) + 300 },
  };
};
const autor = sessaoDeTeste('123456789000000000001', email);
const outro = sessaoDeTeste('123456789000000000002', null);
const admin = sessaoDeTeste(adminSub, 'admin@example.test');
const expirado = sessaoDeTeste('123456789000000000004', 'expirado@example.test');
const php = process.env.PHP_EXE || 'php';

function conferirClaimsGoogle() {
  const nonce = randomBytes(32).toString('base64url');
  const agora = Math.floor(Date.now() / 1000);
  const perfil = {
    iss: 'https://accounts.google.com', aud: clientId, azp: clientId, iat: agora, exp: agora + 3600,
    sub: adminSub, nonce, name: nome, email, email_verified: true, picture: 'https://lh3.googleusercontent.com/foto',
  };
  // O parser recebe o resultado do POST HTTPS direto do servidor. O teste exercita as claims dessa etapa.
  const codificar = valor => Buffer.from(JSON.stringify(valor)).toString('base64url');
  const token = (claims = {}, alg = 'RS256') => `${codificar({ alg })}.${codificar({ ...perfil, ...claims })}.teste`;
  const amostras = [token(), token({ email_verified: false, picture: 'https://outra-origem.example.test/foto' }),
    token({ iss: 'https://outra-origem.example.test' }), token({ aud: 'outro-cliente' }), token({ azp: 'outro-cliente' }),
    token({ nonce: 'outro-pedido' }), token({ exp: agora }), token({ iat: agora - 10000 }), token({ sub: '' }), token({}, 'none')];
  const programa = `require $argv[1];
    [$clientId, $nonce, $agora, $amostras] = json_decode(stream_get_contents(STDIN), true, 32, JSON_THROW_ON_ERROR);
    $respostas = array_map(static function ($token) use ($clientId, $nonce, $agora) {
        try { return falaGooglePerfil($token, $clientId, $nonce, $agora); } catch (Throwable) { return null; }
    }, $amostras);
    echo json_encode($respostas, JSON_THROW_ON_ERROR);`;
  const [valido, emailNaoVerificado, ...invalidos] = JSON.parse(execFileSync(php, ['-r', programa, '--', fileURLToPath(new URL('../dist/fala-api.php', import.meta.url))], {
    input: JSON.stringify([clientId, nonce, agora, amostras]), encoding: 'utf8',
  }));
  assert.deepEqual(valido, { sub: adminSub, nome, email, foto: perfil.picture, vence: perfil.exp });
  assert.equal(emailNaoVerificado.email, null);
  assert.equal(emailNaoVerificado.foto, null);
  assert.ok(invalidos.every(resposta => resposta === null));
}

let servidor;
try {
  conferirClaimsGoogle();
  await Promise.all([mkdir(publica), mkdir(privada)]);
  await Promise.all(['fala-api.php', 'fala-moderacao.php'].map(nome => cp(new URL(`../dist/${nome}`, import.meta.url), join(publica, nome))));
  await writeFile(join(pasta, 'router.php'), `<?php
if (parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) !== '/fala-api.php') {
    return false;
}
$_SERVER['HTTPS'] = 'on';
$_SERVER['HTTP_HOST'] = 'radarararas.com.br';
require __DIR__ . '/public_html/fala-api.php';
`);
  const reserva = createServer().listen(0, '127.0.0.1');
  await once(reserva, 'listening');
  const { port } = reserva.address();
  await new Promise(resolve => reserva.close(resolve));
  servidor = spawn(php, ['-S', `127.0.0.1:${port}`, '-t', publica, join(pasta, 'router.php')], { stdio: 'ignore' });
  await once(servidor, 'spawn');
  const api = (rota, opcoes) => fetch(`http://127.0.0.1:${port}/fala-api.php?rota=${rota}`, { redirect: 'manual', ...opcoes });

  for (let tentativas = 0; ; tentativas += 1) {
    try {
      assert.equal((await api('comentarios')).status, 503);
      break;
    } catch (erro) {
      if (tentativas >= 20 || erro instanceof assert.AssertionError) throw erro;
      await setTimeout(50);
    }
  }
  const config = join(privada, 'fala-config.json');
  await writeFile(config, JSON.stringify({ clientId, clientSecret, adminSub, publicacoesAbertas: false }));
  assert.deepEqual(await (await api('comentarios&limite=5')).json(), { comentarios: [], total: 0 });
  assert.deepEqual(await (await api('sessao')).json(), { usuario: null, csrf: null, configurado: true, publicacoesAbertas: false });
  assert.equal((await api('comentarios', comentar({ origin: 'https://exemplo.test' }, texto))).status, 403);

  const banco = join(privada, 'fala-dados.json');
  await writeFile(banco, JSON.stringify({
    comentarios: [], estados: {}, exclusoes: {}, sessoes: {
      [autor.hash]: autor.sessao, [outro.hash]: outro.sessao, [admin.hash]: admin.sessao,
      [expirado.hash]: { ...expirado.sessao, vence: 0 },
    },
  }));
  assert.equal((await api('comentarios', comentar(autor.headers, texto))).status, 503);
  for (const rota of ['excluir', 'ocultar-email', 'excluir-meus-dados']) {
    assert.equal((await api(rota, enviar(admin.headers, { id: 'b'.repeat(32) }))).status, 503);
  }
  assert.equal((await (await api('sessao', { headers: admin.headers })).json()).usuario.administrador, true);
  await writeFile(config, JSON.stringify({ clientId, clientSecret, adminSub, publicacoesAbertas: true }));
  assert.equal((await api('comentarios', comentar({ origin: origem }, texto))).status, 401);

  const login = await api('entrar');
  const destino = new URL(login.headers.get('location'));
  const estado = destino.searchParams.get('state');
  const cookieEstado = login.headers.get('set-cookie').split(';')[0];
  assert.equal(login.status, 303);
  assert.equal(destino.origin + destino.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(destino.searchParams.get('scope'), 'openid profile email');
  assert.equal(destino.searchParams.get('client_id'), clientId);
  assert.equal(destino.searchParams.get('redirect_uri'), origem + '/fala-api.php?rota=retorno');
  assert.equal(destino.searchParams.get('code_challenge_method'), 'S256');
  const estadoGravado = JSON.parse(await readFile(banco, 'utf8')).estados[createHash('sha256').update(estado).digest('hex')];
  assert.equal(destino.searchParams.get('code_challenge'), createHash('sha256').update(estadoGravado.verificador).digest('base64url'));
  assert.equal(destino.searchParams.get('nonce'), estadoGravado.nonce);
  assert.equal(destino.searchParams.has('code_verifier'), false);
  assert.equal(destino.searchParams.has('client_secret'), false);
  assert.match(login.headers.get('set-cookie'), /secure; HttpOnly; SameSite=Lax/i);
  assert.match((await api(`retorno&state=${estado}&error=access_denied`, { headers: { cookie: cookieEstado } })).headers.get('location'), /login=cancelado/);
  assert.match((await api(`retorno&state=${estado}&error=access_denied`, { headers: { cookie: cookieEstado } })).headers.get('location'), /login=erro/);

  assert.deepEqual(await (await api('sessao', { headers: autor.headers })).json(), {
    usuario: { nome, foto: null, email, administrador: false }, csrf: autor.sessao.csrf, configurado: true, publicacoesAbertas: true,
  });
  assert.equal((await api('comentarios', comentar(expirado.headers, texto))).status, 401);
  assert.equal((await api('comentarios', comentar({ ...autor.headers, 'x-csrf-token': 'invalido' }, texto))).status, 403);
  assert.equal((await api('comentarios', comentar(outro.headers, texto, { exibirEmail: true, email }))).status, 400);
  assert.deepEqual(await (await api('comentarios', comentar(autor.headers, 'Que p0rra de decisão foi essa?'))).json(), { erro: 'palavrao' });
  assert.deepEqual(await (await api('comentarios', comentar(autor.headers, 'O vereador João é um vagabundo.'))).json(), { erro: 'ataque_pessoal' });
  assert.deepEqual(await (await api('comentarios', comentar(autor.headers, 'Quero tirar essa ｍｅｒｄａ do lugar.'))).json(), { erro: 'palavrao' });
  const concorrentes = await Promise.all([
    api('comentarios', comentar(autor.headers, texto, { email: 'outro@example.test', exibirEmail: true })),
    api('comentarios', comentar(autor.headers, texto, { email: 'outro@example.test', exibirEmail: true })),
  ]);
  assert.deepEqual(concorrentes.map(resposta => resposta.status).sort(), [201, 429]);
  const { comentarios, total } = await (await api('comentarios&limite=5&categoria=critica')).json();
  assert.equal(total, 1);
  assert.deepEqual(comentarios.map(({ id: identificador, data, ...comentario }) => comentario), [{
    autor: { nome, foto: null, email }, texto, categoria: 'critica', podeExcluir: false, podeOcultarEmail: false,
  }]);
  assert.match(comentarios[0].id, /^[a-f0-9]{32}$/);
  assert.equal((await (await api('comentarios&categoria=sugestao')).json()).total, 0);
  const id = comentarios[0].id;
  assert.equal((await (await api('comentarios', { headers: autor.headers })).json()).comentarios[0].podeOcultarEmail, true);
  assert.equal((await (await api('comentarios', { headers: admin.headers })).json()).comentarios[0].podeExcluir, true);
  assert.equal((await api('excluir', enviar(outro.headers, { id }))).status, 403);
  assert.equal((await api('ocultar-email', enviar(admin.headers, { id }))).status, 403);
  const oculto = (await (await api('ocultar-email', enviar(autor.headers, { id }))).json()).comentario;
  assert.equal(oculto.autor.email, undefined);
  assert.equal(oculto.texto, texto);
  assert.equal(oculto.podeOcultarEmail, false);
  assert.equal(JSON.parse(await readFile(banco, 'utf8')).comentarios[0].emailPublicado, undefined);
  assert.equal((await api('excluir', enviar(admin.headers, { id }))).status, 200);
  assert.equal((await api('excluir', enviar(admin.headers, { id }))).status, 404);
  const segundo = await api('comentarios', comentar(autor.headers, texto, { email, exibirEmail: 'true' }));
  assert.equal(segundo.status, 201);
  const privado = (await segundo.json()).comentario;
  assert.equal(privado.autor.email, undefined);
  assert.equal((await api('excluir', enviar(autor.headers, { id: privado.id }))).status, 200);

  assert.equal((await api('comentarios', comentar(autor.headers, texto))).status, 201);
  const exclusao = await (await api('excluir-meus-dados', enviar(autor.headers, {}))).json();
  assert.match(exclusao.confirmation_code, /^[a-f0-9]{32}$/);
  assert.equal(exclusao.url, origem + '/fala-api.php?rota=confirmar-exclusao&codigo=' + exclusao.confirmation_code);
  assert.match(await (await api('confirmar-exclusao&codigo=' + exclusao.confirmation_code)).text(), /foram excluídos/);
  assert.deepEqual(await (await api('comentarios')).json(), { comentarios: [], total: 0 });
  assert.deepEqual(await (await api('sessao', { headers: autor.headers })).json(), { usuario: null, csrf: null, configurado: true, publicacoesAbertas: true });
  console.log('Rotas, moderação, autoria, e-mail com autorização, administração, CSRF, concorrência e início do OAuth conferidos. A troca real de código com o Google é validada separadamente.');
} finally {
  if (servidor?.exitCode === null && servidor.pid) {
    const finalizado = once(servidor, 'exit');
    servidor.kill();
    await finalizado;
  }
  for (const caminho of [
    join(pasta, 'router.php'), join(publica, 'fala-api.php'), join(publica, 'fala-moderacao.php'),
    join(privada, 'fala.lock'), join(privada, 'fala-dados.json'), join(privada, 'fala-config.json'),
  ]) {
    await unlink(caminho).catch(erro => { if (erro.code !== 'ENOENT') throw erro; });
  }
  for (const diretorio of [publica, privada, pasta]) {
    await rmdir(diretorio).catch(erro => { if (erro.code !== 'ENOENT') throw erro; });
  }
}
