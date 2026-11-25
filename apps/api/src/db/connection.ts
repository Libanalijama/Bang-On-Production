import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { config, ensureRuntimeDirs } from '../config.js';

let _db: DatabaseSync | null = null;
let _currentPath: string | null = null;

export function getDb(overridePath?: string): DatabaseSync {
  const targetPath = overridePath || config.sqlitePath;
  if (_db && _currentPath === targetPath) return _db;
  if (_db) {
    try {
      _db.close();
    } catch {
      // ignore close errors during test swaps
    }
  }
  ensureRuntimeDirs();
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  _db = new DatabaseSync(targetPath);
  _currentPath = targetPath;
  _db.exec('PRAGMA foreign_keys = ON;');
  _db.exec('PRAGMA journal_mode = WAL;');
  _db.exec('PRAGMA busy_timeout = 5000;');
  return _db;
}

export function closeDb() {
  if (_db) {
    _db.close();
    _db = null;
    _currentPath = null;
  }
}

export function queryAll<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T[] {
  const stmt = getDb().prepare(sql);
  return stmt.all(...params) as unknown as T[];
}

export function queryOne<T = Record<string, unknown>>(sql: string, ...params: SQLInputValue[]): T | undefined {
  const stmt = getDb().prepare(sql);
  return stmt.get(...params) as unknown as T | undefined;
}

export function runSql(sql: string, ...params: SQLInputValue[]) {
  const stmt = getDb().prepare(sql);
  return stmt.run(...params);
}

export function withTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function applyMigrations(overridePath?: string) {
  const db = getDb(overridePath);
  const migrationsDir = path.resolve(config.repoRoot, 'db/migrations/sqlite');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`
  );

  for (const file of files) {
    const applied = db
      .prepare('SELECT version FROM schema_migrations WHERE version = ?')
      .get(file);
    if (applied) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(file);
  }
}
