import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { ErrorObject } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsImport from 'ajv-formats';

export interface ContractValidation {
  valid: boolean;
  errors: string[];
}

const CONTRACTS_RELATIVE = join('specs', '001-bahaycloud-core-architecture', 'contracts');

export function findRepoRoot(start: string = process.cwd()): string {
  let current = resolve(start);
  while (true) {
    if (existsSync(join(current, CONTRACTS_RELATIVE))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return resolve(start);
    }
    current = parent;
  }
}

interface JsonSchemaObject {
  $id?: string;
  [key: string]: unknown;
}

const addFormats =
  (addFormatsImport as unknown as { default?: (ajv: Ajv2020) => Ajv2020 }).default ??
  (addFormatsImport as unknown as (ajv: Ajv2020) => Ajv2020);

export class ContractValidator {
  private readonly ajv: Ajv2020;
  private readonly schemas = new Map<string, JsonSchemaObject>();

  constructor(contractsDir: string = join(findRepoRoot(), CONTRACTS_RELATIVE)) {
    this.ajv = new Ajv2020({ allErrors: true, strict: false });
    addFormats(this.ajv);
    const files = readdirSync(contractsDir)
      .filter((file) => file.endsWith('.schema.json'))
      .sort();
    for (const file of files) {
      const schema = JSON.parse(readFileSync(join(contractsDir, file), 'utf8')) as JsonSchemaObject;
      const key = file.replace('.schema.json', '');
      this.schemas.set(key, schema);
      this.ajv.addSchema(schema, schema.$id ?? key);
    }
  }

  contractNames(): string[] {
    return [...this.schemas.keys()].sort();
  }

  validate(contractName: string, data: unknown): ContractValidation {
    const schema = this.schemas.get(contractName);
    if (!schema) {
      throw new Error(`Unknown contract: ${contractName}`);
    }
    const validate = this.ajv.getSchema(schema.$id ?? contractName) ?? this.ajv.compile(schema);
    const valid = validate(data) as boolean;
    if (valid) {
      return { valid: true, errors: [] };
    }
    const errors = ((validate.errors as ErrorObject[] | null | undefined) ?? []).map((error) => {
      const path = error.instancePath || '/';
      return `${path} ${error.message ?? error.keyword}`;
    });
    return { valid: false, errors };
  }

  assertValid(contractName: string, data: unknown): void {
    const result = this.validate(contractName, data);
    if (!result.valid) {
      throw new Error(`Contract ${contractName} validation failed: ${result.errors.join('; ')}`);
    }
  }
}
