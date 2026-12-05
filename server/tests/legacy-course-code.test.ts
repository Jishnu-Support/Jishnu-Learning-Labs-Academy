import { describe, expect, it } from 'vitest';
import { legacyCourseCode } from '../prisma/legacy-course-code.js';

describe('legacyCourseCode', () => {
  it('preserves the existing code format when the complete code fits', () => {
    expect(legacyCourseCode('SAP101', 'source-1')).toBe('LEG-SAP101');
  });

  it('uses a stable source-specific suffix instead of truncating long codes into collisions', () => {
    const first = legacyCourseCode('COURSE-CODE-SHARED-PREFIX-A', 'source-a');
    const second = legacyCourseCode('COURSE-CODE-SHARED-PREFIX-B', 'source-b');

    expect(first).not.toBe(second);
    expect(first).toHaveLength(24);
    expect(second).toHaveLength(24);
    expect(first).toBe(legacyCourseCode('COURSE-CODE-SHARED-PREFIX-A', 'source-a'));
  });

  it('can disambiguate a short code that is already used by an unrelated legacy course', () => {
    expect(legacyCourseCode('SAP101', 'source-1', true)).not.toBe('LEG-SAP101');
  });
});
