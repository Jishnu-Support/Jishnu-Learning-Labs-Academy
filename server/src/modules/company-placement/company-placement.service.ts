import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { AccountStatus, OrganizationStatus, PlacementSelectionStatus, Role } from '@prisma/client';
import { prisma } from '../../config/prisma.js';
import { HttpError } from '../../utils/http-error.js';

export async function registerPublicCompany(input: {
  organizationCode?: string;
  name: string;
  address?: string;
  industry?: string;
  website?: string;
  contactName: string;
  contactEmail: string;
  contactPhone?: string;
  description?: string;
  experienceRequired?: string;
  certificateRequired?: boolean;
}) {
  const organization = input.organizationCode
    ? await prisma.organization.findFirst({
        where: { code: { equals: input.organizationCode, mode: 'insensitive' }, isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
        select: { id: true, name: true, code: true },
      })
    : await prisma.organization.findFirst({
        where: { isSystem: false, status: { in: [OrganizationStatus.ACTIVE, OrganizationStatus.APPROVED] } },
        orderBy: [{ isDefault: 'desc' }, { isPlatformOwner: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, name: true, code: true },
      });

  if (!organization) throw new HttpError(404, 'Organization not found');

  const combinedDescription = [
    input.address?.trim() ? `Address: ${input.address.trim()}` : '',
    input.description?.trim() ?? '',
  ].filter(Boolean).join('\n');

  const company = await prisma.companyPartner.create({
    data: {
      organizationId: organization.id,
      name: input.name,
      industry: input.industry?.trim() || null,
      website: input.website?.trim() || null,
      contactName: input.contactName,
      contactEmail: input.contactEmail.toLowerCase(),
      contactPhone: input.contactPhone?.trim() || null,
      description: combinedDescription,
      experienceRequired: input.experienceRequired?.trim() || null,
      certificateRequired: input.certificateRequired ?? true,
      status: OrganizationStatus.PENDING,
    },
  });

  return { company, organization };
}

export async function createCompanyPartner(
  organizationId: string,
  actorId: string,
  input: {
    name: string;
    industry?: string;
    website?: string;
    contactName: string;
    contactEmail: string;
    contactPhone?: string;
    description?: string;
    experienceRequired?: string;
    certificateRequired?: boolean;
  },
) {
  const company = await prisma.$transaction(async (tx) => {
    const created = await tx.companyPartner.create({
      data: {
        organizationId,
        name: input.name,
        industry: input.industry?.trim() || null,
        website: input.website?.trim() || null,
        contactName: input.contactName,
        contactEmail: input.contactEmail.toLowerCase(),
        contactPhone: input.contactPhone?.trim() || null,
        description: input.description?.trim() ?? '',
        experienceRequired: input.experienceRequired?.trim() || null,
        certificateRequired: input.certificateRequired ?? true,
        status: OrganizationStatus.ACTIVE,
      },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'COMPANY_PARTNER_CREATED',
        targetType: 'CompanyPartner',
        targetId: created.id,
        metadata: { name: created.name },
      },
    });
    return created;
  });

  return company;
}

export async function listCompanyPartners(organizationId: string) {
  return prisma.companyPartner.findMany({
    where: { organizationId },
    include: { _count: { select: { selections: true } } },
    orderBy: { createdAt: 'desc' },
  });
}

export async function updateCompanyPartnerStatus(
  organizationId: string,
  actorId: string,
  companyId: string,
  status: OrganizationStatus,
) {
  const existing = await prisma.companyPartner.findFirst({ where: { id: companyId, organizationId } });
  if (!existing) throw new HttpError(404, 'Company partner not found');

  return prisma.$transaction(async (tx) => {
    const updated = await tx.companyPartner.update({
      where: { id: companyId },
      data: { status },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'COMPANY_PARTNER_STATUS_UPDATED',
        targetType: 'CompanyPartner',
        targetId: companyId,
        metadata: { status },
      },
    });
    return updated;
  });
}

export async function listEligibleCandidates(organizationId: string) {
  const students = await prisma.user.findMany({
    where: { organizationId, role: Role.STUDENT, status: 'APPROVED', isActive: true },
    select: {
      id: true,
      name: true,
      email: true,
      studentProfile: {
        select: {
          studentId: true,
          learnerCategory: true,
          collegeName: true,
          registerNumber: true,
          passedOutYear: true,
        },
      },
      certificates: {
        select: { id: true, course: { select: { title: true, code: true } }, issuedAt: true },
      },
      enrollments: {
        where: { status: { in: ['ACTIVE', 'COMPLETED'] } },
        select: { status: true, course: { select: { title: true, code: true } } },
      },
    },
    orderBy: { name: 'asc' },
    take: 100,
  });

  return students;
}

