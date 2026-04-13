const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const snapshotsDir = path.join(root, 'memory-snapshots');
const memoryFile = path.join(root, '.mcp-memory.json');
const projectMemoryFile = path.join(root, 'PROJECT_MEMORY.md');

function nowStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

function safeRead(filePath, fallback = '') {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return fallback;
  }
}

function main() {
  fs.mkdirSync(snapshotsDir, { recursive: true });

  const stamp = nowStamp();
  const outDir = path.join(snapshotsDir, stamp);
  fs.mkdirSync(outDir, { recursive: true });

  const memRaw = safeRead(memoryFile, '{}');
  const projectRaw = safeRead(projectMemoryFile, '# Project Memory\n\n(no file found)\n');

  fs.writeFileSync(path.join(outDir, '.mcp-memory.json'), memRaw, 'utf8');
  fs.writeFileSync(path.join(outDir, 'PROJECT_MEMORY.md'), projectRaw, 'utf8');

  let parsed = {};
  try {
    parsed = JSON.parse(memRaw);
  } catch {
    parsed = { parseError: true };
  }

  const summary = {
    createdAt: new Date().toISOString(),
    source: {
      memoryFile,
      projectMemoryFile
    },
    context: parsed.context || {},
    preferences: parsed.preferences || {},
    lastRun: parsed.lastRun || null,
    historyCount: Array.isArray(parsed.history) ? parsed.history.length : 0,
    snapshotDir: outDir
  };

  fs.writeFileSync(path.join(outDir, 'snapshot-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log(`snapshot created: ${outDir}`);
}

main();
