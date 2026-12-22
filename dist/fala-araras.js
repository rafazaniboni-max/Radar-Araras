(() => {
  const pagina = document.querySelector('[data-fala-pagina]');
  if (!pagina) return;

  const campo = nome => document.getElementById('fala-' + nome);
  const form = campo('form');
  const categoria = campo('categoria');
  const texto = campo('texto');
  const publicar = form.querySelector('button[type="submit"]');
  const sair = campo('sair');
  const excluir = campo('excluir');
  const entrar = campo('entrar');
  const opcaoEmail = campo('opcao-email');
  const exibirEmail = campo('exibir-email');
  const dialogo = campo('dialogo');
  const lista = campo('comentarios');
  const filtros = pagina.querySelectorAll('[data-fala-filtro]');
  const mais = campo('mais');
  const statusMural = campo('mural-status');
  const statusAcao = campo('acao-status');
  const statusForm = campo('form-status');
  const statusLogin = campo('login-status');
  const categorias = new Map([
    ['sugestao', 'Sugestão'],
    ['pedido', 'Pedido de melhoria'],
    ['critica', 'Crítica']
  ]);
  const dataBrasil = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' });
  const limite = 15;
  const comentariosExibidos = new Set();
  let csrf = null;
  let publicacoesAbertas = false;
  let ocupado = false;
  let comentarioParaExcluir = null;
  let filtro = '';
  let offset = 0;
  let total = 0;
  let buscando;

  async function api(rota, { consulta = {}, dados, signal } = {}) {
    const parametros = new URLSearchParams({ rota, ...consulta });
    const opcoes = {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal,
      headers: { Accept: 'application/json' }
    };
    if (dados !== undefined) {
      opcoes.method = 'POST';
      opcoes.headers['Content-Type'] = 'application/json';
      opcoes.headers['X-CSRF-Token'] = csrf;
      opcoes.body = JSON.stringify(dados);
    }
    const resposta = await fetch('/fala-api.php?' + parametros, opcoes);
    return { resposta, resultado: await resposta.json() };
  }

  function elemento(tag, classe, conteudo) {
    const no = document.createElement(tag);
    if (classe) no.className = classe;
    if (conteudo !== undefined) no.textContent = conteudo;
    return no;
  }

  function exibirFoto(imagem, caminho) {
    imagem.hidden = true;
    imagem.removeAttribute('src');
    if (typeof caminho !== 'string' || !caminho) return;
    let url;
    try {
      url = new URL(caminho);
    } catch {
      return;
    }
    if (url.protocol !== 'https:' || url.username || url.password ||
        !/(^|\.)googleusercontent\.com$/i.test(url.hostname)) return;
    imagem.hidden = false;
    imagem.src = url.href;
  }

  function cartao(comentario) {
    const item = elemento('li');
    const artigo = elemento('article', 'fala-comentario');
    const avatar = elemento('img');
    avatar.alt = '';
    avatar.width = 44;
    avatar.height = 44;
    avatar.loading = 'lazy';
    avatar.referrerPolicy = 'no-referrer';
    avatar.addEventListener('error', () => { avatar.hidden = true; }, { once: true });
    exibirFoto(avatar, comentario.autor.foto);
    const corpo = elemento('div', 'fala-comentario-corpo');
    const meta = elemento('header', 'fala-comentario-meta');
    const autoria = elemento('div', 'fala-autoria');
    const nome = elemento('strong', '', comentario.autor.nome);
    const data = elemento('time', '', dataBrasil.format(new Date(comentario.data)));
    data.dateTime = comentario.data;
    const tema = elemento('span', 'fala-categoria fala-categoria--' + comentario.categoria, categorias.get(comentario.categoria));
    autoria.append(nome, data);
    const email = comentario.autor.email;
    if (typeof email === 'string' && email) autoria.append(elemento('span', 'fala-email-publico', email));
    meta.append(autoria, tema);
    corpo.append(meta, elemento('p', 'fala-comentario-texto', comentario.texto));
    if (csrf && typeof comentario.id === 'string' && /^[a-f0-9]{32}$/.test(comentario.id)) {
      const acoes = elemento('div', 'fala-comentario-acoes');
      if (comentario.podeOcultarEmail === true && typeof email === 'string' && email) {
        acoes.append(botaoDeComentario('Ocultar e-mail', 'Ocultar meu e-mail neste comentário',
          () => alterarComentario(comentario.id, 'ocultar-email')));
      }
      if (comentario.podeExcluir === true) {
        const apagar = botaoDeComentario('Excluir comentário', 'Excluir comentário de ' + comentario.autor.nome, () => {
          comentarioParaExcluir = comentario.id;
          dialogo.returnValue = '';
          dialogo.showModal();
        });
        apagar.classList.add('fala-acao-excluir');
        acoes.append(apagar);
      }
      if (acoes.children.length) corpo.append(acoes);
    }
    artigo.append(avatar, corpo);
    item.append(artigo);
    return item;
  }

  function botaoDeComentario(texto, rotulo, acao) {
    const botao = elemento('button', 'fala-botao-texto', texto);
    botao.type = 'button';
    botao.disabled = ocupado;
    botao.setAttribute('aria-label', rotulo);
    botao.addEventListener('click', acao);
    return botao;
  }

  function comentarioValido(comentario) {
    return categorias.has(comentario?.categoria) &&
      typeof comentario.autor?.nome === 'string' &&
      typeof comentario.texto === 'string' &&
      typeof comentario.data === 'string' && Number.isFinite(Date.parse(comentario.data));
  }

  function avisarMural(mensagem) {
    statusMural.hidden = !mensagem;
    statusMural.textContent = mensagem;
  }

  async function carregarComentarios(reiniciar = false) {
    buscando?.abort();
    const pedido = new AbortController();
    buscando = pedido;
    const inicio = reiniciar ? 0 : offset;
    if (reiniciar) {
      offset = 0;
      total = 0;
      comentariosExibidos.clear();
      campo('total').textContent = '';
      lista.replaceChildren();
      mais.hidden = true;
    }
    lista.setAttribute('aria-busy', 'true');
    mais.disabled = true;
    avisarMural(inicio ? '' : 'Carregando comentários…');

    try {
      const consulta = { limite, offset: inicio };
      if (filtro) consulta.categoria = filtro;
      const { resposta, resultado } = await api('comentarios', { consulta, signal: pedido.signal });
      if (pedido.signal.aborted) return;
      if (!resposta.ok || !Array.isArray(resultado.comentarios) || !Number.isInteger(resultado.total)) {
        throw new Error('O mural está indisponível');
      }
      total = resultado.total;
      offset = inicio + resultado.comentarios.length;
      for (const comentario of resultado.comentarios.filter(comentarioValido)) {
        if (typeof comentario.id === 'string') {
          if (comentariosExibidos.has(comentario.id)) continue;
          comentariosExibidos.add(comentario.id);
        }
        lista.append(cartao(comentario));
      }
      campo('total').textContent = total ? total + (total === 1 ? ' comentário' : ' comentários') : '';
      avisarMural(total ? '' : filtro ? 'Nenhum comentário nesta categoria.' : 'Ainda não há comentários. Seja a primeira pessoa a escrever.');
      mais.hidden = offset >= total || !resultado.comentarios.length;
    } catch {
      if (pedido.signal.aborted) return;
      avisarMural('Os comentários estão temporariamente indisponíveis.');
      mais.textContent = 'Tentar novamente';
      mais.hidden = false;
      return;
    } finally {
      if (buscando === pedido) {
        lista.setAttribute('aria-busy', 'false');
        mais.disabled = false;
      }
    }
    mais.textContent = 'Mostrar mais comentários';
  }

  function selecionarFiltro(proximo) {
    statusAcao.textContent = '';
    filtro = proximo;
    for (const botao of filtros) {
      botao.setAttribute('aria-pressed', String(botao.dataset.falaFiltro === filtro));
    }
    return carregarComentarios(true);
  }

  for (const botao of filtros) {
    botao.addEventListener('click', () => selecionarFiltro(botao.dataset.falaFiltro));
  }
  mais.addEventListener('click', () => carregarComentarios());
  campo('perfil-foto').addEventListener('error', evento => { evento.currentTarget.hidden = true; });

  function exibirSessao(usuario, token) {
    csrf = usuario && typeof token === 'string' && token ? token : null;
    campo('usuario').hidden = !csrf;
    campo('visitante').hidden = Boolean(csrf);
    campo('perfil-nome').textContent = csrf ? usuario.nome : '';
    exibirFoto(campo('perfil-foto'), csrf ? usuario.foto : null);
    const email = csrf && typeof usuario.email === 'string' ? usuario.email : '';
    const perfilEmail = campo('perfil-email');
    if (perfilEmail.textContent !== email) exibirEmail.checked = false;
    perfilEmail.textContent = email;
    perfilEmail.hidden = !email;
    opcaoEmail.hidden = !email;
    campo('perfil-moderador').hidden = !csrf || usuario.administrador !== true;
    if (!csrf) pagina.querySelectorAll('.fala-comentario-acoes').forEach(acoes => acoes.remove());
    marcarOcupado(ocupado);
  }

  async function carregarSessao() {
    statusLogin.textContent = 'Carregando o acesso…';
    try {
      const { resposta, resultado } = await api('sessao');
      if (!resposta.ok) throw new Error('Login indisponível');
      publicacoesAbertas = resultado.publicacoesAbertas === true;
      exibirSessao(typeof resultado.usuario?.nome === 'string' ? resultado.usuario : null, resultado.csrf);
      entrar.hidden = resultado.configurado === false;
      statusLogin.textContent = entrar.hidden ? 'O acesso pelo Google está temporariamente indisponível.' : '';
      if (csrf && !publicacoesAbertas) statusForm.textContent = 'O mural ainda está em validação. A publicação será liberada após essa etapa.';
    } catch {
      exibirSessao(null, null);
      entrar.hidden = true;
      statusLogin.textContent = 'Não foi possível carregar o acesso. Atualize a página para tentar novamente.';
      return;
    }

    const url = new URL(location.href);
    const retorno = url.searchParams.get('login');
    if (!retorno) return;
    url.searchParams.delete('login');
    history.replaceState(null, '', url);
    if (retorno === 'ok' && csrf) {
      if (publicacoesAbertas) {
        statusForm.textContent = 'Você já pode escrever um comentário.';
        categoria.focus();
      }
      return;
    }
    statusLogin.textContent = retorno === 'cancelado'
      ? 'A entrada com o Google foi cancelada. Você pode tentar novamente.'
      : 'Não foi possível entrar com o Google. Tente novamente.';
  }

  function atualizarContagem() {
    texto.setCustomValidity('');
    campo('contagem').textContent = [...texto.value].length + ' / 700 caracteres';
  }

  function marcarOcupado(valor) {
    ocupado = valor;
    const escritaIndisponivel = ocupado || !publicacoesAbertas;
    publicar.disabled = escritaIndisponivel;
    sair.disabled = ocupado;
    excluir.disabled = ocupado;
    categoria.disabled = escritaIndisponivel;
    texto.readOnly = escritaIndisponivel;
    exibirEmail.disabled = escritaIndisponivel || opcaoEmail.hidden;
    for (const botao of lista.querySelectorAll('.fala-comentario-acoes button')) botao.disabled = ocupado;
  }

  const erros = new Map([
    ['palavrao', 'O robô identificou linguagem ofensiva. Revise o texto para publicar.'],
    ['ataque_pessoal', 'O robô identificou um possível ataque pessoal. Critique a atuação pública e revise o texto para publicar.'],
    ['dados_invalidos', 'Selecione uma categoria e escreva entre 12 e 700 caracteres.'],
    ['aguarde', 'Espere um pouco antes de publicar outro comentário.'],
    ['indisponivel', 'A publicação está temporariamente indisponível.'],
    ['email_nao_verificado', 'Sua conta não forneceu um e-mail verificado para mostrar.']
  ]);

  async function alterarComentario(id, acao) {
    if (ocupado || !csrf) return;
    marcarOcupado(true);
    statusAcao.textContent = '';
    const ocultar = acao === 'ocultar-email';
    try {
      const { resposta, resultado } = await api(acao, { dados: { id } });
      if (resposta.status === 401 || resposta.status === 403) {
        await carregarSessao();
        await carregarComentarios(true);
        statusAcao.textContent = csrf
          ? 'Sua conta não pode fazer essa alteração.'
          : 'Sua sessão expirou. Entre com o Google para continuar.';
        (csrf ? campo('titulo-mural') : entrar).focus({ preventScroll: true });
        return;
      }
      if (resposta.status === 404) {
        await carregarComentarios(true);
        statusAcao.textContent = 'Este comentário já foi removido.';
        campo('titulo-mural').focus({ preventScroll: true });
        return;
      }
      if (!resposta.ok) throw new Error(resultado.erro);
      await carregarComentarios(true);
      statusAcao.textContent = ocultar
        ? 'Seu e-mail foi ocultado. O comentário continua no mural.'
        : 'Comentário excluído.';
      campo('titulo-mural').focus({ preventScroll: true });
    } catch {
      statusAcao.textContent = 'Não foi possível confirmar a alteração. Atualize a página para conferir o mural.';
    } finally {
      marcarOcupado(false);
    }
  }

  dialogo.addEventListener('close', () => {
    const id = comentarioParaExcluir;
    comentarioParaExcluir = null;
    if (id && dialogo.returnValue === 'excluir') alterarComentario(id, 'excluir');
  });

  texto.addEventListener('input', atualizarContagem);
  form.addEventListener('submit', async evento => {
    evento.preventDefault();
    if (!csrf || publicar.disabled) return;
    const mensagem = texto.value.trim();
    const tamanho = [...mensagem].length;
    if (tamanho < 12 || tamanho > 700) {
      texto.setCustomValidity('Escreva entre 12 e 700 caracteres.');
      texto.reportValidity();
      return;
    }
    marcarOcupado(true);
    statusForm.textContent = 'Verificando o comentário…';
    try {
      const { resposta, resultado } = await api('comentarios', {
        dados: { categoria: categoria.value, texto: mensagem, exibirEmail: !opcaoEmail.hidden && exibirEmail.checked }
      });
      if (resposta.status === 401 || resultado.erro === 'sem_permissao') {
        exibirSessao(null, null);
        statusLogin.textContent = 'Seu acesso expirou. Entre com o Google para continuar.';
        entrar.focus();
        return;
      }
      if (!resposta.ok) {
        statusForm.textContent = erros.get(resultado.erro) || 'Não foi possível publicar. Tente novamente.';
        return;
      }
      form.reset();
      atualizarContagem();
      await selecionarFiltro('');
      statusForm.textContent = 'Comentário publicado.';
    } catch {
      statusForm.textContent = 'Não foi possível confirmar o envio. Confira o mural antes de reenviar.';
    } finally {
      marcarOcupado(false);
    }
  });

  sair.addEventListener('click', async () => {
    if (sair.disabled || !csrf) return;
    marcarOcupado(true);
    try {
      const { resposta } = await api('sair', { dados: {} });
      if (!resposta.ok && resposta.status !== 401) throw new Error('Sessão ainda ativa');
      exibirSessao(null, null);
      form.reset();
      atualizarContagem();
      statusForm.textContent = '';
      statusLogin.textContent = 'Você saiu da sua sessão no Radar Araras.';
      entrar.focus();
    } catch {
      statusForm.textContent = 'Não foi possível sair agora. Tente novamente.';
    } finally {
      marcarOcupado(false);
    }
  });

  excluir.addEventListener('click', async () => {
    if (excluir.disabled || !csrf) return;
    if (!window.confirm('Quer excluir seu perfil e seus comentários? A exclusão no Fala, Araras! é definitiva.')) return;
    marcarOcupado(true);
    statusForm.textContent = 'Excluindo seus dados…';
    try {
      const { resposta } = await api('excluir-meus-dados', { dados: {} });
      if (!resposta.ok) throw new Error('Exclusão sem confirmação');
      exibirSessao(null, null);
      form.reset();
      atualizarContagem();
      statusForm.textContent = '';
      statusLogin.textContent = 'Seus dados foram excluídos do Fala, Araras!';
      entrar.focus();
      await selecionarFiltro(filtro);
    } catch {
      statusForm.textContent = 'Não foi possível confirmar a exclusão. Tente novamente.';
    } finally {
      marcarOcupado(false);
    }
  });

  carregarSessao().then(() => carregarComentarios(true));
})();
