import { createHash } from 'node:crypto';

const maxCourseCodeLength = 24;

export function legacyCourseCode(sourceCode: string, sourceId: string, disambiguate = false): string {
  const legacyCode = `LEG-${sourceCode}`;
  if (!disambiguate && legacyCode.length <= maxCourseCodeLength) return legacyCode;

  const sourceHash = createHash('sha256').update(sourceId).digest('hex').slice(0, 10).toUpperCase();
  return `LEG-${sourceCode.slice(0, 9)}-${sourceHash}`;
}
