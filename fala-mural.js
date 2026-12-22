'use strict';

(async () => {
  const lista = document.querySelector('[data-mural-comentarios]');
  const estado = document.querySelector('[data-mural-estado]');
  if (!lista || !estado) return;

  const dataLocal = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeZone: 'America/Sao_Paulo' });
  const categorias = new Map([['sugestao', 'Sugestão'], ['pedido', 'Pedido de melhoria'], ['critica', 'Crítica']]);
  const controle = new AbortController();
  const limiteTempo = setTimeout(() => controle.abort(), 10000);
  estado.textContent = 'Carregando os comentários…';

  try {
    const resposta = await fetch('/fala-api.php?rota=comentarios&limite=5', {
      cache: 'no-store', credentials: 'omit', signal: controle.signal
    });
    if (!resposta.ok) throw new Error('Mural indisponível.');
    const { comentarios } = await resposta.json();
    if (!Array.isArray(comentarios)) throw new Error('Resposta inválida do mural.');

    const lote = document.createDocumentFragment();
    for (const comentario of comentarios.slice(0, 5)) {
      const { autor, texto, categoria, data } = comentario || {};
      const rotulo = categorias.get(categoria);
      const instante = typeof data === 'string' ? Date.parse(data) : NaN;
      if (typeof autor?.nome !== 'string' || !autor.nome.trim() || typeof texto !== 'string' || !texto.trim() || !rotulo || !Number.isFinite(instante)) continue;

      const item = document.createElement('li');
      const meta = document.createElement('div');
      const autoria = document.createElement('div');
      const nome = document.createElement('strong');
      const assunto = document.createElement('span');
      const dia = document.createElement('time');
      const mensagem = document.createElement('p');
      meta.className = 'radar-mural-meta';
      autoria.className = 'radar-mural-autor';
      nome.textContent = autor.nome;
      autoria.append(nome);
      if (typeof autor.email === 'string' && autor.email.trim()) {
        const email = document.createElement('small');
        email.textContent = autor.email;
        autoria.append(email);
      }
      assunto.textContent = rotulo;
      dia.dateTime = data;
      dia.textContent = dataLocal.format(instante);
      mensagem.textContent = texto;
      meta.append(autoria, assunto, dia);
      item.append(meta, mensagem);
      lote.append(item);
    }

    const quantidade = lote.childElementCount;
    if (!quantidade && comentarios.length) throw new Error('Comentários inválidos.');
    lista.replaceChildren(lote);
    lista.hidden = quantidade === 0;
    estado.textContent = quantidade ? '' : 'Ainda não há comentários. Seja a primeira pessoa a participar.';
  } catch {
    estado.textContent = 'Os comentários estão temporariamente indisponíveis.';
  } finally {
    clearTimeout(limiteTempo);
  }
})();
