import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { redactSecretText } from '../deployment/redaction.js';

export const LOG_ROTATION_DEFAULTS = Object.freeze({
  maxFileBytes: 10 * 1024 * 1024,
  retainedFiles: 2,
});

export interface LogRotationOptions {
  maxFileBytes?: number;
  retainedFiles?: number;
  fileName?: string;
}

export class RotatingLogger {
  private readonly directory: string;
  private readonly maxFileBytes: number;
  private readonly retainedFiles: number;
  private readonly filePath: string;

  constructor(directory: string, options: LogRotationOptions = {}) {
    this.directory = directory;
    this.maxFileBytes = options.maxFileBytes ?? LOG_ROTATION_DEFAULTS.maxFileBytes;
    this.retainedFiles = options.retainedFiles ?? LOG_ROTATION_DEFAULTS.retainedFiles;
    const fileName = options.fileName ?? 'app.log';
    mkdirSync(directory, { recursive: true });
    this.filePath = join(directory, fileName);
  }

  get path(): string {
    return this.filePath;
  }

  write(line: string): void {
    const safeLine = redactSecretText(line.replace(/[\r\n]+/g, ' '));
    const entry = `${new Date().toISOString()} ${safeLine}\n`;
    const entryBytes = Buffer.byteLength(entry);
    if (
      existsSync(this.filePath) &&
      statSync(this.filePath).size + entryBytes > this.maxFileBytes
    ) {
      this.rotate();
    }
    appendFileSync(this.filePath, entry, 'utf8');
  }

  private rotate(): void {
    if (this.retainedFiles <= 0) {
      unlinkSync(this.filePath);
      return;
    }
    for (let index = this.retainedFiles; index >= 1; index -= 1) {
      const target = `${this.filePath}.${index}`;
      if (index === this.retainedFiles && existsSync(target)) {
        unlinkSync(target);
      }
      const source = index === 1 ? this.filePath : `${this.filePath}.${index - 1}`;
      if (existsSync(source)) {
        renameSync(source, target);
      }
    }
  }
}
