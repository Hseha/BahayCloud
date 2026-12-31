import { fileURLToPath } from 'node:url';
import { buildServer } from './app.js';

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  const app = buildServer();
  app
    .listen({ port, host })
    .then(() => {
      process.stdout.write(`BahayCloud control plane listening on http://${host}:${port}\n`);
    })
    .catch((error: unknown) => {
      process.stderr.write(`Failed to start: ${String(error)}\n`);
      process.exit(1);
    });
}

export { buildServer };
