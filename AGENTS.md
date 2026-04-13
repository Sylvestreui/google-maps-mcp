# AGENTS.md

## Mission
Ce projet MCP sert a scraper Google Maps et exporter des leads (CSV/XLSX), avec enrichissement email.

## Lecture obligatoire au debut de chaque nouvelle session
1. `PROJECT_MEMORY.md`
2. `.mcp-memory.json`
3. `src/server.js`
4. `src/scrape.js`

## Regles de continuité
- Conserver l'ordre des colonnes exportees: `noms`, `categories`, `site web`, `adresses mails`, `numeros de telephone`, `maps links`.
- Ne pas supprimer les tools MCP existants sans migration.
- Mettre a jour `PROJECT_MEMORY.md` apres chaque changement important.
- Mettre a jour `README.md` si un tool ou parametre change.

## Objectif prioritaire
Ameliorer le taux de recuperation d'emails sans rendre le serveur instable (timeouts).

## Etat actuel attendu
- Memoire persistante active via `.mcp-memory.json`.
- Tools de memoire: `get_memory_context`, `set_memory_context`, `set_memory_preferences`, `clear_memory_context`.
- Outils principaux: `scrape_and_save_xlsx`, `scrape_and_save_csv`.
