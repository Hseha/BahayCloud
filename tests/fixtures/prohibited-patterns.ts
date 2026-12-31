import type { PreflightCategory, TrackedFile } from '../../deployment/models.js';

export interface ProhibitedPatternFixture {
  name: string;
  file: TrackedFile;
  expectedCategories: PreflightCategory[];
}

export const prohibitedPatternFixtures: ProhibitedPatternFixture[] = [
  {
    name: 'host port in compose file',
    file: {
      path: 'docker-compose.yml',
      content: 'services:\n  web:\n    image: example/web\n    ports:\n      - "8080:3000"\n',
    },
    expectedCategories: ['host-port'],
  },
  {
    name: 'host port in environment file',
    file: {
      path: 'config/server.env',
      content: 'PORT=8080\n',
    },
    expectedCategories: ['host-port'],
  },
  {
    name: 'localhost database binding',
    file: {
      path: 'config/database.env',
      content: 'DB_HOST=localhost\n',
    },
    expectedCategories: ['localhost-database-binding'],
  },
  {
    name: 'tracked env file',
    file: {
      path: '.env',
      content: 'APP_ENV=production\n',
    },
    expectedCategories: ['tracked-env-file'],
  },
  {
    name: 'hardcoded credential key value',
    file: {
      path: 'src/config.ts',
      content: 'const password = "supersecretvalue";\n',
    },
    expectedCategories: ['hardcoded-credential'],
  },
  {
    name: 'hardcoded credential URI',
    file: {
      path: 'src/db.ts',
      content: 'const url = "postgres://student:supersecret@db.internal:5432/app";\n',
    },
    expectedCategories: ['hardcoded-credential'],
  },
  {
    name: 'absolute local path',
    file: {
      path: 'src/storage.ts',
      content: 'const uploadRoot = "/home/student/uploads";\n',
    },
    expectedCategories: ['absolute-local-path'],
  },
  {
    name: 'privileged config',
    file: {
      path: 'docker-compose.yml',
      content: 'services:\n  app:\n    privileged: true\n',
    },
    expectedCategories: ['privileged-config'],
  },
  {
    name: 'host volume mount',
    file: {
      path: 'docker-compose.yml',
      content:
        'services:\n  app:\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n',
    },
    expectedCategories: ['host-volume-mount'],
  },
  {
    name: 'host network binding',
    file: {
      path: 'docker-compose.yml',
      content: 'services:\n  app:\n    network_mode: host\n',
    },
    expectedCategories: ['host-network-binding'],
  },
  {
    name: 'unsafe system execution',
    file: {
      path: 'src/run.ts',
      content: 'import { exec } from "node:child_process";\nexec("ls -la");\n',
    },
    expectedCategories: ['unsafe-system-execution'],
  },
];

export const cleanFixtureFiles: TrackedFile[] = [
  {
    path: 'src/app.ts',
    content: [
      'const host = process.env.DB_HOST;',
      'const port = process.env.PORT;',
      'const uploadRoot = "./uploads";',
      'export function start() {',
      '  return { host, port, uploadRoot };',
      '}',
    ].join('\n'),
  },
  {
    path: 'README.md',
    content: 'Run with platform-injected variables. No secrets here.',
  },
];

export const docsOnlyFixtureWithProhibitedText: TrackedFile[] = [
  {
    path: 'docs/deployment.md',
    content: 'Example: docker run --privileged -p 8080:3000 image\nDB_HOST=localhost\n',
  },
];
