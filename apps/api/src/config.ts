import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

function expandHome(p: string): string {
  if (p.startsWith('~/')) {
    return path.join(os.homedir(), p.slice(2));
  }
  return p;
}

// Lightweight .env loader (no external dependency required)
function loadEnvFile() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile();

const defaultRuntimeRoot = path.join(os.homedir(), '.bangon-postprod-runtime');

export const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '127.0.0.1',
  databaseEngine: (process.env.DATABASE_ENGINE || 'sqlite') as 'sqlite' | 'postgres',
  sqlitePath: expandHome(process.env.SQLITE_PATH || path.join(defaultRuntimeRoot, 'bangon.db')),
  databaseUrl: process.env.DATABASE_URL || '',
  sessionSecret: process.env.SESSION_SECRET || 'bangon-dev-session-secret-change-in-prod',
  workerToken: process.env.WORKER_TOKEN || 'bangon-local-worker-token-change-in-prod',
  nasRootPath: expandHome(process.env.NAS_ROOT_PATH || path.join(defaultRuntimeRoot, 'nas-root')),
  proxyCacheDir: expandHome(process.env.PROXY_CACHE_DIR || path.join(defaultRuntimeRoot, 'proxies')),
  renderOutputDir: expandHome(process.env.RENDER_OUTPUT_DIR || path.join(defaultRuntimeRoot, 'renders')),
  aiProvider: process.env.AI_PROVIDER || 'offline_heuristic',
  aiModel: process.env.AI_MODEL || '',
  aiApiKey: process.env.AI_API_KEY || '',
  llamaServerUrl: process.env.LLAMA_SERVER_URL || 'http://127.0.0.1:8080',
  whisperEngine: process.env.WHISPER_ENGINE || 'auto',
  whisperModelPath: process.env.WHISPER_MODEL_PATH || '',
  whisperLanguage: process.env.WHISPER_LANGUAGE || 'en',
  repoRoot: process.cwd(),
};

export function ensureRuntimeDirs() {
  for (const dir of [
    path.dirname(config.sqlitePath),
    config.nasRootPath,
    config.proxyCacheDir,
    config.renderOutputDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
