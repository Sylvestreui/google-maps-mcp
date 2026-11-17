const fs = require('fs');
const path = require('path');

const MEMORY_FILE = path.join(__dirname, '..', '.mcp-memory.json');

function defaultMemory() {
  return {
    version: 1,
    context: {
      project: 'google-maps-mcp',
      objective: '',
      notes: ''
    },
    preferences: {
      maxResults: 50,
      timeoutMs: 90000,
      enrichEmails: false,
      enrichPhones: true,
      emailMaxSites: 100,
      enableHeadfulFallback: false,
      headless: true,
      outputDir: ''
    },
    lastRun: null,
    history: []
  };
}

function ensureMemoryFile() {
  if (!fs.existsSync(MEMORY_FILE)) {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(defaultMemory(), null, 2), 'utf8');
  }
}

function readMemory() {
  ensureMemoryFile();
  try {
    const raw = fs.readFileSync(MEMORY_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...defaultMemory(),
      ...parsed,
      context: { ...defaultMemory().context, ...(parsed.context || {}) },
      preferences: { ...defaultMemory().preferences, ...(parsed.preferences || {}) },
      history: Array.isArray(parsed.history) ? parsed.history : []
    };
  } catch {
    return defaultMemory();
  }
}

function writeMemory(memory) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(memory, null, 2), 'utf8');
}

function updateMemory(mutator) {
  const mem = readMemory();
  mutator(mem);
  writeMemory(mem);
  return mem;
}

function setContext(patch) {
  return updateMemory((mem) => {
    mem.context = { ...mem.context, ...patch };
  });
}

function setPreferences(patch) {
  return updateMemory((mem) => {
    mem.preferences = { ...mem.preferences, ...patch };
  });
}

function clearMemory() {
  const mem = defaultMemory();
  writeMemory(mem);
  return mem;
}

function recordRun(entry) {
  return updateMemory((mem) => {
    mem.lastRun = entry;
    mem.history = [entry, ...(mem.history || [])].slice(0, 50);
  });
}

module.exports = {
  MEMORY_FILE,
  readMemory,
  writeMemory,
  setContext,
  setPreferences,
  clearMemory,
  recordRun
};
