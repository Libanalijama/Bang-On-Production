import { spawn } from 'node:child_process';

const procs = [
  spawn('npm', ['run', 'dev:api'], { stdio: 'inherit' }),
  spawn('npm', ['run', 'dev:web'], { stdio: 'inherit' }),
  spawn('python3', ['services/media-worker/worker.py'], { stdio: 'inherit' }),
];

function shutdown() {
  for (const p of procs) {
    try {
      p.kill('SIGTERM');
    } catch {}
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
