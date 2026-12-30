import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export type StorageKind = 'notes' | 'tutors' | 'students' | 'media';

export type StorageStatsEntry = {
  kind: StorageKind;
  directory: string;
  fileCount: number;
  totalBytes: number;
};

const STORAGE_ROOTS: Record<StorageKind, string> = {
  notes: env.NOTE_STORAGE_DIR,
  tutors: env.TUTOR_STORAGE_DIR,
  students: env.STUDENT_STORAGE_DIR,
  media: env.MEDIA_STORAGE_DIR,
};

export function getStorageRoot(kind: StorageKind): string {
  return path.resolve(STORAGE_ROOTS[kind]);
}

export function resolveSafeStoragePath(kind: StorageKind, relativePath: string): string {
  const root = getStorageRoot(kind);
  const resolved = path.resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error('Resolved storage path escapes the configured storage root');
  }
  return resolved;
}

async function scanDirectory(dirPath: string): Promise<{ fileCount: number; totalBytes: number }> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    let fileCount = 0;
    let totalBytes = 0;
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const sub = await scanDirectory(fullPath);
        fileCount += sub.fileCount;
        totalBytes += sub.totalBytes;
      } else if (entry.isFile()) {
        const stat = await fs.stat(fullPath);
        fileCount += 1;
        totalBytes += stat.size;
      }
    }
    return { fileCount, totalBytes };
  } catch {
    return { fileCount: 0, totalBytes: 0 };
  }
}

export async function getLocalStorageStats(): Promise<StorageStatsEntry[]> {
  const kinds: StorageKind[] = ['notes', 'tutors', 'students', 'media'];
  return Promise.all(
    kinds.map(async (kind) => {
      const directory = getStorageRoot(kind);
      const stats = await scanDirectory(directory);
      return { kind, directory, ...stats };
    }),
  );
}
