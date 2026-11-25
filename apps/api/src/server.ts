import { buildApp } from './app.js';
import { config } from './config.js';
import { seedDatabase } from './db/seed.js';

async function main() {
  seedDatabase();
  const app = await buildApp({ logger: true });
  await app.listen({ port: config.port, host: config.host });
  console.log(`Bang On Post-Production API running at http://${config.host}:${config.port}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
