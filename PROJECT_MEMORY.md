# Project Memory

## Project
- Name: `google-maps-mcp`
- Path: `C:\Users\Ecompresta\Documents\google-maps-mcp`
- Goal: scrape Google Maps leads and maximize email recovery with stable runs.

## Current Architecture
- `src/server.js`: MCP server + tools + memory/context integration.
- `src/scrape.js`: Playwright scraping + email enrichment logic.
- `src/memory.js`: persistent memory manager.
- `.mcp-memory.json`: persisted context/preferences/history.

## MCP Tools (current)
- `get_memory_context`
- `set_memory_context`
- `set_memory_preferences`
- `clear_memory_context`
- `scrape_google_maps`
- `save_leads_csv`
- `scrape_and_save_csv`
- `scrape_and_save_xlsx`

## Key Defaults
- `timeoutMs`: 90000
- `maxResults`: 50
- `emailMaxSites`: 15
- `enableHeadfulFallback`: false

## Output Columns
1. `noms`
2. `categories`
3. `site web`
4. `adresses mails`
5. `numeros de telephone`
6. `maps links`

## Stability Notes
- Timeouts usually happen during email enrichment, not map scraping itself.
- For stability, use lower `emailMaxSites` (e.g. 8-12) on large batches.
- Prefer batch strategy (e.g. 3 x 30) instead of one large query with enrichment.

## Known Limits
- Many businesses do not expose emails in plain text.
- Some websites block automated traffic.
- Email recovery quality depends on website structure.

## Recommended Run Pattern
1. Set defaults once with `set_memory_preferences`.
2. Launch `scrape_and_save_xlsx` with focused query.
3. Run multiple geo-segmented queries if needed.

## Last Intent from user
- Keep continuity across new chats/sessions.
- Keep MCP + project memory updated for future agents.
