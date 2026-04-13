# Google Maps MCP (Playwright)

Serveur MCP local pour scraper Google Maps depuis Claude ou un autre agent IA compatible MCP.

## Prerequis

- Node.js 20+
- npm

## Installation

```bash
cd "C:\Users\Ecompresta\Documents\google-maps-mcp"
npm install
npx playwright install chromium
```

## Lancer en local

```bash
npm run start
```

## Outils MCP exposes

0. `get_memory_context`
- Retourne le contexte, les preferences par defaut, le dernier run, l'historique recent.

0b. `set_memory_context`
- Met a jour le contexte persistant:
  - `project`, `objective`, `notes`

0c. `set_memory_preferences`
- Met a jour les preferences par defaut persistantes:
  - `maxResults`, `timeoutMs`, `enrichEmails`, `emailMaxSites`, `enableHeadfulFallback`, `headless`, `outputDir`

0d. `clear_memory_context`
- Reset complet de la memoire persistante.

0e. `audit_phone_quality`
- Analyse la qualite de la colonne telephone dans un export `.xlsx` ou `.csv`.
- Parametre:
  - `filePath` (string, requis)

1. `scrape_google_maps`
- `query` (string, requis)
- `maxResults` (number, defaut 50)
- `headless` (boolean, defaut true)
- `enrichEmails` (boolean, defaut false)
- `timeoutMs` (number, defaut 90000)
- `emailMaxSites` (number, defaut 15, limite le nombre de sites enrichis pour eviter les timeouts)
- `enableHeadfulFallback` (boolean, defaut false, active une tentative visible plus lente)

2. `save_leads_csv`
- `rows` (array, requis)
- `outputPath` (string, requis)

3. `scrape_and_save_csv`
- `query` (string, requis)
- `outputPath` (string, optionnel)
- `maxResults` (number, defaut 50)
- `headless` (boolean, defaut true)
- `enrichEmails` (boolean, defaut false)
- `timeoutMs` (number, defaut 90000)
- `emailMaxSites` (number, defaut 15)
- `enableHeadfulFallback` (boolean, defaut false)

4. `scrape_and_save_xlsx`
- `query` (string, requis)
- `outputPath` (string, optionnel, ex: `C:\\Users\\Ecompresta\\Documents\\leads\\plombiers_paris.xlsx`)
- `maxResults` (number, defaut 50)
- `headless` (boolean, defaut true)
- `enrichEmails` (boolean, defaut false)
- `timeoutMs` (number, defaut 90000)
- `emailMaxSites` (number, defaut 15)
- `enableHeadfulFallback` (boolean, defaut false)

Si `outputPath` est omis, le serveur genere automatiquement un chemin:
`C:\\Users\\<user>\\Documents\\leads\\<query_slug>_YYYY-MM-DD_HH-mm.(csv|xlsx)`

Astuce: si tu appelles `scrape_and_save_xlsx` sans arguments, le tool renvoie une structure `needs_input` avec les questions a poser (metier, ville, maxResults, enrichEmails).

## Fichier memoire

Le MCP persiste son contexte et son historique dans:
`google-maps-mcp/.mcp-memory.json`

Exemples:
- definir l'objectif du projet avec `set_memory_context`
- fixer des defaults stables (`timeoutMs`, `emailMaxSites`) avec `set_memory_preferences`
- lire l'etat courant avec `get_memory_context`
- auditer un export: `audit_phone_quality` avec `filePath`

## Exemple claude_desktop_config.json (Windows)

```json
{
  "mcpServers": {
    "google-maps": {
      "command": "node",
      "args": ["C:\\Users\\Ecompresta\\Documents\\google-maps-mcp\\src\\server.js"]
    }
  }
}
```

## Notes

- Le scraping Google Maps peut casser si Google modifie le HTML.
- Respecte les CGU et la legislation locale (RGPD, usage des donnees).
