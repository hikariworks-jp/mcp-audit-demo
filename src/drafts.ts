import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

export class UnsafePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafePathError';
  }
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.md$/;

/**
 * Resolves a draft file name inside the drafts directory.
 * Only a bare file name is accepted; separators, "..", absolute paths and
 * anything that would resolve outside the directory are rejected.
 */
export async function resolveDraftPath(draftsDir: string, fileName: string): Promise<string> {
  if (!SAFE_NAME.test(fileName)) {
    throw new UnsafePathError('file_name must be a plain name like "Q-001-reply.md"');
  }
  await mkdir(draftsDir, { recursive: true });
  const root = await realpath(draftsDir);
  const target = join(root, fileName);
  const rel = relative(root, target);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.includes(sep)) {
    throw new UnsafePathError('file_name resolves outside the drafts directory');
  }
  return target;
}

/** Writes a new draft. Existing drafts are never overwritten. */
export async function writeDraft(path: string, content: string): Promise<void> {
  await writeFile(path, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
}
