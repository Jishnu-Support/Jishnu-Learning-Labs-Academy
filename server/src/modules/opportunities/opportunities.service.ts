import { isPlatformRole } from '../../utils/roles.js';
import { JobApplicationStatus, JobOpeningStatus, Prisma, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';
import { openResume, removeResume, saveResume } from './resume.storage.js';

type OpeningInput = {
  title: string;
  company: string;
  description: string;
  externalUrl: string;
  closesAt?: string | null;
  category?: string;
  jobType?: string;
  workMode?: string;
  location?: string;
  qualifications?: string;
  skills?: string[];
  experienceLevel?: string;
  vacancies?: number;
  salary?: string;
  applicationInstructions?: string;
  contactEmail?: string;
  status?: JobOpeningStatus;
};

function requireOrganizationId(organizationId: string | null): string {
  if (!organizationId) throw new HttpError(403, 'An organization-scoped account is required');
  return organizationId;
}

function serializeOpening<T extends { applications?: Array<{ id: string; status: JobApplicationStatus }> }>(opening: T) {
  const { applications, ...details } = opening;
  return {
    ...details,
    hasApplied: Boolean(applications?.length),
    applicationId: applications?.[0]?.id ?? null,
    applicationStatus: applications?.[0]?.status ?? null,
  };
}

export async function listStudentOpportunities(
  organizationId: string | null,
  studentId: string,
  filters: {
    search?: string;
    location?: string;
    category?: string;
    jobType?: string;
    workMode?: string;
    sort?: 'latest' | 'deadline';
    page?: number;
    pageSize?: number;
  } = {},
) {
  const tenantId = requireOrganizationId(organizationId);
  const now = new Date();
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 12;
  const baseWhere: Prisma.JobOpeningWhereInput = {
    isActive: true,
    status: JobOpeningStatus.PUBLISHED,
    OR: [{ organizationId: tenantId }, { organizationId: null }],
    AND: [{ OR: [{ closesAt: null }, { closesAt: { gt: now } }] }],
  };
  const scopedAnd: Prisma.JobOpeningWhereInput[] = [
    { OR: [{ organizationId: tenantId }, { organizationId: null }] },
    { OR: [{ closesAt: null }, { closesAt: { gt: now } }] },
  ];
  if (filters.search) {
    scopedAnd.push({
      OR: [
        { title: { contains: filters.search, mode: 'insensitive' as const } },
        { company: { contains: filters.search, mode: 'insensitive' as const } },
        { skills: { hasSome: [filters.search] } },
        { description: { contains: filters.search, mode: 'insensitive' as const } },
      ],
    });
  }
  if (filters.location) scopedAnd.push({ location: { contains: filters.location, mode: 'insensitive' as const } });
  if (filters.category) scopedAnd.push({ category: { contains: filters.category, mode: 'insensitive' as const } });
  if (filters.jobType) scopedAnd.push({ jobType: filters.jobType });
  if (filters.workMode) scopedAnd.push({ workMode: filters.workMode });
  const where: Prisma.JobOpeningWhereInput = {
    ...baseWhere,
    AND: scopedAnd,
  };
  const [openings, total, available, myApplications, shortlisted] = await Promise.all([
    prisma.jobOpening.findMany({
      where,
      include: {
        organization: { select: { id: true, name: true, code: true } },
        applications: { where: { organizationId: tenantId, studentId }, select: { id: true, status: true } },
        _count: { select: { applications: true } },
      },
      orderBy: filters.sort === 'deadline'
        ? [{ closesAt: 'asc' }, { postedAt: 'desc' }, { id: 'asc' }]
        : [{ postedAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.jobOpening.count({ where }),
    prisma.jobOpening.count({ where: baseWhere }),
    prisma.jobApplication.count({ where: { organizationId: tenantId, studentId } }),
    prisma.jobApplication.count({
      where: { organizationId: tenantId, studentId, status: JobApplicationStatus.SHORTLISTED },
    }),
  ]);
  const newCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const newOpportunities = await prisma.jobOpening.count({
    where: { ...baseWhere, postedAt: { gte: newCutoff } },
  });
  return {
    openings: openings.map(serializeOpening),
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    summary: {
      available,
      newOpportunities,
      myApplications,
      shortlisted,
    },
  };
}

export async function listForTutor(organizationId: string | null, tutorId: string) {
  const tenantId = requireOrganizationId(organizationId);
  const now = new Date();
  const openings = await prisma.jobOpening.findMany({
    where: {
      status: JobOpeningStatus.PUBLISHED,
      isActive: true,
      OR: [{ organizationId: tenantId }, { organizationId: null }],
      AND: [{ OR: [{ closesAt: null }, { closesAt: { gt: now } }] }],
    },
    include: { applications: { where: { organizationId: tenantId, studentId: tutorId }, select: { id: true, status: true } } },
    orderBy: [{ postedAt: 'desc' }, { id: 'asc' }],
  });
  return { openings: openings.map(serializeOpening) };
}

export async function listTutorManagedOpportunities(organizationId: string | null, tutorId: string) {
  const tenantId = requireOrganizationId(organizationId);
  const openings = await prisma.jobOpening.findMany({
    where: { organizationId: tenantId, createdById: tutorId },
    include: {
      organization: { select: { id: true, name: true, code: true } },
      _count: { select: { applications: true } },
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
  return { openings };
}

export async function listManagedOpportunities(
  organizationId: string | null,
  role: Role,
  filters: {
    search?: string;
    status?: 'ALL' | 'ACTIVE' | 'DRAFT' | 'CLOSED';
    organizationId?: string;
    sort?: 'posted-desc' | 'posted-asc' | 'title-asc' | 'deadline-asc';
    page?: number;
    pageSize?: number;
  } = {},
) {
  const tenantId = role === Role.ORG_ADMIN ? requireOrganizationId(organizationId) : null;
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 12;
  const where: Prisma.JobOpeningWhereInput = {
    ...(tenantId === null ? {} : { organizationId: tenantId }),
    ...(filters.organizationId && isPlatformRole(role) ? { organizationId: filters.organizationId } : {}),
    ...(filters.search ? {
      OR: [
        { title: { contains: filters.search, mode: 'insensitive' } },
        { company: { contains: filters.search, mode: 'insensitive' } },
        { location: { contains: filters.search, mode: 'insensitive' } },
      ],
    } : {}),
  };
  if (filters.status === 'ACTIVE') Object.assign(where, { status: JobOpeningStatus.PUBLISHED, isActive: true });
  if (filters.status === 'DRAFT') Object.assign(where, { status: JobOpeningStatus.DRAFT });
  if (filters.status === 'CLOSED') Object.assign(where, { status: JobOpeningStatus.CLOSED });
  const orderBy: Prisma.JobOpeningOrderByWithRelationInput =
    filters.sort === 'posted-asc' ? { postedAt: 'asc' }
      : filters.sort === 'title-asc' ? { title: 'asc' }
        : filters.sort === 'deadline-asc' ? { closesAt: 'asc' }
          : { postedAt: 'desc' };
  const [openings, total, active, draft, closed, applicationCount, shortlisted] = await Promise.all([
    prisma.jobOpening.findMany({
      where,
      include: { organization: { select: { id: true, name: true, code: true } }, _count: { select: { applications: true } } },
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.jobOpening.count({ where }),
    prisma.jobOpening.count({ where: { ...where, status: JobOpeningStatus.PUBLISHED, isActive: true } }),
    prisma.jobOpening.count({ where: { ...where, status: JobOpeningStatus.DRAFT } }),
    prisma.jobOpening.count({ where: { ...where, status: JobOpeningStatus.CLOSED } }),
    prisma.jobApplication.count({ where: tenantId === null ? {} : { organizationId: tenantId } }),
    prisma.jobApplication.count({ where: { ...(tenantId === null ? {} : { organizationId: tenantId }), status: JobApplicationStatus.SHORTLISTED } }),
  ]);
  const totalJobCount = tenantId === null
    ? await prisma.jobOpening.count({ where: filters.organizationId ? { organizationId: filters.organizationId } : {} })
    : await prisma.jobOpening.count({ where: { organizationId: tenantId } });
  return {
    openings,
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    summary: { totalOpenings: totalJobCount, active, draft, closed, totalApplications: applicationCount, shortlisted },
  };
}

export async function getManagedOpening(organizationId: string | null, role: Role, jobOpeningId: string, actorId?: string) {
  const tenantId = isPlatformRole(role) ? null : requireOrganizationId(organizationId);
  if (role === Role.TUTOR && !actorId) throw new HttpError(403, 'Tutor ownership is required');
  const opening = await prisma.jobOpening.findFirst({
    where: {
      id: jobOpeningId,
      ...(tenantId ? { organizationId: tenantId } : {}),
      ...(role === Role.TUTOR ? { createdById: actorId } : {}),
    },
    include: {
      organization: { select: { id: true, name: true, code: true } },
      _count: { select: { applications: true } },
    },
  });
  if (!opening) throw new HttpError(404, 'Job opening not found');
  return opening;
}

export async function createOpportunity(
  organizationId: string | null,
  actorId: string,
  input: OpeningInput,
) {
  if (organizationId) {
    const organization = await prisma.organization.findFirst({
      where: { id: organizationId, status: { in: ['ACTIVE', 'APPROVED'] } },
      select: { id: true },
    });
    if (!organization) throw new HttpError(404, 'Active organization not found');
  }
  const job = await prisma.$transaction(async (tx) => {
    const opening = await tx.jobOpening.create({
      data: {
        organizationId,
        createdById: actorId,
        title: input.title,
        company: input.company,
        description: input.description,
        externalUrl: input.externalUrl,
        closesAt: input.closesAt ? new Date(input.closesAt) : null,
        category: input.category ?? '',
        jobType: input.jobType ?? 'Full-time',
        workMode: input.workMode ?? 'On-site',
        location: input.location ?? '',
        qualifications: input.qualifications ?? '',
        skills: input.skills ?? [],
        experienceLevel: input.experienceLevel ?? 'Entry level',
        vacancies: input.vacancies ?? 1,
        salary: input.salary ?? '',
        applicationInstructions: input.applicationInstructions ?? '',
        contactEmail: input.contactEmail ?? '',
        status: input.status ?? JobOpeningStatus.PUBLISHED,
        isActive: (input.status ?? JobOpeningStatus.PUBLISHED) === JobOpeningStatus.PUBLISHED,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'JOB_OPENING_CREATED',
        targetType: 'JobOpening',
        targetId: opening.id,
        metadata: { title: opening.title, company: opening.company },
      },
    });
    return opening;
  });
  return job;
}

export async function updateOpportunity(
  organizationId: string | null,
  role: Role,
  actorId: string,
  jobOpeningId: string,
  input: OpeningInput,
) {
  const current = await getManagedOpening(organizationId, role, jobOpeningId, actorId);
  const status = input.status ?? current.status;
  const data: Prisma.JobOpeningUpdateInput = {
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.company !== undefined ? { company: input.company } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.externalUrl !== undefined ? { externalUrl: input.externalUrl } : {}),
    ...(input.closesAt !== undefined ? { closesAt: input.closesAt ? new Date(input.closesAt) : null } : {}),
    ...(input.category !== undefined ? { category: input.category } : {}),
    ...(input.jobType !== undefined ? { jobType: input.jobType } : {}),
    ...(input.workMode !== undefined ? { workMode: input.workMode } : {}),
    ...(input.location !== undefined ? { location: input.location } : {}),
    ...(input.qualifications !== undefined ? { qualifications: input.qualifications } : {}),
    ...(input.skills !== undefined ? { skills: input.skills } : {}),
    ...(input.experienceLevel !== undefined ? { experienceLevel: input.experienceLevel } : {}),
    ...(input.vacancies !== undefined ? { vacancies: input.vacancies } : {}),
    ...(input.salary !== undefined ? { salary: input.salary } : {}),
    ...(input.applicationInstructions !== undefined ? { applicationInstructions: input.applicationInstructions } : {}),
    ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
    ...(input.status !== undefined ? { status, isActive: status === JobOpeningStatus.PUBLISHED } : {}),
  };
  const opening = await prisma.$transaction(async (tx) => {
    const updated = await tx.jobOpening.update({ where: { id: current.id }, data });
    await tx.auditLog.create({
      data: {
        organizationId: current.organizationId,
        actorId,
        action: 'JOB_OPENING_UPDATED',
        targetType: 'JobOpening',
        targetId: updated.id,
        metadata: { title: updated.title, status: updated.status },
      },
    });
    return updated;
  });
  return opening;
}

export async function setOpportunityStatus(
  organizationId: string | null,
  role: Role,
  actorId: string,
  jobOpeningId: string,
  status: JobOpeningStatus,
) {
  const current = await getManagedOpening(organizationId, role, jobOpeningId, actorId);
  const opening = await prisma.$transaction(async (tx) => {
    const updated = await tx.jobOpening.update({
      where: { id: current.id },
      data: { status, isActive: status === JobOpeningStatus.PUBLISHED },
    });
    await tx.auditLog.create({
      data: {
        organizationId: current.organizationId,
        actorId,
        action: status === JobOpeningStatus.PUBLISHED ? 'JOB_OPENING_PUBLISHED' : 'JOB_OPENING_CLOSED',
        targetType: 'JobOpening',
        targetId: updated.id,
        metadata: { title: updated.title, status },
      },
    });
    return updated;
  });
  return opening;
}

export async function deleteOpportunity(
  organizationId: string | null,
  role: Role,
  actorId: string,
  jobOpeningId: string,
) {
  const current = await getManagedOpening(organizationId, role, jobOpeningId, actorId);
  await prisma.$transaction(async (tx) => {
    await tx.jobOpening.update({
      where: { id: current.id },
      data: { status: JobOpeningStatus.CLOSED, isActive: false },
    });
    await tx.auditLog.create({
      data: {
        organizationId: current.organizationId,
        actorId,
        action: 'JOB_OPENING_DELETED',
        targetType: 'JobOpening',
        targetId: current.id,
        metadata: { title: current.title },
      },
    });
  });
}

export async function createApplication(
  organizationId: string | null,
  studentId: string,
  jobOpeningId: string,
  file: Express.Multer.File | undefined,
  input: { applicantName: string; applicantEmail: string; contactNumber: string; coverNote?: string },
  applicantRole: Role = Role.STUDENT,
) {
  const tenantId = requireOrganizationId(organizationId);
  const resume = await saveResume(file);
  if (!resume) throw new HttpError(400, 'Upload a resume to apply');
  try {
    const opening = await prisma.jobOpening.findFirst({
      where: {
        id: jobOpeningId,
        isActive: true,
        status: JobOpeningStatus.PUBLISHED,
        OR: [{ organizationId: tenantId }, { organizationId: null }],
        AND: [{ OR: [{ closesAt: null }, { closesAt: { gt: new Date() } }] }],
      },
      select: { id: true, organizationId: true, title: true },
    });
    if (!opening) throw new HttpError(404, 'This opportunity is no longer available');
    return await prisma.$transaction(async (tx) => {
      const application = await tx.jobApplication.create({
        data: {
          organizationId: tenantId,
          jobOpeningId: opening.id,
          studentId,
          resumeStorageKey: resume.storageKey,
          resumeOriginalName: resume.originalName,
          resumeMimeType: resume.mimeType,
          applicantName: input.applicantName,
          applicantEmail: input.applicantEmail,
          contactNumber: input.contactNumber,
          coverNote: input.coverNote || null,
        },
        select: { id: true, jobOpeningId: true, createdAt: true },
      });
      await tx.auditLog.create({
        data: {
          organizationId: tenantId,
          actorId: studentId,
          action: 'JOB_APPLICATION_SUBMITTED',
          targetType: 'JobApplication',
          targetId: application.id,
          metadata: { jobOpeningId: opening.id, applicantRole },
        },
      });
      return application;
    });
  } catch (error) {
    await removeResume(resume.storageKey);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new HttpError(409, 'You have already applied to this opportunity');
    }
    throw error;
  }
}

export async function listApplications(organizationId: string | null, role: Role) {
  const tenantId = role === Role.ORG_ADMIN ? requireOrganizationId(organizationId) : null;
  return prisma.jobApplication.findMany({
    where: tenantId === null ? {} : { organizationId: tenantId, jobOpening: { is: { OR: [{ organizationId: tenantId }, { organizationId: null }] } } },
    select: {
      id: true,
      createdAt: true,
      applicantName: true,
      applicantEmail: true,
      contactNumber: true,
      coverNote: true,
      status: true,
      resumeOriginalName: true,
      student: { select: { id: true, name: true, email: true, studentProfile: { select: { studentId: true } } } },
      jobOpening: {
        select: {
          id: true,
          title: true,
          company: true,
          organizationId: true,
          organization: { select: { id: true, name: true, code: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function listStudentApplications(organizationId: string | null, studentId: string) {
  const tenantId = requireOrganizationId(organizationId);
  return prisma.jobApplication.findMany({
    where: { organizationId: tenantId, studentId },
    select: {
      id: true,
      createdAt: true,
      status: true,
      applicantName: true,
      applicantEmail: true,
      contactNumber: true,
      coverNote: true,
      resumeOriginalName: true,
      resumeMimeType: true,
      jobOpening: {
        select: {
          id: true,
          title: true,
          company: true,
          description: true,
          externalUrl: true,
          postedAt: true,
          closesAt: true,
          category: true,
          jobType: true,
          workMode: true,
          location: true,
          qualifications: true,
          skills: true,
          experienceLevel: true,
          vacancies: true,
          salary: true,
          applicationInstructions: true,
          contactEmail: true,
          status: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function getStudentApplicationDetail(
  organizationId: string | null,
  studentId: string,
  applicationId: string,
) {
  const tenantId = requireOrganizationId(organizationId);
  const application = await prisma.jobApplication.findFirst({
    where: { id: applicationId, organizationId: tenantId, studentId },
    select: {
      id: true,
      createdAt: true,
      status: true,
      applicantName: true,
      applicantEmail: true,
      contactNumber: true,
      coverNote: true,
      resumeOriginalName: true,
      resumeMimeType: true,
      jobOpening: {
        select: {
          id: true,
          title: true,
          company: true,
          description: true,
          externalUrl: true,
          postedAt: true,
          closesAt: true,
          category: true,
          jobType: true,
          workMode: true,
          location: true,
          qualifications: true,
          skills: true,
          experienceLevel: true,
          vacancies: true,
          salary: true,
          applicationInstructions: true,
          contactEmail: true,
          status: true,
          organization: { select: { id: true, name: true, code: true } },
        },
      },
    },
  });
  if (!application) throw new HttpError(404, 'Application not found');
  return application;
}

export async function getStudentApplicationResume(
  organizationId: string | null,
  studentId: string,
  applicationId: string,
) {
  const tenantId = requireOrganizationId(organizationId);
  const application = await prisma.jobApplication.findFirst({
    where: { id: applicationId, organizationId: tenantId, studentId },
    select: { id: true, organizationId: true, resumeStorageKey: true, resumeOriginalName: true },
  });
  if (!application) throw new HttpError(404, 'Application resume not found');
  await prisma.auditLog.create({
    data: {
      organizationId: application.organizationId,
      actorId: studentId,
      action: 'STUDENT_APPLICATION_RESUME_ACCESSED',
      targetType: 'JobApplication',
      targetId: application.id,
      metadata: {},
    },
  });
  return { ...(await openResume(application.resumeStorageKey)), filename: application.resumeOriginalName };
}

export async function listTutorApplications(organizationId: string | null, tutorId: string) {
  const tenantId = requireOrganizationId(organizationId);
  return prisma.jobApplication.findMany({
    where: { organizationId: tenantId, studentId: tutorId },
    select: {
      id: true,
      createdAt: true,
      status: true,
      jobOpening: { select: { id: true, title: true, company: true } },
    },
    orderBy: { createdAt: 'desc' },
  });
}

export async function updateApplicationStatus(
  organizationId: string | null,
  actorId: string,
  applicationId: string,
  status: JobApplicationStatus,
  role: Role = Role.ORG_ADMIN,
) {
  const tenantId = role === Role.ORG_ADMIN ? requireOrganizationId(organizationId) : null;
  const application = await prisma.jobApplication.findFirst({
    where: {
      id: applicationId,
      ...(tenantId ? {
        organizationId: tenantId,
        jobOpening: { is: { OR: [{ organizationId: tenantId }, { organizationId: null }] } },
      } : {}),
    },
    select: { id: true, status: true, organizationId: true },
  });
  if (!application) throw new HttpError(404, 'Job application not found');
  return prisma.$transaction(async (tx) => {
    const updated = await tx.jobApplication.update({
      where: { id: application.id },
      data: { status },
      select: { id: true, status: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId: application.organizationId,
        actorId,
        action: 'JOB_APPLICATION_STATUS_UPDATED',
        targetType: 'JobApplication',
        targetId: application.id,
        metadata: { previousStatus: application.status, status },
      },
    });
    return updated;
  });
}

export async function getApplicationResume(
  organizationId: string | null,
  role: Role,
  actorId: string,
  applicationId: string,
) {
  const tenantId = role === Role.ORG_ADMIN ? requireOrganizationId(organizationId) : null;
  const application = await prisma.jobApplication.findFirst({
    where: {
      id: applicationId,
      ...(tenantId ? { organizationId: tenantId } : {}),
    },
    select: { id: true, organizationId: true, resumeStorageKey: true, resumeOriginalName: true },
  });
  if (!application) throw new HttpError(404, 'Application resume not found');
  await prisma.auditLog.create({
    data: {
      organizationId: application.organizationId,
      actorId,
      action: 'JOB_APPLICATION_RESUME_ACCESSED',
      targetType: 'JobApplication',
      targetId: application.id,
      metadata: {},
    },
  });
  return { ...(await openResume(application.resumeStorageKey)), filename: application.resumeOriginalName };
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export async function exportApplicationsCsv(organizationId: string | null, role: Role): Promise<string> {
  const applications = await listApplications(organizationId, role);
  const rows = [
    ['Applicant Name', 'Student ID', 'Email', 'Contact Number', 'Applied Job', 'Company', 'Organization', 'Applied Date', 'Status', 'Resume'],
    ...applications.map((application) => [
      application.applicantName,
      application.student.studentProfile?.studentId ?? application.student.id,
      application.applicantEmail,
      application.contactNumber,
      application.jobOpening.title,
      application.jobOpening.company,
      application.jobOpening.organization?.name ?? '',
      application.createdAt.toISOString(),
      application.status,
      application.resumeOriginalName,
    ]),
  ];
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
