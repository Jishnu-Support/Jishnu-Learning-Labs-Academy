import { randomUUID } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import { env } from '../../config/env.js';
import { HttpError } from '../../utils/http-error.js';

const tutorRoot = isAbsolute(env.TUTOR_STORAGE_DIR)
  ? resolve(env.TUTOR_STORAGE_DIR)
  : resolve(process.cwd(), env.TUTOR_STORAGE_DIR);
const root = resolve(tutorRoot, 'proofs');
const extensions = new Set(['.pdf', '.jpg', '.jpeg', '.png']);

function resolveKey(key: string) {
  if (!/^[0-9a-f-]{36}\.(pdf|jpg|jpeg|png)$/.test(key)) throw new HttpError(404, 'Tutor proof not found');
  const filePath = resolve(root, key);
  if (!filePath.startsWith(`${root}${sep}`)) throw new HttpError(404, 'Tutor proof not found');
  return filePath;
}

export const tutorProofStorage = {
  async save(buffer: Buffer, extension: string) {
    if (!extensions.has(extension)) throw new HttpError(400, 'Unsupported tutor proof file type');
    await mkdir(root, { recursive: true, mode: 0o700 });
    const key = `${randomUUID()}${extension}`;
    await writeFile(resolveKey(key), buffer, { flag: 'wx', mode: 0o600 });
    return key;
  },
  async open(key: string): Promise<{ stream: ReadStream; size: number }> {
    try {
      const filePath = resolveKey(key);
      const fileStat = await stat(filePath);
      if (!fileStat.isFile()) throw new HttpError(404, 'Tutor proof not found');
      return { stream: createReadStream(filePath), size: fileStat.size };
    } catch (error) {
      if (error instanceof HttpError) throw error;
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw new HttpError(404, 'Tutor proof not found');
      }
      throw error;
    }
  },
  async remove(key: string) {
    try {
      await unlink(resolveKey(key));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return;
      throw error;
    }
  },
};
