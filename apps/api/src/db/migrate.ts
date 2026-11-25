import { applyMigrations } from './connection.js';
import { config } from '../config.js';

applyMigrations();
console.log(`[db:migrate] Migrations applied to ${config.sqlitePath}`);
