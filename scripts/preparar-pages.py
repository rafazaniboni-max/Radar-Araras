"""Copia a versão estática para o GitHub Pages. As rotas PHP são da Hostinger."""

from pathlib import Path
from shutil import copytree, ignore_patterns
from sys import argv


if __name__ == '__main__':
    origem = Path(argv[1])
    destino = Path('.build/pages')
    copytree(origem, destino, ignore=ignore_patterns('*.php'))
