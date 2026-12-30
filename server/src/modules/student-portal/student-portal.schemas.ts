import { AttendanceMark, ExpertSessionStatus, LibraryKind, SessionMeetingPlatform } from '@prisma/client';
import { z } from 'zod';

const id = z.string().min(1).max(64);

export function isValidMeetingUrl(platform: SessionMeetingPlatform, value: string): boolean {
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  const validHost = platform === SessionMeetingPlatform.GOOGLE_MEET
    ? host === 'meet.google.com'
    : platform === SessionMeetingPlatform.ZOOM
      ? host === 'zoom.us' || host.endsWith('.zoom.us')
      : platform === SessionMeetingPlatform.MICROSOFT_TEAMS
        ? host === 'teams.microsoft.com' || host === 'teams.live.com'
        : platform === SessionMeetingPlatform.OTHER;
  return url.protocol === 'https:' && validHost;
}

export const sessionIdSchema = z.object({ sessionId: id });
export const courseIdSchema = z.object({ courseId: id });
export const organizationIdSchema = z.object({ organizationId: id });
export const sessionAttendanceParamsSchema = z.object({ sessionId: id, studentId: id });
export const libraryItemIdSchema = z.object({ itemId: id });
export const libraryPageParamsSchema = z.object({
  itemId: id,
  pageNumber: z.coerce.number().int().min(1).max(2000),
});
export const verificationCodeSchema = z.object({ verificationCode: z.string().min(16).max(100) });
export const studentReportsQuerySchema = z.object({ courseId: id.optional() });

export const sessionListQuerySchema = z.object({
  tab: z.enum(['LIVE', 'UPCOMING', 'PAST']).optional(),
  courseId: id.optional(),
  tutorId: id.optional(),
  status: z.nativeEnum(ExpertSessionStatus).optional(),
});

const sessionFieldsSchema = z.object({
  courseId: id,
  batchId: id.nullable().optional(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().max(4000).default(''),
  startsAt: z.string().datetime(),
  durationMinutes: z.number().int().min(5).max(240),
  freePreview: z.boolean().optional().default(false),
  status: z.enum([ExpertSessionStatus.DRAFT, ExpertSessionStatus.SCHEDULED]).optional().default(ExpertSessionStatus.SCHEDULED),
  meetingPlatform: z.nativeEnum(SessionMeetingPlatform).optional(),
  deliveryMode: z.enum(['ONLINE', 'OFFLINE', 'HYBRID']).optional().default('ONLINE'),
  venue: z.string().trim().max(300).nullable().optional(),
  meetingLink: z.string().url().nullable().optional(),
  meetingUrl: z.string().url().nullable().optional(),
  meetingId: z.string().trim().max(120).nullable().optional(),
  passcode: z.string().trim().max(120).nullable().optional(),
  recordingUrl: z.string().url().refine((value) => new URL(value).protocol === 'https:', 'Recording links must use HTTPS').nullable().optional(),
  audienceType: z.enum(['ALL', 'SELECTED_TUTOR']).optional().default('SELECTED_TUTOR'),
});

export const createSessionSchema = sessionFieldsSchema.superRefine((session, context) => {
  const mode = session.deliveryMode ?? 'ONLINE';
  if ((mode === 'OFFLINE' || mode === 'HYBRID') && !session.venue?.trim()) {
    context.addIssue({ code: 'custom', path: ['venue'], message: 'Venue is required for offline or hybrid sessions' });
  }
  if (mode === 'OFFLINE') return;
  const platform = session.meetingPlatform ?? (session.meetingUrl ? SessionMeetingPlatform.GOOGLE_MEET : SessionMeetingPlatform.PLATFORM_ROOM);
  const link = session.meetingLink ?? session.meetingUrl ?? null;
  if (platform === SessionMeetingPlatform.PLATFORM_ROOM) {
    if (link) context.addIssue({ code: 'custom', path: ['meetingLink'], message: 'A platform room does not use a meeting link' });
    return;
  }
  if (!link) {
    context.addIssue({ code: 'custom', path: ['meetingLink'], message: 'Meeting link is required for this platform' });
    return;
  }
  if (!isValidMeetingUrl(platform, link)) {
    context.addIssue({ code: 'custom', path: ['meetingLink'], message: 'Enter a valid HTTPS meeting link for the selected platform' });
  }
});

export const updateSessionSchema = sessionFieldsSchema.partial().superRefine((session, context) => {
  const link = session.meetingLink ?? session.meetingUrl;
  if (!link) return;
  const url = new URL(link);
  if (url.protocol !== 'https:' || (session.meetingPlatform && !isValidMeetingUrl(session.meetingPlatform, link))) {
    context.addIssue({ code: 'custom', path: ['meetingLink'], message: 'Enter a secure meeting link for the selected platform' });
  }
});

export const attendanceMarkSchema = z.object({ status: z.nativeEnum(AttendanceMark) });

export const libraryQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  courseId: id.optional(),
  category: z.string().trim().max(80).optional(),
  kind: z.nativeEnum(LibraryKind).optional(),
  saved: z.enum(['true', 'false']).optional(),
  view: z.enum(['cards', 'list']).optional(),
});