export async function upsertPlacementSelection(
  organizationId: string,
  actorId: string,
  input: {
    companyId: string;
    studentId: string;
    roleTitle?: string;
    status: PlacementSelectionStatus;
    notes?: string;
  },
) {
  const [company, student] = await Promise.all([
    prisma.companyPartner.findFirst({ where: { id: input.companyId, organizationId } }),
    prisma.user.findFirst({ where: { id: input.studentId, organizationId, role: Role.STUDENT } }),
  ]);
  if (!company) throw new HttpError(404, 'Company partner not found');
  if (!student) throw new HttpError(404, 'Student not found');

  return prisma.$transaction(async (tx) => {
    const selection = await tx.companyPlacementSelection.upsert({
      where: {
        organizationId_companyId_studentId: {
          organizationId,
          companyId: input.companyId,
          studentId: input.studentId,
        },
      },
      create: {
        organizationId,
        companyId: input.companyId,
        studentId: input.studentId,
        roleTitle: input.roleTitle?.trim() || null,
        status: input.status,
        notes: input.notes?.trim() || null,
        selectedById: actorId,
      },
      update: {
        roleTitle: input.roleTitle?.trim() || null,
        status: input.status,
        notes: input.notes?.trim() || null,
        selectedById: actorId,
      },
      include: {
        company: { select: { id: true, name: true, industry: true } },
        student: { select: { id: true, name: true, email: true } },
      },
    });

    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'PLACEMENT_SELECTION_UPDATED',
        targetType: 'CompanyPlacementSelection',
        targetId: selection.id,
        metadata: { companyId: input.companyId, studentId: input.studentId, status: input.status },
      },
    });

    return selection;
  });
}

export async function listPlacementSelections(organizationId: string, companyId?: string) {
  return prisma.companyPlacementSelection.findMany({
    where: {
      organizationId,
      ...(companyId ? { companyId } : {}),
    },
    include: {
      company: { select: { id: true, name: true, industry: true } },
      student: {
        select: {
          id: true,
          name: true,
          email: true,
          studentProfile: { select: { studentId: true, learnerCategory: true } },
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });
}

export async function listStudentPlacements(organizationId: string, studentId: string) {
  return prisma.companyPlacementSelection.findMany({
    where: { organizationId, studentId },
    include: {
      company: { select: { id: true, name: true, industry: true, website: true } },
    },
    orderBy: { updatedAt: 'desc' },
  });
}

export async function createCompanyPartnerLogin(organizationId: string, actorId: string, companyId: string) {
  const company = await prisma.companyPartner.findFirst({
    where: { id: companyId, organizationId },
  });
  if (!company) throw new HttpError(404, 'Company partner not found');

  const email = company.contactEmail.toLowerCase();
  const existing = await prisma.user.findFirst({
    where: { organizationId, email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });
  if (existing) throw new HttpError(409, 'A login account with this company contact email already exists');

  const temporaryPassword = `Jll!${crypto.randomBytes(8).toString('base64url')}9a`;
  const passwordHash = await bcrypt.hash(temporaryPassword, 12);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        organizationId,
        companyPartnerId: company.id,
        role: Role.COMPANY_PARTNER,
        name: company.contactName,
        email,
        phone: company.contactPhone,
        passwordHash,
        status: AccountStatus.APPROVED,
        isActive: true,
        mustChangePassword: true,
        approvedById: actorId,
        approvedAt: new Date(),
      },
      select: { id: true, name: true, email: true, role: true, companyPartnerId: true },
    });

    await tx.auditLog.create({
      data: {
        organizationId,
        actorId,
        action: 'COMPANY_PARTNER_LOGIN_CREATED',
        targetType: 'User',
        targetId: created.id,
        metadata: { companyId: company.id, email },
      },
    });
    return created;
  });

  return { user, company, temporaryPassword };
}

export async function getCompanyPartnerScope(organizationId: string, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, role: Role.COMPANY_PARTNER },
    select: { companyPartnerId: true },
  });
  if (!user?.companyPartnerId) throw new HttpError(403, 'Company partner profile not linked');
  return user.companyPartnerId;
}
