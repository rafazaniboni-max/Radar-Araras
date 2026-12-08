'use strict';

(() => {
  const rotas = globalThis.ARARAS_ROTAS || {};
  const raiz = document.documentElement;
  function destino(fragmento) {
    const chave = fragmento.replace(/^#/, '');
    if (rotas[chave]) return rotas[chave];
    if (chave.startsWith('bairros/')) {
      try { return `/bairros-e-ruas/?busca=${encodeURIComponent(decodeURIComponent(chave.slice(8)))}`; } catch { return '/bairros-e-ruas/'; }
    }
    return null;
  }
  function converterLinks() {
    document.querySelectorAll('a[href^="#"]').forEach(a => {
      const url = destino(a.getAttribute('href'));
      if (url) a.setAttribute('href', url);
    });
  }
  function antiga() {
    const url = destino(location.hash);
    if (url && (location.pathname + location.search !== url || location.hash)) {
      location.replace(url);
      return true;
    }
    return false;
  }
  globalThis.ARARAS_NAVEGACAO = { converterLinks, destino };
  if (antiga()) return;
  window.addEventListener('hashchange', antiga);
  converterLinks();
  const observadas = new WeakSet();
  const fotos = new IntersectionObserver(entradas => {
    for (const entrada of entradas) if (entrada.isIntersecting) {
      const foto = entrada.target;
      foto.addEventListener('error',()=>{foto.hidden=true;},{once:true});
      foto.src = foto.dataset.src;
      delete foto.dataset.src;
      fotos.unobserve(foto);
    }
  }, { rootMargin: '160px' });
  function observarFotos() {
    document.querySelectorAll('.avatar img[data-src]').forEach(foto => {
      if (observadas.has(foto)) return;
      observadas.add(foto);
      fotos.observe(foto);
    });
  }
  observarFotos();
  // O relógio atualiza apenas texto. Procure links e fotos quando entrarem elementos novos.
  new MutationObserver(mudancas => {
    if (mudancas.some(mudanca => Array.from(mudanca.addedNodes).some(no => no.nodeType === 1))) {
      converterLinks();
      observarFotos();
    }
  }).observe(document.querySelector('#painel'), { childList: true, subtree: true });
  if (raiz.dataset.interativo !== '1') {
    document.querySelector('#painel')?.addEventListener('click', event => {
      const button = event.target.closest('[data-more]');
      if (!button) return;
      const linhas = [...button.previousElementSibling.querySelectorAll('li[hidden]')];
      linhas.slice(0, 15).forEach(li => { li.hidden = false; });
      if (linhas.length <= 15) button.remove();
    });
    document.querySelector('#mes')?.addEventListener('change', event => {
      const url = destino(`contas/despesas/${event.target.value}`);
      if (url) location.assign(url);
    });
    document.querySelector('#ano-contratos')?.addEventListener('change', event => {
      const ano = event.target.value;
      location.assign(destino(`contas/contratos${ano ? `/${ano}` : ''}`) || '/contas-da-camara/contratos/');
    });
    const cabecalho = document.querySelector('.site-header');
    if (cabecalho) new ResizeObserver(() => raiz.style.setProperty('--cabecalho-altura', `${cabecalho.getBoundingClientRect().height}px`)).observe(cabecalho);
  }
  const campoLocal = document.querySelector('#busca-diretorio');
  if (campoLocal) {
    const tipos = document.querySelector('[data-tipos-local]');
    const resultado = document.querySelector('[data-resultado-diretorio]');
    const normalizar = valor => valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
    const locais = Array.from(document.querySelectorAll('#lista-locais li'), linha => ({
      linha, tipo: linha.dataset.tipo, nome: normalizar(linha.querySelector('a').textContent)
    }));
    function filtrarLocais() {
      const termos = normalizar(campoLocal.value).trim().split(/\s+/);
      const tipo = tipos.querySelector(':checked').value;
      let total = 0;
      for (const local of locais) {
        const exibir = (tipo === 'todos' || local.tipo === tipo) && termos.every(t => local.nome.includes(t));
        local.linha.hidden = !exibir;
        if (exibir) total++;
      }
      resultado.textContent = total === 0 ? 'Nenhum local nesta lista. Use “Buscar nas propostas” para consultar os textos da Câmara.'
        : total === 1 ? '1 local na lista.' : `${total} locais na lista.`;
    }
    tipos.hidden = false;
    resultado.hidden = false;
    filtrarLocais();
    campoLocal.addEventListener('input', filtrarLocais);
    tipos.addEventListener('change', filtrarLocais);
    window.addEventListener('pageshow', filtrarLocais);
  }
})();
