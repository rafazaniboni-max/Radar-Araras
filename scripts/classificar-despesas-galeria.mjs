import { readFileSync } from 'node:fs';
import { categoriaPagamento } from './pagamentos.mjs';

function classificarMes(lancamentos) {
  const resumo = { vereadores: 0, demais: 0, viagens: 0, registros: 0, ultimoPagamento: '' };
  for (const [dia, valor, rubrica, historicoEmpenho] of lancamentos) {
    const elemento = /^(\d{8})\s*-\s*(.+)$/u.exec(rubrica?.trim());
    if (!elemento || !historicoEmpenho?.trim() || !Number.isSafeInteger(valor)) return null;

    const [, codigo, descricaoElemento] = elemento;
    // A rubrica anterior de remuneração dos agentes políticos equivale à de subsídios.
    const mascaraElemento = (codigo === '31901160' ? '31901175' : codigo).padEnd(14, '0');
    const grupoElemento = codigo.startsWith('31') ? 'Pessoal E Encargos Sociais' : '';
    const categoria = categoriaPagamento({ mascaraElemento, grupoElemento, historicoEmpenho, descricaoElemento });
    const grupo = categoria === 'vereadores' || categoria === 'viagens' ? categoria : 'demais';
    resumo[grupo] += valor;
    if (!Number.isSafeInteger(resumo[grupo])) return null;
    resumo.registros++;
    if (dia > resumo.ultimoPagamento) resumo.ultimoPagamento = dia;
  }
  return resumo.registros ? resumo : null;
}

const lancamentos = JSON.parse(readFileSync(0, 'utf8'));
const categorias = Object.fromEntries(Object.entries(lancamentos)
  .map(([mes, pagamentos]) => [mes, classificarMes(pagamentos)])
  .filter(([, resumo]) => resumo));
process.stdout.write(JSON.stringify(categorias));
