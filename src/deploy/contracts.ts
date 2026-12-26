import { digest } from './integrity.ts';
import { record } from './project.ts';

export const baseSchema = 'onsite_app';
export const hashPattern = /^[a-f0-9]{64}$/;
export const pointPattern = /^[a-f0-9]{32}$/;

export function databaseName(value: unknown): string {
  if (typeof value !== 'string' || !/^(?:onsite_app|odk_(?:restore|trial)_[a-f0-9]{16})$/.test(value)) {
    throw new Error('Unmanaged database / 不允许操作外部数据库');
  }
  return value;
}

export function identifier(name: unknown): string {
  if (typeof name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,62}$/.test(name)) throw new Error('Invalid SQL identifier');
  return name;
}

export function quoted(name: string) {
  const delimiter = String.fromCharCode(96);
  return delimiter + identifier(name) + delimiter;
}

export interface Migration {
  revision: number;
  table: string;
  column: string;
  type: 'INT' | 'VARCHAR(64)' | 'DATETIME';
}

// Only additive, nullable columns. Never execute free-form DDL from an update manifest.
export function migration(value: unknown): Migration {
  const m = record(value, ['revision', 'table', 'column', 'type']);
  if (typeof m.revision !== 'number' || !Number.isSafeInteger(m.revision) || m.revision < 2 || m.revision > 10000 ||
      (m.type !== 'INT' && m.type !== 'VARCHAR(64)' && m.type !== 'DATETIME')) {
    throw new Error('Invalid revision or column type');
  }
  return { revision: m.revision, table: identifier(m.table), column: identifier(m.column), type: m.type };
}

export function changeHash(value: Migration) {
  return digest(JSON.stringify(migration(value)));
}

export function newer(next: string, current: string) {
  const parse = (version: string) => {
    if (!/^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/.test(version)) throw new Error('Invalid release version');
    return version.split('.').map(Number);
  };
  const a = parse(next);
  const b = parse(current);
  for (const [index, part] of a.entries()) if (part !== b[index]) return part > b[index]!;
  return false;
}

export interface Active {
  release: string;
  previous: string | null;
  database: string;
  revision: number;
  files: string;
  sequence: number;
}

export function validateActive(value: unknown): Active {
  const a = record(value, ['release', 'previous', 'database', 'revision', 'files', 'sequence']);
  for (const key of [a.release, ...(a.previous === null ? [] : [a.previous])]) {
    if (typeof key !== 'string' || !(key === 'base' || hashPattern.test(key))) throw new Error('Invalid release reference');
  }
  if (typeof a.files !== 'string' || !/^(?:main|files_[a-f0-9]{16})$/.test(a.files) ||
      typeof a.sequence !== 'number' || !Number.isSafeInteger(a.sequence) || a.sequence < 0 ||
      typeof a.revision !== 'number' || !Number.isSafeInteger(a.revision) || a.revision < 1 || a.revision > 10000 ||
      databaseName(a.database).startsWith('odk_trial_')) throw new Error('Invalid active instance record');
  return a as unknown as Active;
}

export function initial(): Active {
  return { release: 'base', previous: null, database: baseSchema, revision: 1, files: 'main', sequence: 0 };
}
