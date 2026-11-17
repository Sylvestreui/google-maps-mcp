# Google Maps MCP

[![CI](https://github.com/Sylvestreui/google-maps-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Sylvestreui/google-maps-mcp/actions/workflows/ci.yml)

Serveur MCP local pour extraire des leads Google Maps, enrichir les emails, et exporter en CSV/XLSX.

## Stack
- Node.js 20+
- Playwright
- MCP SDK
- ExcelJS

## Installation
```bash
cd "<CHEMIN_DOSSIER_MCP>"
npm install
npx playwright install chromium
```

## Run
```bash
npm run start
```

## Outils MCP
- `get_memory_context`
- `set_memory_context`
- `set_memory_preferences`
- `clear_memory_context`
- `audit_phone_quality`
- `scrape_google_maps`
- `save_leads_csv`
- `scrape_and_save_csv`
- `scrape_and_save_xlsx`

## Telephones depuis la fiche detaillee
Pour beaucoup de commerces (boulangeries, restaurants...), Google Maps n'affiche pas le telephone dans la liste de resultats.
Avec `enrichPhones` (active par defaut), chaque resultat sans telephone est ouvert sur sa fiche Google Maps pour y lire le telephone,
ainsi que le site web s'il manquait. Compter environ 1 seconde de plus par fiche ouverte (3 fiches en parallele).
Desactiver avec `enrichPhones false` pour un scraping plus rapide.

## Exemples rapides
- Scrape + export XLSX:
  - `Utilise l'outil scrape_and_save_xlsx avec query "plombier paris", maxResults 30, enrichEmails true`
- Audit des telephones d'un export:
  - `Utilise l'outil audit_phone_quality avec filePath "<CHEMIN_FICHIER_EXPORT>"` 

## Memoire projet
Le contexte et les preferences persistantes sont stockes dans:
- `.mcp-memory.json`

Tools associes:
- `get_memory_context`
- `set_memory_context`
- `set_memory_preferences`
- `clear_memory_context`

Snapshot manuel:
```bash
npm run snapshot-memory
```

## Configuration Claude Desktop (Windows)
```json
{
  "mcpServers": {
    "google-maps": {
      "command": "node",
      "args": ["<CHEMIN_DOSSIER_MCP>\\src\\server.js"]
    }
  }
}
```

Remplace:
- `<CHEMIN_DOSSIER_MCP>` par le chemin local vers ton dossier `google-maps-mcp`
- `<CHEMIN_FICHIER_EXPORT>` par le chemin complet de ton fichier `.xlsx` ou `.csv`

## Scripts npm
- `npm run start`
- `npm run dev`
- `npm run check`
- `npm run snapshot-memory`

## Notes
- Le HTML Google Maps change regulierement.
- L'enrichissement email depend des sites (beaucoup n'exposent pas d'email en clair).
- Respecte les CGU et la legislation applicable (RGPD, usage des donnees).
