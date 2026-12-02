import { useEffect, useState } from 'react';
import type { CourseCoverDetails, CourseWithCover } from './course-cover';

export function CourseCoverImage({ course }: { course: CourseWithCover<CourseCoverDetails> }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [course.coverImage]);

  if (imageFailed) {
    return <div className="course-card-thumbnail course-card-thumbnail-placeholder" role="img" aria-label={`${course.title} course thumbnail`}>
      <span className="course-card-cover-icon" aria-hidden="true">{course.coverIcon}</span>
      <span>{course.title}</span>
    </div>;
  }

  return <img
    className="course-card-thumbnail"
    src={course.coverImage}
    alt={`${course.title} course thumbnail`}
    loading="lazy"
    decoding="async"
    referrerPolicy={course.coverImage.startsWith('http') ? 'no-referrer' : undefined}
    onError={() => setImageFailed(true)}
  />;
}
