/** Prévia privada dos arquivos públicos, no próprio computador. */
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';

const pasta = fileURLToPath(new URL('../dist/', import.meta.url));
const porta = Number(process.argv[2] ?? 53135);
const tipos = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2'
};
http.createServer(async (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let arquivo;
  let codigo = 200;
  try {
    const rota = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    arquivo = path.resolve(pasta, '.' + rota, rota.endsWith('/') ? 'index.html' : '');
    const local = path.relative(pasta, arquivo);
    if (local.split(path.sep).some(p => p.startsWith('.') || p === 'server') ||
        path.isAbsolute(local) || !tipos[path.extname(arquivo)] || !(await stat(arquivo)).isFile()) throw Error();
  } catch {
    codigo = 404;
    arquivo = path.join(pasta, '404.html');
  }
  const tipo = tipos[path.extname(arquivo)];
  const compactar = /^(text\/|application\/(json|xml)|image\/svg)/.test(tipo)
    && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
  res.setHeader('Vary', 'Accept-Encoding');
  if (compactar) res.setHeader('Content-Encoding', 'gzip');
  res.writeHead(codigo, { 'Content-Type': tipo });
  if (req.method === 'HEAD') res.end();
  else {
    const leitura = createReadStream(arquivo).on('error', () => res.destroy());
    if (compactar) leitura.pipe(createGzip()).on('error', () => res.destroy()).pipe(res);
    else leitura.pipe(res);
  }
}).listen(porta, '127.0.0.1', () => console.log(`Prévia interna em http://127.0.0.1:${porta}/`));
