import { z } from 'zod';

const noteFields = {
  title: z.string().trim().min(1).max(160),
  subject: z.string().trim().min(1).max(100),
  description: z.preprocess(
    (value) => value === '' || value === null ? null : value,
    z.string().trim().max(10000).nullable().optional(),
  ),
  courseId: z.preprocess(
    (value) => value === '' ? null : value,
    z.string().cuid().nullable().optional(),
  ),
  freePreview: z.preprocess((value) => value === 'true' ? true : value === 'false' ? false : value, z.boolean()).optional(),
};

const publishedField = z.preprocess(
  (value) => value === 'true' ? true : value === 'false' ? false : value,
  z.boolean().optional(),
);
export const createNoteSchema = z.object({ ...noteFields, published: publishedField });
export const updateNoteSchema = z.object(noteFields).partial().refine(
  (value) => Object.keys(value).length > 0,
  'Provide at least one field to update',
);

export const notesListQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  subject: z.string().trim().max(100).optional(),
  courseId: z.string().cuid().optional(),
  saved: z.enum(['true', 'false', 'all']).optional(),
});

export const noteParamSchema = z.object({ noteId: z.string().cuid() });
