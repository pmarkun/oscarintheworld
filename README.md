# Oscar no Mundo

Dataset e visualizacao em HTML das submissões ao Oscar de melhor filme internacional.

## Estrutura

- `scripts/build_dataset.py`: coleta dados da Wikipedia e do Wikidata, com fallback opcional via TMDb.
- `scripts/build_gallery_data.py`: enriquece o dataset com poster, sinopse e links de trailer usando TMDb.
- `data/`: JSON bruto e enriquecido gerados pelo script.
- `site/`: visualizacao estatica em HTML, CSS e JavaScript.

## Uso

Execute:

```bash
python3 scripts/build_dataset.py
python3 scripts/build_gallery_data.py
```

`build_gallery_data.py` le `TMDB_API_KEY` do ambiente ou de `.env` na raiz do projeto.

Para abrir a visualizacao localmente:

```bash
python3 -m http.server
```

Depois acesse `http://127.0.0.1:8000/site/`.

O script gera:

- `data/oscars_international_submissions_raw.json`
- `data/oscars_international_submissions_enriched.json`
- `data/oscars_international_submissions_gallery.json`
- `site/data.js`
