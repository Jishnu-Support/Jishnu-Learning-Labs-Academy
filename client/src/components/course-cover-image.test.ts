import { describe, expect, it } from 'vitest';
import { withCourseCover } from './course-cover';

describe('course cover selection', () => {
  it.each([
    ['UI/UX Design', 'ui-ux-design.svg'],
    ['Software Testing', 'software-testing.svg'],
    ['Python Programming', 'python.svg'],
    ['Java Development', 'java.svg'],
    ['C++', 'cpp.svg'],
    ['JavaScript', 'javascript.svg'],
    ['HTML', 'html.svg'],
    ['CSS', 'css.svg'],
    ['SAP', 'sap.svg'],
    ['English', 'english.svg'],
    ['Tamil', 'tamil.svg'],
    ['Maths', 'maths.svg'],
    ['Social Studies', 'social.svg'],
    ['Science', 'science.svg'],
  ])('selects a subject cover for %s', (title, filename) => {
    expect(withCourseCover({ title }).coverImage).toBe(`/course-covers/${filename}`);
  });

  it('preserves a course-provided cover or thumbnail', () => {
    expect(withCourseCover({ title: 'Python', coverImage: '/custom/cover.webp' }).coverImage)
      .toBe('/custom/cover.webp');
    expect(withCourseCover({ title: 'Python', thumbnailUrl: '/custom/thumbnail.webp' }).coverImage)
      .toBe('/custom/thumbnail.webp');
  });

  it('uses the general cover when the subject is unknown', () => {
    expect(withCourseCover({ title: 'Professional Skills' }).coverImage)
      .toBe('/course-covers/general.svg');
  });
});