export const createLibraryItemSchema = z.object({
  courseId: id.nullable().optional(),
  kind: z.nativeEnum(LibraryKind),
  freePreview: z.preprocess((value) => value === 'true' ? true : value === 'false' ? false : value, z.boolean()).optional().default(false),
  category: z.string().trim().min(2).max(80),
  subject: z.string().trim().max(80).optional(),
  title: z.string().trim().min(2).max(160),
  authorName: z.string().trim().max(120).optional(),
  materialSubType: z.enum(['SYLLABUS', 'TEXTBOOK', 'PRESENTATION', 'WORKBOOK', 'PRACTICAL', 'REFERENCE_BOOK', 'OTHER']).optional(),
  description: z.string().trim().max(4000).default(''),
  published: z.preprocess((value) => value === 'true' ? true : value === 'false' ? false : value, z.boolean()).optional().default(false),
  contentText: z.string().trim().max(100_000).optional(),
  externalUrl: z.string().url().refine((value) => new URL(value).protocol === 'https:', 'Links must use HTTPS').optional(),
}).superRefine((item, context) => {
  if (item.kind === 'LINK' && !item.externalUrl) {
    context.addIssue({ code: 'custom', path: ['externalUrl'], message: 'A secure URL is required for links' });
  }
});

export const updateLibraryItemSchema = z.object({
  published: z.boolean().optional(),
  freePreview: z.preprocess((value) => value === 'true' ? true : value === 'false' ? false : value, z.boolean()).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  authorName: z.string().trim().max(120).nullable().optional(),
  materialSubType: z.enum(['SYLLABUS', 'TEXTBOOK', 'PRESENTATION', 'WORKBOOK', 'PRACTICAL', 'REFERENCE_BOOK', 'OTHER']).nullable().optional(),
  description: z.string().trim().max(4000).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  subject: z.string().trim().max(80).nullable().optional(),
  courseId: id.nullable().optional(),
});

const assignmentIds = z.array(id).max(200).refine((values) => new Set(values).size === values.length, 'Assignments must not contain duplicates');

export const libraryAssignmentsSchema = z.object({
  courseId: id.nullable().optional(),
  tutorIds: assignmentIds.default([]),
  batchIds: assignmentIds.default([]),
});

export const platformLibraryAssignmentsSchema = z.object({
  organizationId: id,
  courseIds: assignmentIds.default([]),
  tutorIds: assignmentIds.default([]),
  batchIds: assignmentIds.default([]),
});

export const gameRatingSchema = z.object({
  gameKey: z.enum(['flashcards', 'quick-quiz', 'word-match']),
  rating: z.number().int().min(1).max(5),
});
