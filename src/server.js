const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { scrapeGoogleMaps, toCsv } = require('./scrape');
const { MEMORY_FILE, readMemory, setContext, setPreferences, clearMemory, recordRun } = require('./memory');

const server = new Server(
  { name: 'google-maps-mcp', version: '0.2.0' },
  { capabilities: { tools: {} } }
);

function orderedColumns() {
  return [
    { header: 'noms', key: 'name' },
    { header: 'categories', key: 'category' },
    { header: 'site web', key: 'website' },
    { header: 'adresses mails', key: 'email' },
    { header: 'numeros de telephone', key: 'phone' },
    { header: 'maps links', key: 'maps_link' }
  ];
}

function hasArg(args, key) {
  return Object.prototype.hasOwnProperty.call(args || {}, key);
}

function slugify(input) {
  return String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'leads';
}

function timestampNow() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`;
}

function outputBaseDir(memory) {
  const prefDir = (memory.preferences && memory.preferences.outputDir) ? String(memory.preferences.outputDir).trim() : '';
  return prefDir || path.join(os.homedir(), 'Documents', 'leads');
}

function defaultOutputPath(query, ext, memory) {
  return path.join(outputBaseDir(memory), `${slugify(query)}_${timestampNow()}.${ext}`);
}

// Relative paths are resolved against the export folder, not the process cwd
// (Claude Desktop starts the server from its own install directory).
function resolveOutputPath(query, outputPath, ext, memory) {
  const provided = String(outputPath || '').trim();
  return provided ? path.resolve(outputBaseDir(memory), provided) : path.resolve(defaultOutputPath(query, ext, memory));
}

function toBool(value, fallback) {
  if (value === undefined || value === null) return !!fallback;
  return !!value;
}

function toNum(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : Number(fallback);
}

function resolveScrapeOptions(args, memory) {
  const pref = memory.preferences || {};
  return {
    maxResults: hasArg(args, 'maxResults') ? toNum(args.maxResults, 50) : toNum(pref.maxResults, 50),
    headless: hasArg(args, 'headless') ? toBool(args.headless, true) : toBool(pref.headless, true),
    enrichEmails: hasArg(args, 'enrichEmails') ? toBool(args.enrichEmails, false) : toBool(pref.enrichEmails, false),
    enrichPhones: hasArg(args, 'enrichPhones') ? toBool(args.enrichPhones, true) : toBool(pref.enrichPhones, true),
    timeoutMs: hasArg(args, 'timeoutMs') ? toNum(args.timeoutMs, 90000) : toNum(pref.timeoutMs, 90000),
    emailMaxSites: hasArg(args, 'emailMaxSites') ? toNum(args.emailMaxSites, 100) : toNum(pref.emailMaxSites, 100),
    enableHeadfulFallback: hasArg(args, 'enableHeadfulFallback')
      ? toBool(args.enableHeadfulFallback, false)
      : toBool(pref.enableHeadfulFallback, false)
  };
}

function saveCsvFile(rows, outputPath) {
  const csv = toCsv(rows);
  const csvWithBom = '\uFEFF' + csv;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, csvWithBom, 'utf8');
  return outputPath;
}

async function saveXlsxFile(rows, outputPath) {
  const cols = orderedColumns();
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Leads');

  sheet.addRow(cols.map((c) => c.header));
  rows.forEach((row) => {
    sheet.addRow(cols.map((c) => String(row[c.key] == null ? '' : row[c.key])));
  });

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  await workbook.xlsx.writeFile(outputPath);
  return outputPath;
}

function runEntry(tool, query, options, count, outputPath) {
  return {
    at: new Date().toISOString(),
    tool,
    query,
    options,
    count,
    outputPath: outputPath || ''
  };
}

function parseCsvLine(line, separator) {
  const out = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === separator) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

function parseCsvRows(raw) {
  const text = String(raw || '').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (!lines.length) return [];
  const separator = lines[0].includes(';') ? ';' : ',';
  return lines.map((line) => parseCsvLine(line, separator));
}

function normalizeHeader(h) {
  return String(h || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePhoneForAudit(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const startsWithPlus = s.startsWith('+');
  const startsWith00 = s.startsWith('00');
  const digits = s.replace(/\D/g, '');
  if (!digits) return '';
  if (startsWith00 && digits.length > 2) return `+${digits.slice(2)}`;
  if (startsWithPlus) return `+${digits}`;
  return digits;
}

function classifyPhone(raw) {
  const normalized = normalizePhoneForAudit(raw);
  if (!normalized) return { kind: 'empty', normalized };
  const digits = normalized.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return { kind: 'invalid', normalized };
  if (/^\+\d{8,15}$/.test(normalized) || /^\d{8,15}$/.test(normalized)) return { kind: 'ok', normalized };
  return { kind: 'suspect-format', normalized };
}

async function readRowsForPhoneAudit(filePath) {
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.xlsx') {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(filePath);
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const rows = [];
    ws.eachRow((row) => {
      rows.push((row.values || []).slice(1).map((v) => String(v == null ? '' : v)));
    });
    return rows;
  }

  if (ext === '.csv') {
    const raw = fs.readFileSync(filePath, 'utf8');
    return parseCsvRows(raw);
  }

  throw new Error('Unsupported file extension. Use .xlsx or .csv');
}

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'get_memory_context',
      description: 'Return persistent memory: context, preferences, last run and recent history.',
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: 'set_memory_context',
      description: 'Set project context fields persisted on disk.',
      inputSchema: {
        type: 'object',
        properties: {
          project: { type: 'string' },
          objective: { type: 'string' },
          notes: { type: 'string' }
        }
      }
    },
    {
      name: 'set_memory_preferences',
      description: 'Set default scraping preferences persisted on disk.',
      inputSchema: {
        type: 'object',
        properties: {
          maxResults: { type: 'number' },
          timeoutMs: { type: 'number' },
          enrichEmails: { type: 'boolean' },
          enrichPhones: { type: 'boolean' },
          emailMaxSites: { type: 'number' },
          enableHeadfulFallback: { type: 'boolean' },
          headless: { type: 'boolean' },
          outputDir: { type: 'string' }
        }
      }
    },
    {
      name: 'clear_memory_context',
      description: 'Reset memory file to defaults.',
      inputSchema: { type: 'object', properties: {} }
    },
    {
      name: 'audit_phone_quality',
      description: 'Analyze phone-number quality in an exported leads file (.xlsx or .csv).',
      inputSchema: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Path to .xlsx or .csv leads file.' }
        },
        required: ['filePath']
      }
    },
    {
      name: 'scrape_google_maps',
      description: 'Scrape Google Maps business results by query and return structured leads.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Example: plombier paris' },
          maxResults: { type: 'number', default: 50 },
          headless: { type: 'boolean', default: true },
          enrichEmails: { type: 'boolean', default: false },
          enrichPhones: {
            type: 'boolean',
            default: true,
            description: 'Open the place page of results without a phone in the list to read their phone (and website if missing). Slower.'
          },
          timeoutMs: { type: 'number', default: 90000 },
          emailMaxSites: { type: 'number', default: 100 },
          enableHeadfulFallback: { type: 'boolean', default: false }
        },
        required: ['query']
      }
    },
    {
      name: 'save_leads_csv',
      description: 'Save lead rows to a CSV file on local disk.',
      inputSchema: {
        type: 'object',
        properties: {
          rows: { type: 'array', items: { type: 'object' } },
          outputPath: { type: 'string', description: 'Absolute or relative file path for CSV output.' }
        },
        required: ['rows', 'outputPath']
      }
    },
    {
      name: 'scrape_and_save_csv',
      description: 'Scrape Google Maps and save directly to a CSV in one call. If outputPath is omitted, a dated filename is generated automatically.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Example: plombier paris' },
          outputPath: { type: 'string', description: 'Optional absolute or relative CSV path.' },
          maxResults: { type: 'number', default: 50 },
          headless: { type: 'boolean', default: true },
          enrichEmails: { type: 'boolean', default: false },
          enrichPhones: {
            type: 'boolean',
            default: true,
            description: 'Open the place page of results without a phone in the list to read their phone (and website if missing). Slower.'
          },
          timeoutMs: { type: 'number', default: 90000 },
          emailMaxSites: { type: 'number', default: 100 },
          enableHeadfulFallback: { type: 'boolean', default: false }
        },
        required: ['query']
      }
    },
    {
      name: 'scrape_and_save_xlsx',
      description: 'Scrape Google Maps and save directly to an XLSX file in one call. If called without arguments, ask the user for metier, ville, maxResults and enrichEmails, then call again with those values.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Example: plombier paris' },
          outputPath: { type: 'string', description: 'Optional absolute or relative XLSX path.' },
          maxResults: { type: 'number', default: 50 },
          headless: { type: 'boolean', default: true },
          enrichEmails: { type: 'boolean', default: false },
          enrichPhones: {
            type: 'boolean',
            default: true,
            description: 'Open the place page of results without a phone in the list to read their phone (and website if missing). Slower.'
          },
          timeoutMs: { type: 'number', default: 90000 },
          emailMaxSites: { type: 'number', default: 100 },
          enableHeadfulFallback: { type: 'boolean', default: false }
        }
      }
    }
  ]
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  const args = request.params.arguments || {};

  try {
    if (name === 'get_memory_context') {
      const mem = readMemory();
      return {
        content: [{ type: 'text', text: JSON.stringify({ memoryFile: MEMORY_FILE, ...mem, history: (mem.history || []).slice(0, 10) }, null, 2) }]
      };
    }

    if (name === 'set_memory_context') {
      const patch = {};
      if (hasArg(args, 'project')) patch.project = String(args.project || '');
      if (hasArg(args, 'objective')) patch.objective = String(args.objective || '');
      if (hasArg(args, 'notes')) patch.notes = String(args.notes || '');
      const mem = setContext(patch);
      return { content: [{ type: 'text', text: JSON.stringify({ updated: true, context: mem.context }, null, 2) }] };
    }

    if (name === 'set_memory_preferences') {
      const patch = {};
      if (hasArg(args, 'maxResults')) patch.maxResults = toNum(args.maxResults, 50);
      if (hasArg(args, 'timeoutMs')) patch.timeoutMs = toNum(args.timeoutMs, 90000);
      if (hasArg(args, 'enrichEmails')) patch.enrichEmails = toBool(args.enrichEmails, false);
      if (hasArg(args, 'enrichPhones')) patch.enrichPhones = toBool(args.enrichPhones, true);
      if (hasArg(args, 'emailMaxSites')) patch.emailMaxSites = toNum(args.emailMaxSites, 100);
      if (hasArg(args, 'enableHeadfulFallback')) patch.enableHeadfulFallback = toBool(args.enableHeadfulFallback, false);
      if (hasArg(args, 'headless')) patch.headless = toBool(args.headless, true);
      if (hasArg(args, 'outputDir')) patch.outputDir = String(args.outputDir || '');
      const mem = setPreferences(patch);
      return { content: [{ type: 'text', text: JSON.stringify({ updated: true, preferences: mem.preferences }, null, 2) }] };
    }

    if (name === 'clear_memory_context') {
      const mem = clearMemory();
      return { content: [{ type: 'text', text: JSON.stringify({ cleared: true, memory: mem }, null, 2) }] };
    }

    if (name === 'audit_phone_quality') {
      const filePath = path.resolve(String(args.filePath || '').trim());
      if (!filePath) throw new Error('filePath is required');
      if (!fs.existsSync(filePath)) throw new Error(`File not found: ${filePath}`);

      const rows = await readRowsForPhoneAudit(filePath);
      if (!rows.length) throw new Error('No rows found in file');

      const header = rows[0].map(normalizeHeader);
      const phoneIdx = header.findIndex((h) =>
        h === 'numeros de telephone' || h === 'numero de telephone' || h === 'telephone' || h === 'phone'
      );
      if (phoneIdx < 0) throw new Error('Phone column not found');

      let total = 0;
      let empty = 0;
      let ok = 0;
      let suspect = 0;
      let invalid = 0;
      const samples = [];

      for (let i = 1; i < rows.length; i += 1) {
        const row = rows[i] || [];
        const hasContent = row.some((v) => String(v || '').trim() !== '');
        if (!hasContent) continue;
        total += 1;

        const rawPhone = String(row[phoneIdx] || '').trim();
        const result = classifyPhone(rawPhone);
        if (result.kind === 'empty') empty += 1;
        else if (result.kind === 'ok') ok += 1;
        else if (result.kind === 'suspect-format') {
          suspect += 1;
          if (samples.length < 12) samples.push(rawPhone);
        } else {
          invalid += 1;
          if (samples.length < 12) samples.push(rawPhone);
        }
      }

      const qualityScore = total > 0 ? Math.round((ok / total) * 100) : 0;
      const report = {
        filePath,
        totalRows: total,
        ok,
        empty,
        suspect,
        invalid,
        qualityScorePct: qualityScore,
        suspectOrInvalidSamples: samples
      };

      recordRun(runEntry(name, '', {}, total, filePath));
      return { content: [{ type: 'text', text: JSON.stringify(report, null, 2) }] };
    }

    if (name === 'scrape_google_maps') {
      const query = String(args.query || '').trim();
      if (!query) throw new Error('query is required');
      const mem = readMemory();
      const options = resolveScrapeOptions(args, mem);
      const rows = await scrapeGoogleMaps({ query, ...options });
      recordRun(runEntry(name, query, options, rows.length, ''));
      return { content: [{ type: 'text', text: JSON.stringify({ count: rows.length, rows }, null, 2) }] };
    }

    if (name === 'save_leads_csv') {
      const rows = Array.isArray(args.rows) ? args.rows : [];
      const outputPath = String(args.outputPath || '').trim();

      if (!outputPath) throw new Error('outputPath is required');
      if (!rows.length) throw new Error('rows is empty. Run scrape_google_maps first, or use scrape_and_save_csv.');

      const resolved = saveCsvFile(rows, resolveOutputPath('', outputPath, 'csv', readMemory()));
      recordRun(runEntry(name, '', {}, rows.length, resolved));
      return { content: [{ type: 'text', text: `CSV saved: ${resolved} (${rows.length} rows)` }] };
    }

    if (name === 'scrape_and_save_csv') {
      const query = String(args.query || '').trim();
      if (!query) throw new Error('query is required');
      const mem = readMemory();
      const options = resolveScrapeOptions(args, mem);

      const rows = await scrapeGoogleMaps({ query, ...options });
      const resolved = saveCsvFile(rows, resolveOutputPath(query, args.outputPath, 'csv', mem));
      recordRun(runEntry(name, query, options, rows.length, resolved));
      return {
        content: [{ type: 'text', text: JSON.stringify({ saved: true, format: 'csv', outputPath: resolved, count: rows.length }, null, 2) }]
      };
    }

    if (name === 'scrape_and_save_xlsx') {
      const query = String(args.query || '').trim();
      if (!query) {
        const mem = readMemory();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  status: 'needs_input',
                  message: 'Merci de fournir les informations suivantes pour lancer le scraping XLSX.',
                  questions: [
                    { id: 'metier', question: 'Quel metier veux-tu scraper ? (ex: plombier)' },
                    { id: 'ville', question: 'Quelle ville ? (ex: paris)' },
                    { id: 'maxResults', question: 'Combien de resultats max ? (ex: 30)' },
                    { id: 'enrichEmails', question: 'Enrichir les emails depuis les sites ? (true/false)' }
                  ],
                  defaultsFromMemory: mem.preferences,
                  context: mem.context,
                  exampleCall: {
                    query: 'plombier paris',
                    maxResults: mem.preferences.maxResults || 30,
                    enrichEmails: mem.preferences.enrichEmails || false
                  }
                },
                null,
                2
              )
            }
          ]
        };
      }

      const mem = readMemory();
      const options = resolveScrapeOptions(args, mem);
      const rows = await scrapeGoogleMaps({ query, ...options });
      const resolved = await saveXlsxFile(rows, resolveOutputPath(query, args.outputPath, 'xlsx', mem));
      recordRun(runEntry(name, query, options, rows.length, resolved));
      return {
        content: [{ type: 'text', text: JSON.stringify({ saved: true, format: 'xlsx', outputPath: resolved, count: rows.length }, null, 2) }]
      };
    }

    return { isError: true, content: [{ type: 'text', text: `Unknown tool: ${name}` }] };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: `Tool error (${name}): ${error.message}` }] };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error('Fatal MCP server error:', error);
  process.exit(1);
});
