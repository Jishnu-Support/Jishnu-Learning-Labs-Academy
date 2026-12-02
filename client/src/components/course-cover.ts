export type CourseCoverDetails = {
  title: string;
  code?: string;
  category?: string;
  thumbnailUrl?: string | null;
  coverImage?: string | null;
};

export type CourseWithCover<T extends CourseCoverDetails> = T & {
  coverImage: string;
  coverIcon: string;
};

const coverSources: Array<{ match: RegExp; image: string; icon: string }> = [
  { match: /ui\s*\/?\s*ux|ui.?ux|design/i, image: 'ui-ux-design.svg', icon: '◈' },
  { match: /software\s*testing|testing|quality\s*assurance/i, image: 'software-testing.svg', icon: '✓' },
  { match: /python/i, image: 'python.svg', icon: 'Py' },
  { match: /javascript|java\s*script|\bjs\b/i, image: 'javascript.svg', icon: 'JS' },
  { match: /c\+\+|\bcpp\b|c\s*plus\s*plus/i, image: 'cpp.svg', icon: 'C++' },
  { match: /\bjava\b/i, image: 'java.svg', icon: '{ }' },
  { match: /\bhtml\b/i, image: 'html.svg', icon: '<>' },
  { match: /\bcss\b/i, image: 'css.svg', icon: '#' },
  { match: /\bsap\b/i, image: 'sap.svg', icon: 'SAP' },
  { match: /english/i, image: 'english.svg', icon: 'Aa' },
  { match: /tamil|தமிழ்/i, image: 'tamil.svg', icon: 'அ' },
  { match: /math|கணித/i, image: 'maths.svg', icon: '∑' },
  { match: /social|history|geography/i, image: 'social.svg', icon: '◎' },
  { match: /science|biology|physics|chemistry/i, image: 'science.svg', icon: '⚛' },
];

export function withCourseCover<T extends CourseCoverDetails>(course: T): CourseWithCover<T> {
  const search = `${course.title} ${course.code ?? ''} ${course.category ?? ''}`;
  const subject = coverSources.find(({ match }) => match.test(search));
  return {
    ...course,
    coverImage: course.coverImage || course.thumbnailUrl || `/course-covers/${subject?.image ?? 'general.svg'}`,
    coverIcon: subject?.icon ?? '✦',
  };
}
