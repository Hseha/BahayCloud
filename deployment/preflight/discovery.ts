import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, join, posix } from 'node:path';
import type { TrackedFile } from '../models.js';

const THIRD_PARTY_SEGMENTS = new Set([
  'node_modules',
  'vendor',
  'third_party',
  'third-party',
  'thirdparty',
  'bower_components',
  '.venv',
  'venv',
  'dist',
  'build',
  '.git',
  'target',
  '__pycache__',
  '.next',
  '.nuxt',
  'coverage',
  '.pytest_cache',
  '.mypy_cache',
]);

const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.rst', '.txt', '.adoc']);
const DOC_DIRECTORIES = new Set(['docs', 'doc', 'documentation']);

function normalizedSegments(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean);
}

export function isThirdPartyDependencyPath(path: string): boolean {
  return normalizedSegments(path).some((segment) => THIRD_PARTY_SEGMENTS.has(segment));
}

export function isDocumentationOnlyPath(path: string): boolean {
  const segments = normalizedSegments(path);
  const directories = segments.slice(0, -1).map((segment) => segment.toLowerCase());
  if (directories.some((directory) => DOC_DIRECTORIES.has(directory))) {
    return true;
  }
  const name = basename(path).toLowerCase();
  const extension = posix.extname(name);
  return (
    DOC_EXTENSIONS.has(extension) ||
    name === 'readme' ||
    name === 'changelog' ||
    name === 'license' ||
    name.startsWith('readme.')
  );
}

export function normalizeTrackedPath(path: string): string {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '');
  if (normalized.startsWith('/') || normalized.split('/').includes('..')) {
    throw new Error(`Tracked path must be relative and must not traverse directories: ${path}`);
  }
  return normalized;
}

export function validateTrackedFiles(files: TrackedFile[]): TrackedFile[] {
  return files.map((file) => ({
    path: normalizeTrackedPath(file.path),
    content: file.content,
  }));
}

export function filterTrackedFiles(files: TrackedFile[]): TrackedFile[] {
  return files
    .filter((file) => !isThirdPartyDependencyPath(file.path))
    .filter((file) => !isDocumentationOnlyPath(file.path));
}

export function discoverTrackedFiles(root: string): TrackedFile[] {
  const output = execFileSync('git', ['ls-files', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
  });
  const paths = output.split('\0').filter(Boolean).map(normalizeTrackedPath);
  const files: TrackedFile[] = [];
  for (const path of paths) {
    if (isThirdPartyDependencyPath(path) || isDocumentationOnlyPath(path)) {
      continue;
    }
    try {
      const buffer = readFileSync(join(root, path));
      if (buffer.includes(0)) {
        continue;
      }
      files.push({ path, content: buffer.toString('utf8') });
    } catch {
      continue;
    }
  }
  return files;
}
