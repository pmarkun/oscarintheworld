# Oscar no Mundo

Oscar no Mundo e uma galeria estatica para explorar as submissões nacionais ao Oscar de melhor filme internacional entre `2010` e `2026`.

O site organiza os filmes em um mosaico geografico compacto, com posters, titulos originais, titulos em ingles, generos, links para IMDb, Trailer e Stremio.

Publicacao esperada no GitHub Pages:

`https://pmarkun.github.io/oscarintheworld/`

## Estrutura

- `scripts/build_dataset.py`: coleta a base anual via Wikipedia e Wikidata.
- `scripts/build_gallery_data.py`: enriquece o dataset com poster, sinopse, trailer, genero e metadata visual via TMDb.
- `data/`: datasets JSON gerados pelo pipeline.
- `site/`: site estatico publicado no GitHub Pages.
- `.github/workflows/deploy-gh-pages.yml`: publica `site/` no branch `gh-pages`.

## Requisitos

- `python3`
- `TMDB_API_KEY` no ambiente ou em `.env`

Exemplo:

```bash
export TMDB_API_KEY="sua_chave"
```

## Geracao de dados

```bash
python3 scripts/build_dataset.py
python3 scripts/build_gallery_data.py
```

Arquivos gerados:

- `data/oscars_international_submissions_raw.json`
- `data/oscars_international_submissions_enriched.json`
- `data/oscars_international_submissions_gallery.json`
- `site/data.js`

## Desenvolvimento local

```bash
python3 -m http.server
```

Depois acesse `http://127.0.0.1:8000/site/`.

## Deploy

Ao fazer push para `main`, o workflow `Deploy gh-pages` publica automaticamente o conteudo de `site/` no branch `gh-pages`.

## Fontes de dados

- Wikipedia
- Wikidata
- TMDb
- IMDb

## Licenca

O codigo deste repositorio esta sob a licenca MIT.

Observacao: os datasets gerados incorporam metadata de terceiros. Uso, redistribuicao e licenciamento desses dados continuam sujeitos aos termos das fontes originais.
