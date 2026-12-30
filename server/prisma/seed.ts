import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import { AccountStatus, AssessmentKind, AssessmentStatus, AssessmentUnlockMode, CourseStatus, EnrollmentStatus, FinalReviewUnlockMode, LearnerCategory, LibraryKind, OrganizationStatus, PaymentProviderKind, PaymentStatus, PracticeSessionStatus, Prisma, PrismaClient, QuestionDifficulty, QuestionType, Role, StudentStatus, SubscriptionPeriod, SubscriptionStatus, type User } from '@prisma/client';
import { localDiskStorage } from '../src/modules/notes/storage.service.js';
import { encryptStudentIdentifier } from '../src/modules/students/student-identifiers.crypto.js';
import { createSamplePdf } from './library-sample.js';
import { legacyCourseCode } from './legacy-course-code.js';

const prisma = new PrismaClient();
const developmentPassword = process.env.SEED_PASSWORD ?? 'JishnuDevOnly!2026';
const superAdminEmail = process.env.SUPER_ADMIN_EMAIL ?? 'admin@jishnu.local';
const superAdminUsername = process.env.SUPER_ADMIN_USERNAME ?? 'JIT_Admin';
const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD || developmentPassword;

function studentStatus(status: AccountStatus): StudentStatus {
  switch (status) {
    case AccountStatus.PENDING_PAYMENT: return StudentStatus.PENDING;
    case AccountStatus.PENDING: return StudentStatus.PENDING;
    case AccountStatus.APPROVED: return StudentStatus.APPROVED;
    case AccountStatus.REJECTED: return StudentStatus.REJECTED;
    case AccountStatus.SUSPENDED: return StudentStatus.SUSPENDED;
  }
}

async function ensureSeedAudit(
  database: PrismaClient,
  organizationId: string | null,
  action: string,
  targetType: string,
  targetId: string,
  metadata: object,
) {
  const existing = await database.auditLog.findFirst({
    where: { organizationId, action, targetType, targetId },
    select: { id: true },
  });
  if (!existing) {
    await database.auditLog.create({
      data: { organizationId, action, targetType, targetId, metadata: { ...metadata, source: 'development-seed' } },
    });
  }
}

async function seedOrganization(input: {
  name: string;
  code: string | null;
  headName: string;
  email: string;
  status: OrganizationStatus;
  pendingAdminPasswordHash?: string | null;
}) {
  const existing = await prisma.organization.findUnique({ where: { email: input.email } });
  const organization = existing ?? await prisma.organization.create({
    data: {
      name: input.name,
      code: input.code,
      headName: input.headName,
      contactNumber: '+15555550100',
      email: input.email,
      address: '100 Learning Way',
      city: 'Learning City',
      state: 'CA',
      country: 'United States',
      status: input.status,
      pendingAdminPasswordHash: input.pendingAdminPasswordHash ?? null,
    },
  });
  await ensureSeedAudit(prisma, organization.id, 'ORGANIZATION_REGISTERED', 'Organization', organization.id, { status: input.status });
  return organization;
}

async function seedSystemOrganization() {
  const existing = await prisma.organization.findUnique({ where: { code: 'SELF' } });
  if (existing && !existing.isSystem) {
    throw new Error('Organization code SELF is already assigned to a non-system organization');
  }
  if (existing) {
    return prisma.organization.update({
      where: { id: existing.id },
      data: { name: 'Independent', isSystem: true, isPlatformOwner: false, status: OrganizationStatus.ACTIVE },
    });
  }
  return prisma.organization.create({
    data: {
      id: 'self-system-organization',
      name: 'Independent',
      code: 'SELF',
      description: 'System tenant for independent learners and Tutors.',
      profileCompleted: true,
      headName: 'Independent',
      contactNumber: 'Not provided',
      email: 'self@jishnu.invalid',
      address: 'Not provided',
      city: 'Not provided',
      state: 'Not provided',
      country: 'Not provided',
      status: OrganizationStatus.ACTIVE,
      isSystem: true,
      isPlatformOwner: false,
    },
  });
}

async function seedUser(input: {
  organizationId: string | null;
  username?: string;
  email: string;
  name: string;
  role: Role;
  status: AccountStatus;
  passwordHash: string;
  phone?: string;
  legacyEmail?: string;
  syncPassword?: boolean;
}) {
  const existingByEmail = input.organizationId
    ? await prisma.user.findUnique({
      where: { organizationId_email: { organizationId: input.organizationId, email: input.email } },
    })
    : await prisma.user.findFirst({ where: { organizationId: null, email: input.email } });
  const existing = existingByEmail ?? (input.legacyEmail && input.organizationId
    ? await prisma.user.findUnique({
      where: { organizationId_email: { organizationId: input.organizationId, email: input.legacyEmail } },
    })
    : null);
  if (existing) {
    if (existing.role !== input.role) {
      throw new Error(`Seed account ${input.email} already exists with role ${existing.role}, expected ${input.role}`);
    }
    if (existing.email === input.email && existing.name === input.name &&
      existing.username === (input.username ?? existing.username) &&
      existing.status === input.status && existing.isActive && !input.syncPassword) return existing;
    return prisma.user.update({
      where: { id: existing.id },
      data: {
        email: input.email,
        ...(input.username !== undefined ? { username: input.username } : {}),
        name: input.name,
        status: input.status,
        isActive: true,
        rejectionReason: null,
        approvedAt: input.status === AccountStatus.APPROVED ? (existing.approvedAt ?? new Date()) : existing.approvedAt,
        ...(input.syncPassword ? { passwordHash: input.passwordHash } : {}),
      },
    });
  }

  const user = await prisma.user.create({
    data: {
      organizationId: input.organizationId,
      username: input.username,
      email: input.email,
      name: input.name,
      role: input.role,
      status: input.status,
      rejectionReason: null,
      mustChangePassword: false,
      approvedById: null,
      approvedAt: input.status === AccountStatus.APPROVED ? new Date() : null,
      passwordHash: input.passwordHash,
      phone: input.phone,
      isActive: true,
    },
  });
  await ensureSeedAudit(prisma, input.organizationId, 'ACCOUNT_CREATED', 'User', user.id, { role: input.role });
  return user;
}

async function seedTutor(
  organizationId: string,
  passwordHash: string,
  email: string,
  tutorId: string,
  name: string,
  status: AccountStatus,
  legacyEmail?: string,
) {
  const user = await seedUser({ organizationId, email, name, role: Role.TUTOR, status, passwordHash, legacyEmail });
  const tutorProfile = await prisma.tutorProfile.findUnique({ where: { userId: user.id } });
  if (!tutorProfile) {
    const conflictingProfile = await prisma.tutorProfile.findUnique({
      where: { organizationId_tutorId: { organizationId, tutorId } },
    });
    if (conflictingProfile) {
      throw new Error(`Seed tutor ID ${tutorId} already belongs to another user`);
    }
    await prisma.tutorProfile.create({
      data: { organizationId, userId: user.id, tutorId, joiningDate: new Date('2026-01-15T00:00:00.000Z') },
    });
  }
  const approval = await prisma.accountApproval.findUnique({ where: { userId: user.id } });
  if (!approval) {
    await prisma.accountApproval.create({
      data: {
      organizationId,
      userId: user.id,
      status: studentStatus(user.status),
      approvedAt: user.status === AccountStatus.APPROVED ? user.approvedAt : null,
      },
    });
  }
  return user;
}

async function seedStudent(
  organizationId: string,
  passwordHash: string,
  input: {
    studentId: string; email: string; name: string; status: AccountStatus; learnerCategory?: LearnerCategory;
    demoProfile?: { aadhaar: string; apaarId: string; educationYear: string; course: string };
  },
) {
  const user = await seedUser({
    organizationId,
    email: input.email,
    name: input.name,
    role: Role.STUDENT,
    status: input.status,
    passwordHash,
    phone: '+15555550101',
  });
  const profile = await prisma.studentProfile.findUnique({ where: { userId: user.id } });
  const demoProfileData = input.demoProfile ? {
    fatherName: 'Demo Father',
    motherName: 'Demo Mother',
    currentEducation: 'Demo learner profile',
    educationLevel: input.learnerCategory === LearnerCategory.SCHOOL ? 'SCHOOL' : 'UG',
    educationYear: input.demoProfile.educationYear,
    currentCourse: input.demoProfile.course,
    institutionName: 'Demo Learning Institute',
    aadhaarEncrypted: encryptStudentIdentifier(input.demoProfile.aadhaar),
    aadhaarLast4: input.demoProfile.aadhaar.slice(-4),
    apaarIdEncrypted: encryptStudentIdentifier(input.demoProfile.apaarId),
    apaarIdLast4: input.demoProfile.apaarId.slice(-4),
    piiConsentAt: new Date('2026-01-01T00:00:00.000Z'),
    isDemoIdentityData: true,
  } : {};
  if (!profile) {
    const conflictingProfile = await prisma.studentProfile.findUnique({
      where: { organizationId_studentId: { organizationId, studentId: input.studentId } },
    });
    if (conflictingProfile) {
      throw new Error(`Seed student ID ${input.studentId} already belongs to another user`);
    }
    await prisma.studentProfile.create({
      data: {
        organizationId,
        userId: user.id,
        studentId: input.studentId,
        learnerCategory: input.learnerCategory ?? LearnerCategory.PROFESSIONAL,
        ...demoProfileData,
        status: studentStatus(user.status),
        rejectionReason: user.status === AccountStatus.REJECTED ? 'Please contact your Tutor.' : null,
        approvedAt: user.status === AccountStatus.APPROVED ? user.approvedAt : null,
      },
    });
  } else if (input.demoProfile && !profile.isDemoIdentityData
    && !profile.fatherName && !profile.motherName && !profile.currentEducation && !profile.educationLevel
    && !profile.educationYear && !profile.currentCourse && !profile.institutionName
    && !profile.aadhaarEncrypted && !profile.apaarIdEncrypted) {
    await prisma.studentProfile.updateMany({
      where: {
        id: profile.id,
        fatherName: null,
        motherName: null,
        currentEducation: null,
        educationLevel: null,
        educationYear: null,
        currentCourse: null,
        institutionName: null,
        aadhaarEncrypted: null,
        apaarIdEncrypted: null,
        isDemoIdentityData: false,
      },
      data: demoProfileData,
    });
  }
  if (profile && !profile.learnerCategory) {
    await prisma.studentProfile.updateMany({
      where: { id: profile.id, learnerCategory: null },
      data: { learnerCategory: input.learnerCategory ?? LearnerCategory.PROFESSIONAL },
    });
  }
  return user;
}

async function seedSampleContent(organizationId: string, authorId: string, code: string, name: string) {
  const title = `${name} welcome notes`;
  const existingNote = await prisma.note.findFirst({ where: { organizationId, title } });
  if (!existingNote) {
    await prisma.note.create({
      data: { organizationId, authorId, title, subject: 'Getting started', description: 'A sample note for this organization.', published: true },
    });
  }

  const roomName = `${code}-sample-session`;
  const existingSession = await prisma.expertSession.findUnique({ where: { roomName } });
  const sessionData = {
    organizationId,
    hostId: authorId,
    title: `${name} welcome session`,
    description: 'Seeded sample expert session.',
    startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    durationMinutes: 45,
    audienceType: 'ALL',
  };
  if (!existingSession) {
    await prisma.expertSession.create({ data: { ...sessionData, roomName } });
  }
}

async function seedAuthoredNotes(
  organizationId: string,
  organizationName: string,
  authors: Array<{ user: User; label: string }>,
) {
  for (const author of authors) {
    for (const published of [true, false]) {
      const state = published ? 'published' : 'draft';
      const title = `${organizationName} ${author.label} ${state} sample note`;
      const data = {
        organizationId,
        authorId: author.user.id,
        title,
        subject: 'Getting started',
        description: `A ${state} note authored by the ${author.label} for development testing.`,
        published,
      };
      const existing = await prisma.note.findFirst({ where: { organizationId, title } });
      if (!existing) {
        const note = await prisma.note.create({ data });
        await ensureSeedAudit(prisma, organizationId, 'NOTE_CREATED', 'Note', note.id, { published, authorRole: author.label });
      }
    }
  }
}

async function seedTenant(
  organization: { id: string; name: string; code: string },
  passwordHash: string,
  input: {
    adminEmail: string;
    tutors: Array<{ email: string; tutorId: string; name: string; status: AccountStatus; legacyEmail?: string }>;
    students: Array<{
      studentId: string; email: string; name: string; status: AccountStatus; learnerCategory?: LearnerCategory;
      demoProfile?: { aadhaar: string; apaarId: string; educationYear: string; course: string };
    }>;
  },
) {
  const admin = await seedUser({
    organizationId: organization.id,
    email: input.adminEmail,
    name: `${organization.name} Admin`,
    role: Role.ORG_ADMIN,
    status: AccountStatus.APPROVED,
    passwordHash,
    phone: '+15555550100',
  });
  const tutors: User[] = [];
  for (const tutor of input.tutors) {
    tutors.push(await seedTutor(organization.id, passwordHash, tutor.email, tutor.tutorId, tutor.name, tutor.status, tutor.legacyEmail));
  }
  const students = [];
  for (const student of input.students) students.push(await seedStudent(organization.id, passwordHash, student));
  const batch = await prisma.batch.upsert({
    where: { organizationId_name: { organizationId: organization.id, name: 'Foundations' } },
    update: {},
    create: { organizationId: organization.id, name: 'Foundations' },
  });
  await prisma.batchInstructor.createMany({
    data: tutors.filter((user) => user.status === AccountStatus.APPROVED).map((user) => ({
      organizationId: organization.id,
      batchId: batch.id,
      instructorId: user.id,
    })),
    skipDuplicates: true,
  });
  await prisma.batchStudent.createMany({
    data: students.filter((user) => user.status === AccountStatus.APPROVED).map((user) => ({
      organizationId: organization.id,
      batchId: batch.id,
      studentId: user.id,
    })),
    skipDuplicates: true,
  });
  const approvedTutors = tutors.filter((tutor) => tutor.status === AccountStatus.APPROVED);
  const host = approvedTutors[0];
  const sampleTutor = approvedTutors[1] ?? host;
  if (!host || !sampleTutor) throw new Error(`Seed data for ${organization.name} needs an approved Tutor account`);
  await seedSampleContent(organization.id, host.id, organization.code, organization.name);
  await seedAuthoredNotes(organization.id, organization.name, [
    { user: admin, label: 'Org Admin' },
    { user: host, label: 'Tutor' },
    { user: sampleTutor, label: 'Tutor' },
  ]);
  return { admin, tutors, students };
}

const courseFixtures = [
  {
    code: 'SAP101', title: 'SAP', category: 'IT / Software', plannedHours: 40,
    description: 'Learn core SAP ERP navigation and practical module workflows.',
    topics: [
      ['Introduction to SAP and Navigation', 4], ['SAP FI Basics', 10], ['SAP MM Basics', 10], ['SAP SD Basics', 10], ['Reports and Practice', 6],
    ],
  },
  {
    code: 'ENG101', title: 'English', category: 'Languages', plannedHours: 30,
    description: 'Build practical English grammar, reading, writing, and speaking skills.',
    topics: [
      ['Grammar Basics', 8], ['Vocabulary Building', 6], ['Reading Comprehension', 6], ['Writing Skills', 6], ['Speaking Practice', 4],
    ],
  },
  {
    code: 'TAM101', title: 'Tamil', category: 'Languages', plannedHours: 30,
    description: 'Develop Tamil reading, grammar, poetry, prose, and writing skills.',
    topics: [
      ['Letters and Reading', 6], ['Grammar (இலக்கணம்)', 8], ['Poetry (செய்யுள்)', 6], ['Prose (உரைநடை)', 6], ['Writing Practice', 4],
    ],
  },
  {
    code: 'MAT101', title: 'Maths', category: 'Mathematics', plannedHours: 40,
    description: 'Practice essential number, algebra, geometry, measurement, and data concepts.',
    topics: [
      ['Number System', 8], ['Algebra', 10], ['Geometry', 10], ['Mensuration', 6], ['Statistics and Data Handling', 6],
    ],
  },
  {
    code: 'SOC101', title: 'Social', category: 'Social Science', plannedHours: 30,
    description: 'Explore history, geography, civics, economics, and map skills.',
    topics: [
      ['History', 8], ['Geography', 8], ['Civics', 6], ['Economics Basics', 4], ['Map Skills', 4],
    ],
  },
  {
    code: 'SCI101', title: 'Science', category: 'Science', plannedHours: 40,
    description: 'Introduce core physics, chemistry, biology, environmental, and practical science.',
    topics: [
      ['Physics Basics', 10], ['Chemistry Basics', 10], ['Biology Basics', 10], ['Environmental Science', 6], ['Practical Experiments', 4],
    ],
  },
  {
    code: 'PY101', title: 'Python', category: 'Programming', plannedHours: 40,
    description: 'Learn Python syntax, core data types, functions, object-oriented programming, and build a mini project.',
    topics: [
      ['Python Basics and Syntax', 6], ['Data Types and Control Flow', 8], ['Functions and Modules', 8],
      ['Object-Oriented Programming', 8], ['File Handling and Libraries', 6], ['Mini Project', 4],
    ],
  },
  {
    code: 'CPP101', title: 'C++', category: 'Programming', plannedHours: 45,
    description: 'Practice C++ fundamentals, memory, object-oriented programming, the STL, and a project.',
    topics: [
      ['Basics and Input/Output', 6], ['Control Structures and Functions', 8], ['Pointers and Memory', 8],
      ['Object-Oriented Programming', 10], ['STL', 8], ['Practice Project', 5],
    ],
  },
  {
    code: 'JAV101', title: 'Java', category: 'Programming', plannedHours: 45,
    description: 'Build Java skills across the JVM, object-oriented design, collections, exceptions, and concurrency.',
    topics: [
      ['Java Basics and the JVM', 6], ['OOP Concepts', 10], ['Collections', 8],
      ['Exception Handling and I/O', 7], ['Multithreading Introduction', 6], ['Mini Project', 8],
    ],
  },
  {
    code: 'JS101', title: 'JavaScript', category: 'Web Development', plannedHours: 40,
    description: 'Learn JavaScript fundamentals, browser events, asynchronous code, modern syntax, and build a project.',
    topics: [
      ['JavaScript Fundamentals', 8], ['Functions and Scope', 6], ['DOM and Events', 8],
      ['Async JavaScript and Fetch', 8], ['ES6+ Features', 6], ['Mini Project', 4],
    ],
  },
  {
    code: 'HTML101', title: 'HTML', category: 'Web Development', plannedHours: 20,
    description: 'Create accessible web documents using semantic elements, forms, tables, media, and links.',
    topics: [
      ['Structure and Tags', 4], ['Forms and Tables', 4], ['Semantic HTML', 4],
      ['Media and Links', 4], ['Accessibility and Best Practices', 4],
    ],
  },
  {
    code: 'CSS101', title: 'CSS', category: 'Web Development', plannedHours: 25,
    description: 'Style responsive interfaces with the box model, Flexbox, Grid, and accessible motion.',
    topics: [
      ['Selectors and the Box Model', 5], ['Flexbox Layout', 6], ['Grid Layout', 5],
      ['Responsive Design', 5], ['Animations and Best Practices', 4],
    ],
  },
  {
    code: 'REG-FSD', title: 'Full Stack Web Development', category: 'Web Development', plannedHours: 120,
    registrationMonthlyFee: 1200,
    description: 'Build responsive web applications with modern frontend, backend, and database technologies.',
    topics: [
      ['Web Fundamentals and Git', 16], ['Frontend Development', 28], ['Backend APIs', 28],
      ['Databases and Data Modeling', 20], ['Application Security and Testing', 16], ['Capstone Project', 12],
    ],
  },
  {
    code: 'REG-PY', title: 'Python Programming', category: 'Programming', plannedHours: 60,
    registrationMonthlyFee: 900,
    description: 'Learn Python programming fundamentals, data structures, automation, and application development.',
    topics: [
      ['Python Syntax and Data Types', 12], ['Control Flow and Functions', 12], ['Collections and Modules', 12],
      ['Files and Exceptions', 10], ['Object-Oriented Programming', 8], ['Practice Project', 6],
    ],
  },
  {
    code: 'REG-JAVA', title: 'Java Development', category: 'Programming', plannedHours: 70,
    registrationMonthlyFee: 1000,
    description: 'Develop Java applications using object-oriented programming, collections, APIs, and testing.',
    topics: [
      ['Java Language Fundamentals', 14], ['Object-Oriented Design', 14], ['Collections and Exceptions', 14],
      ['Persistence and APIs', 12], ['Testing and Debugging', 8], ['Practice Project', 8],
    ],
  },
  {
    code: 'REG-UIUX', title: 'UI/UX Design', category: 'Design', plannedHours: 50,
    registrationMonthlyFee: 850,
    description: 'Create user-centered interfaces through research, information architecture, prototyping, and testing.',
    topics: [
      ['Design Principles and Accessibility', 10], ['User Research', 10], ['Information Architecture', 8],
      ['Wireframes and Prototypes', 10], ['Visual Design Systems', 6], ['Usability Testing', 6],
    ],
  },
  {
    code: 'REG-DATA', title: 'Data Analytics', category: 'Data Science', plannedHours: 65,
    registrationMonthlyFee: 1100,
    description: 'Analyze and communicate data insights using spreadsheets, SQL, statistics, and visualization.',
    topics: [
      ['Data Literacy and Spreadsheets', 12], ['Data Cleaning', 10], ['SQL Fundamentals', 12],
      ['Statistics for Analysis', 10], ['Data Visualization', 10], ['Analytics Project', 11],
    ],
  },
  {
    code: 'REG-QA', title: 'Software Testing', category: 'Software Testing', plannedHours: 45,
    registrationMonthlyFee: 750,
    description: 'Practice software quality assurance, test design, defect reporting, and automation fundamentals.',
    topics: [
      ['Testing Fundamentals', 8], ['Test Cases and Coverage', 10], ['Defect Lifecycle', 7],
      ['API and Integration Testing', 8], ['Automation Fundamentals', 7], ['Test Project', 5],
    ],
  },
  {
    code: 'REG-MKT', title: 'Digital Marketing', category: 'Marketing', plannedHours: 45,
    registrationMonthlyFee: 800,
    description: 'Explore digital marketing strategy, search, content, social media, and campaign measurement.',
    topics: [
      ['Digital Marketing Foundations', 7], ['Search Engine Optimization', 8], ['Content and Social Media', 10],
      ['Email and Campaign Planning', 7], ['Analytics and Measurement', 8], ['Campaign Project', 5],
    ],
  },
] as const;

const courseFixtureCategories = {
  SAP101: LearnerCategory.PROFESSIONAL,
  ENG101: LearnerCategory.COLLEGE,
  TAM101: LearnerCategory.COLLEGE,
  MAT101: LearnerCategory.COLLEGE,
  SOC101: LearnerCategory.COLLEGE,
  SCI101: LearnerCategory.COLLEGE,
  PY101: LearnerCategory.COLLEGE,
  CPP101: LearnerCategory.COLLEGE,
  JAV101: LearnerCategory.COLLEGE,
  JS101: LearnerCategory.COLLEGE,
  HTML101: LearnerCategory.COLLEGE,
  CSS101: LearnerCategory.COLLEGE,
  'REG-FSD': LearnerCategory.PROFESSIONAL,
  'REG-PY': LearnerCategory.PROFESSIONAL,
  'REG-JAVA': LearnerCategory.PROFESSIONAL,
  'REG-UIUX': LearnerCategory.PROFESSIONAL,
  'REG-DATA': LearnerCategory.PROFESSIONAL,
  'REG-QA': LearnerCategory.PROFESSIONAL,
  'REG-MKT': LearnerCategory.PROFESSIONAL,
} satisfies Record<(typeof courseFixtures)[number]['code'], LearnerCategory>;

function eligibleCategoriesFor(learnerCategory: LearnerCategory): LearnerCategory[] {
  return learnerCategory === LearnerCategory.SCHOOL
    ? [LearnerCategory.SCHOOL]
    : [LearnerCategory.COLLEGE, LearnerCategory.PROFESSIONAL];
}

const schoolSubjectFixtures = [
  { code: 'SCH-TAM', title: 'Tamil', category: 'Languages', plannedHours: 30, description: 'School-level Tamil language, grammar, reading, and writing.' },
  { code: 'SCH-ENG', title: 'English', category: 'Languages', plannedHours: 30, description: 'School-level English grammar, reading, writing, and communication.' },
  { code: 'SCH-MATH', title: 'Maths', category: 'Mathematics', plannedHours: 40, description: 'School-level arithmetic, algebra, geometry, and data handling.' },
  { code: 'SCH-SOC', title: 'Social', category: 'Social Science', plannedHours: 30, description: 'School-level history, geography, civics, and social studies.' },
  { code: 'SCH-SCI', title: 'Science', category: 'Science', plannedHours: 40, description: 'School-level scientific principles and practical learning.' },
  { code: 'SCH-BIO', title: 'Biology', category: 'Science', plannedHours: 40, description: 'School-level life science, organisms, and ecology.' },
  { code: 'SCH-PHY', title: 'Physics', category: 'Science', plannedHours: 40, description: 'School-level motion, energy, matter, and electricity.' },
  { code: 'SCH-CHEM', title: 'Chemistry', category: 'Science', plannedHours: 40, description: 'School-level matter, reactions, and laboratory concepts.' },
  { code: 'SCH-COM', title: 'Commerce', category: 'Commerce', plannedHours: 35, description: 'School-level commerce, trade, and business fundamentals.' },
  { code: 'SCH-ACC', title: 'Accountancy', category: 'Commerce', plannedHours: 40, description: 'School-level bookkeeping and financial statement fundamentals.' },
  { code: 'SCH-ECO', title: 'Economics', category: 'Commerce', plannedHours: 35, description: 'School-level economic concepts, markets, and resource allocation.' },
  { code: 'SCH-CA', title: 'Computer Application', category: 'Computer Science', plannedHours: 35, description: 'School-level computer applications and digital skills.' },
  { code: 'SCH-CS', title: 'Computer Science', category: 'Computer Science', plannedHours: 40, description: 'School-level computing, programming, and problem solving.' },
  { code: 'SCH-HIST', title: 'History', category: 'Social Science', plannedHours: 30, description: 'School-level historical events, periods, and source analysis.' },
] as const;

type SeedQuestion = {
  type: QuestionType;
  prompt: string;
  options: Prisma.InputJsonValue | null;
  answer: Prisma.InputJsonValue;
  explanation: string;
};

function seedQuestion(
  type: QuestionType,
  prompt: string,
  options: Prisma.InputJsonValue | null,
  answer: Prisma.InputJsonValue,
  explanation: string,
): SeedQuestion {
  return { type, prompt, options, answer, explanation };
}

const practiceExamples: Record<string, SeedQuestion[]> = {
  SAP101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'Which SAP module primarily supports financial accounting?', ['FI', 'MM', 'SD', 'HTML'], 'FI', 'FI is SAP Financial Accounting.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which are standard SAP business modules?', ['FI', 'MM', 'SD', 'HTML'], ['FI', 'MM', 'SD'], 'FI, MM, and SD are standard SAP modules.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'SAP FI supports financial accounting processes.', ['True', 'False'], 'True', 'FI is the Financial Accounting module.'),
    seedQuestion(QuestionType.MATCH, 'Match each SAP module with its business area.', [{ left: 'FI', right: 'Financial Accounting' }, { left: 'MM', right: 'Materials Management' }, { left: 'SD', right: 'Sales and Distribution' }], { FI: 'Financial Accounting', MM: 'Materials Management', SD: 'Sales and Distribution' }, 'These are the standard module names.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'The SAP module for materials procurement is _____.', null, 'MM', 'MM stands for Materials Management.'),
  ],
  ENG101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'Choose the grammatically correct sentence.', ['She goes to school every day.', 'She go to school every day.', 'She going school every day.', 'She gone to school every day.'], 'She goes to school every day.', 'Use goes with the third-person singular subject she.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which words are nouns?', ['teacher', 'quickly', 'library', 'blue'], ['teacher', 'library'], 'A teacher and a library name a person and a place.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'An adjective can describe a noun.', ['True', 'False'], 'True', 'Adjectives describe qualities of nouns.'),
    seedQuestion(QuestionType.MATCH, 'Match each part of speech with its role.', [{ left: 'Noun', right: 'Names a person, place, or thing' }, { left: 'Verb', right: 'Expresses an action' }, { left: 'Adjective', right: 'Describes a noun' }], { Noun: 'Names a person, place, or thing', Verb: 'Expresses an action', Adjective: 'Describes a noun' }, 'These are basic grammar roles.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'She _____ her homework every evening.', null, 'does', 'Does is the correct present-tense form.'),
  ],
  TAM101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'Which Tamil word is a வினைச்சொல் (verb)?', ['மரம்', 'ஓடுதல்', 'அழகு', 'பள்ளி'], 'ஓடுதல்', 'ஓடுதல் describes an action.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Select the Tamil உயிரெழுத்துக்கள் (vowels).', ['அ', 'ஆ', 'இ', 'க'], ['அ', 'ஆ', 'இ'], 'அ, ஆ, and இ are vowels; க is a consonant.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'வினைச்சொல் ஒரு செயலைக் குறிக்கும்.', ['True', 'False'], 'True', 'A verb names or expresses an action.'),
    seedQuestion(QuestionType.MATCH, 'Match each Tamil grammar term with its meaning.', [{ left: 'பெயர்ச்சொல்', right: 'பெயர்' }, { left: 'வினைச்சொல்', right: 'செயல்' }, { left: 'உரிச்சொல்', right: 'பண்பு' }], { பெயர்ச்சொல்: 'பெயர்', வினைச்சொல்: 'செயல்', உரிச்சொல்: 'பண்பு' }, 'These terms describe nouns, actions, and qualities.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'அவன் பள்ளிக்குச் _____.', null, 'சென்றான்', 'சென்றான் completes the sentence in past tense.'),
  ],
  MAT101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'What is 7 × 8?', ['54', '56', '64', '78'], '56', 'Seven groups of eight equal 56.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which numbers are factors of 12?', ['2', '3', '5', '6'], ['2', '3', '6'], '12 is divisible by 2, 3, and 6.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'The interior angles of a triangle add up to 180 degrees.', ['True', 'False'], 'True', 'This is the triangle angle-sum property.'),
    seedQuestion(QuestionType.MATCH, 'Match each calculation with its answer.', [{ left: '2²', right: '4' }, { left: 'Perimeter of a square with side 4', right: '16' }, { left: 'Area of a triangle with base 8 and height 3', right: '12' }], { '2²': '4', 'Perimeter of a square with side 4': '16', 'Area of a triangle with base 8 and height 3': '12' }, 'Apply the square, perimeter, and triangle-area formulas.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, '15 + _____ = 23.', null, '8', '23 minus 15 equals 8.'),
  ],
  SOC101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'What is the capital of India?', ['Mumbai', 'New Delhi', 'Chennai', 'Kolkata'], 'New Delhi', 'New Delhi is the national capital.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which are branches of the Indian government?', ['Legislature', 'Executive', 'Judiciary', 'Monarchy'], ['Legislature', 'Executive', 'Judiciary'], 'India has legislative, executive, and judicial branches.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'The Equator divides Earth into the Northern and Southern Hemispheres.', ['True', 'False'], 'True', 'The Equator is at zero degrees latitude.'),
    seedQuestion(QuestionType.MATCH, 'Match each civics or geography term with its purpose.', [{ left: 'Map', right: 'Shows locations' }, { left: 'Constitution', right: 'Defines governing principles' }, { left: 'Parliament', right: 'Makes laws' }], { Map: 'Shows locations', Constitution: 'Defines governing principles', Parliament: 'Makes laws' }, 'These are common geography and civics references.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'A person who studies the past using evidence is a _____.', null, 'historian', 'Historians study and interpret evidence about the past.'),
  ],
  SCI101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'What is the chemical formula for water?', ['CO₂', 'H₂O', 'O₂', 'NaCl'], 'H₂O', 'A water molecule contains two hydrogen atoms and one oxygen atom.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which are common states of matter?', ['Solid', 'Liquid', 'Gas', 'Shadow'], ['Solid', 'Liquid', 'Gas'], 'Solid, liquid, and gas are common states of matter.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'Green plants can make food through photosynthesis.', ['True', 'False'], 'True', 'Photosynthesis uses light energy to make sugars.'),
    seedQuestion(QuestionType.MATCH, 'Match each body part with a basic function.', [{ left: 'Roots', right: 'Absorb water from soil' }, { left: 'Leaves', right: 'Make food using light' }, { left: 'Heart', right: 'Pumps blood' }], { Roots: 'Absorb water from soil', Leaves: 'Make food using light', Heart: 'Pumps blood' }, 'Each part has a distinct biological function.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'The force that pulls objects toward Earth is _____.', null, 'gravity', 'Gravity attracts objects with mass.'),
  ],
  PY101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'What does len([1, 2, 3]) return in Python?', ['2', '3', '4', 'An error'], '3', 'The list contains three items.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which are mutable Python collection types?', ['list', 'dict', 'set', 'tuple'], ['list', 'dict', 'set'], 'Lists, dictionaries, and sets are mutable; tuples are immutable.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'Python variable names are case-sensitive.', ['True', 'False'], 'True', 'Name and name are distinct identifiers in Python.'),
    seedQuestion(QuestionType.MATCH, 'Match each Python keyword with its purpose.', [{ left: 'def', right: 'Defines a function' }, { left: 'import', right: 'Loads a module' }, { left: 'return', right: 'Sends a value back' }], { def: 'Defines a function', import: 'Loads a module', return: 'Sends a value back' }, 'These keywords support functions and modules.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'Complete the function header: _____ greet():', null, 'def', 'Python functions are declared with def.'),
  ],
  CPP101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'Which C++ stream is commonly used for console output?', ['std::cout', 'std::cin', 'std::cerrin', 'std::input'], 'std::cout', 'std::cout writes output to the console.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which are C++ Standard Library containers or types?', ['std::vector', 'std::map', 'std::string', 'HTMLDiv'], ['std::vector', 'std::map', 'std::string'], 'These are standard C++ library types.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'A pointer can store the memory address of an object.', ['True', 'False'], 'True', 'Pointers hold addresses.'),
    seedQuestion(QuestionType.MATCH, 'Match each C++ type with its use.', [{ left: 'std::vector', right: 'Resizable sequence' }, { left: 'std::map', right: 'Key-value collection' }, { left: 'std::string', right: 'Text value' }], { 'std::vector': 'Resizable sequence', 'std::map': 'Key-value collection', 'std::string': 'Text value' }, 'These are common STL and standard library types.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'Complete the program exit: int main() { _____ }', null, 'return 0;', 'A successful main function commonly returns zero.'),
  ],
  JAV101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'What executes Java bytecode?', ['The JVM', 'The CSS engine', 'The HTML parser', 'The SQL schema'], 'The JVM', 'The Java Virtual Machine runs Java bytecode.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which are Java collection interfaces?', ['List', 'Set', 'Map', 'Thread'], ['List', 'Set', 'Map'], 'List, Set, and Map are collection interfaces.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'An ArrayList can grow as elements are added.', ['True', 'False'], 'True', 'ArrayList is a resizable list implementation.'),
    seedQuestion(QuestionType.MATCH, 'Match each Java item with its purpose.', [{ left: 'try', right: 'Starts an exception-handling block' }, { left: 'Thread', right: 'Supports concurrent execution' }, { left: 'HashMap', right: 'Stores key-value entries' }], { try: 'Starts an exception-handling block', Thread: 'Supports concurrent execution', HashMap: 'Stores key-value entries' }, 'These are common Java language and library elements.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'Complete the Java output call: System._____("Hello");', null, 'println', 'println writes a line to standard output.'),
  ],
  JS101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'Which JavaScript declaration is block-scoped and can be reassigned?', ['let', 'var', 'function', 'package'], 'let', 'let is block-scoped and allows reassignment.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which JavaScript declarations are block-scoped?', ['let', 'const', 'var', 'window'], ['let', 'const'], 'let and const are block-scoped declarations.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'A JavaScript closure can retain access to its lexical environment.', ['True', 'False'], 'True', 'Closures preserve access to surrounding scope.'),
    seedQuestion(QuestionType.MATCH, 'Match each JavaScript feature with its purpose.', [{ left: 'const', right: 'Declares a non-reassignable binding' }, { left: 'fetch', right: 'Makes a network request' }, { left: 'addEventListener', right: 'Registers an event handler' }], { const: 'Declares a non-reassignable binding', fetch: 'Makes a network request', addEventListener: 'Registers an event handler' }, 'These are common JavaScript features and APIs.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'Use _____ to wait for a promise inside an async function.', null, 'await', 'await pauses the async function until the promise settles.'),
  ],
  HTML101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'Which HTML element creates a hyperlink?', ['<a>', '<p>', '<table>', '<strong>'], '<a>', 'The anchor element creates links.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which are semantic HTML elements?', ['<main>', '<nav>', '<article>', '<div>'], ['<main>', '<nav>', '<article>'], 'These elements communicate meaning; div is generic.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'Useful alternative text helps make images accessible.', ['True', 'False'], 'True', 'Alt text communicates image information to assistive technology.'),
    seedQuestion(QuestionType.MATCH, 'Match each HTML tag with its purpose.', [{ left: '<h1>', right: 'Top-level heading' }, { left: '<a>', right: 'Link to a resource' }, { left: '<form>', right: 'Collects user input' }], { '<h1>': 'Top-level heading', '<a>': 'Link to a resource', '<form>': 'Collects user input' }, 'These tags represent headings, links, and forms.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'Complete the closing tag for an anchor: _____', null, '</a>', 'Anchor elements close with </a>.'),
  ],
  CSS101: [
    seedQuestion(QuestionType.MCQ_SINGLE, 'Which set lists the CSS box-model layers from inside to outside?', ['Content, padding, border, margin', 'Margin, content, padding, border', 'Border, margin, content, padding', 'Padding, margin, border, content'], 'Content, padding, border, margin', 'The box model expands outward from content.'),
    seedQuestion(QuestionType.MCQ_MULTIPLE, 'Which properties form the outer edges of the CSS box model?', ['padding', 'border', 'margin', 'font-style'], ['padding', 'border', 'margin'], 'Padding, border, and margin surround content.'),
    seedQuestion(QuestionType.TRUE_FALSE, 'With the default content-box sizing, width excludes padding and border.', ['True', 'False'], 'True', 'content-box applies width to the content area only.'),
    seedQuestion(QuestionType.MATCH, 'Match each CSS feature with its purpose.', [{ left: 'display: flex', right: 'One-dimensional layout' }, { left: 'display: grid', right: 'Two-dimensional layout' }, { left: '@media', right: 'Responsive conditional styles' }], { 'display: flex': 'One-dimensional layout', 'display: grid': 'Two-dimensional layout', '@media': 'Responsive conditional styles' }, 'These features support layout and responsive design.'),
    seedQuestion(QuestionType.FILL_IN_BLANK, 'Use @_____ (max-width: 600px) to apply responsive styles.', null, 'media', '@media introduces a CSS media query.'),
  ],
};

export async function seedCourses(
  database: PrismaClient,
  organization: { id: string; name: string; code?: string | null },
  admin: User,
  tutors: User[],
  students: User[],
) {
  const activeTutors = tutors.filter((user) => user.status === AccountStatus.APPROVED);
  const activeStudents = students.filter((user) => user.status === AccountStatus.APPROVED);
  if (!activeTutors.length) throw new Error(`No approved Tutors found for ${organization.name}`);
  const today = new Date();
  const startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 14));
  const endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 90));
  const seededCourseCodes: string[] = [];

  for (const [index, fixture] of courseFixtures.entries()) {
    const tutor = activeTutors[index % activeTutors.length]!;
    let course = await database.course.findUnique({
      where: { organizationId_code: { organizationId: organization.id, code: fixture.code } },
    });
    if (!course) {
      course = await database.course.create({
        data: {
          organizationId: organization.id,
          code: fixture.code,
          title: fixture.title,
          description: fixture.description,
          category: fixture.category,
          learnerCategory: courseFixtureCategories[fixture.code],
          eligibleLearnerCategories: eligibleCategoriesFor(courseFixtureCategories[fixture.code]),
          plannedHours: fixture.plannedHours,
          startDate,
          endDate,
          status: 'PUBLISHED',
          minimumAttendancePercent: 75,
          requiresAssessmentPass: true,
          createdById: admin.id,
          ...('registrationMonthlyFee' in fixture ? { registrationMonthlyFee: fixture.registrationMonthlyFee } : {}),
        },
      });
    } else if (
      course.status !== 'PUBLISHED'
      || course.learnerCategory !== courseFixtureCategories[fixture.code]
      || course.eligibleLearnerCategories.join(',') !== eligibleCategoriesFor(courseFixtureCategories[fixture.code]).join(',')
      || ('registrationMonthlyFee' in fixture && course.registrationMonthlyFee?.toNumber() !== fixture.registrationMonthlyFee)
    ) {
      course = await database.course.update({
        where: { id: course.id },
        data: {
          ...(course.status !== 'PUBLISHED' ? { status: 'PUBLISHED' } : {}),
          learnerCategory: courseFixtureCategories[fixture.code],
          eligibleLearnerCategories: eligibleCategoriesFor(courseFixtureCategories[fixture.code]),
          ...('registrationMonthlyFee' in fixture ? { registrationMonthlyFee: fixture.registrationMonthlyFee } : {}),
        },
      });
    }

    await database.courseInstructor.createMany({
      data: [{ organizationId: organization.id, courseId: course.id, instructorId: tutor.id }],
      skipDuplicates: true,
    });

    const topics = [];
    for (const [topicIndex, [title, plannedHours]] of fixture.topics.entries()) {
      const covered = (fixture.code === 'SAP101' && topicIndex === 0)
        || (fixture.code === 'ENG101' && topicIndex < 2)
        || (fixture.code === 'MAT101' && topicIndex === 0)
        || (fixture.code === 'PY101' && topicIndex < 2)
        || (fixture.code === 'JS101' && topicIndex === 0)
        || (fixture.code === 'CSS101' && topicIndex < 2);
      const existingTopic = await database.courseTopic.findUnique({
        where: {
          organizationId_courseId_order: {
            organizationId: organization.id,
            courseId: course.id,
            order: topicIndex + 1,
          },
        },
      });
      topics.push(existingTopic ?? await database.courseTopic.create({
        data: {
          organizationId: organization.id,
          courseId: course.id,
          title,
          plannedHours,
          order: topicIndex + 1,
          covered,
          coveredAt: covered ? new Date() : null,
        },
      }));
    }

    const linkedNoteTitle = `${organization.name} ${fixture.title} course notes`;
    const existingNote = await database.note.findFirst({
      where: { organizationId: organization.id, courseId: course.id, title: linkedNoteTitle },
      select: { id: true },
    });
    const noteData = {
      organizationId: organization.id,
      authorId: tutor.id,
      title: linkedNoteTitle,
      subject: fixture.category,
      description: `Published learning notes for ${fixture.title} (${fixture.code}).`,
      published: true,
      courseId: course.id,
    };
    if (!existingNote) {
      const note = await database.note.create({ data: noteData });
      await ensureSeedAudit(database, organization.id, 'NOTE_CREATED', 'Note', note.id, { published: true, courseCode: fixture.code });
    }

    const examples = practiceExamples[fixture.code] ?? [
      seedQuestion(QuestionType.MCQ_SINGLE, `Which set of actions supports learning ${fixture.title}?`, ['Practice, review, and apply concepts', 'Skip practice and feedback', 'Avoid planning', 'Ignore results'], 'Practice, review, and apply concepts', 'Regular practice, reflection, and application help learners build skills.'),
      seedQuestion(QuestionType.MCQ_MULTIPLE, `Which habits are useful while studying ${fixture.title}?`, ['Plan learning goals', 'Practice consistently', 'Review feedback', 'Skip challenging topics'], ['Plan learning goals', 'Practice consistently', 'Review feedback'], 'Planning, practice, and feedback support steady learning.'),
      seedQuestion(QuestionType.TRUE_FALSE, `Practice and feedback help build skills in ${fixture.title}.`, ['True', 'False'], 'True', 'Practice and feedback help learners identify progress and areas to improve.'),
      seedQuestion(QuestionType.MATCH, 'Match each learning activity with its purpose.', [{ left: 'Plan', right: 'Organize learning goals' }, { left: 'Practice', right: 'Apply concepts' }, { left: 'Review', right: 'Identify progress and gaps' }], { Plan: 'Organize learning goals', Practice: 'Apply concepts', Review: 'Identify progress and gaps' }, 'Planning, practice, and review support a productive learning cycle.'),
      seedQuestion(QuestionType.FILL_IN_BLANK, 'Regular practice helps learners strengthen their _____.', null, 'skills', 'Practice helps learners improve and retain skills.'),
    ];
    const assessmentId = `seed-assessment-${organization.id}-${fixture.code}`;
    const assessmentTitle = `${fixture.title} Course Assessment`;
    const existingAssessment = await database.assessment.findFirst({
      where: {
        organizationId: organization.id,
        courseId: course.id,
        OR: [{ id: assessmentId }, { title: assessmentTitle }],
      },
    });
    let assessment = existingAssessment?.status === AssessmentStatus.PUBLISHED ? existingAssessment : null;
    if (!assessment) {
      const supplementalId = `${assessmentId}-published`;
      const existingSupplement = await database.assessment.findUnique({ where: { id: supplementalId } });
      assessment = existingSupplement ?? await database.assessment.create({
        data: {
          id: existingAssessment ? supplementalId : assessmentId,
          organizationId: organization.id,
          courseId: course.id,
          createdById: tutor.id,
          title: existingAssessment ? `${fixture.title} Published Sample Assessment` : assessmentTitle,
          instructions: `Sample assessment for ${fixture.title}.`,
          totalMarks: examples.length,
          passMark: Math.ceil(examples.length / 2),
          durationMinutes: 30,
          status: AssessmentStatus.PUBLISHED,
        },
      });
    }

    let seededAssessments = [assessment];
    if (fixture.code === 'HTML101') {
      assessment = await database.assessment.update({
        where: { id: assessment.id },
        data: {
          title: 'HTML Mock Test 1',
          instructions: 'Complete HTML Mock Test 1. Answer all 5 questions and pass to unlock the next mock test.',
          kind: AssessmentKind.MOCK_TEST,
          sequenceOrder: 0,
          sequentialUnlock: true,
          unlockMode: AssessmentUnlockMode.PASS,
          passingPercentage: 60,
          passMark: 3,
          maxAttempts: 3,
          status: AssessmentStatus.PUBLISHED,
        },
      });

      const mockTwo = await database.assessment.findFirst({
        where: { organizationId: organization.id, courseId: course.id, title: 'HTML Mock Test 2' },
      });
      const mockTwoAssessment = mockTwo ?? await database.assessment.create({
        data: {
          organizationId: organization.id,
          courseId: course.id,
          createdById: tutor.id,
          title: 'HTML Mock Test 2',
          instructions: 'Complete HTML Mock Test 2 after passing Mock Test 1.',
          totalMarks: 5,
          passMark: 3,
          passingPercentage: 60,
          durationMinutes: 30,
          maxAttempts: 3,
          kind: AssessmentKind.MOCK_TEST,
          sequenceOrder: 1,
          sequentialUnlock: true,
          unlockMode: AssessmentUnlockMode.PASS,
          status: AssessmentStatus.PUBLISHED,
        },
      });

      const mockThree = await database.assessment.findFirst({
        where: { organizationId: organization.id, courseId: course.id, title: 'HTML Mock Test 3' },
      });
      const mockThreeAssessment = mockThree ?? await database.assessment.create({
        data: {
          organizationId: organization.id,
          courseId: course.id,
          createdById: tutor.id,
          title: 'HTML Mock Test 3',
          instructions: 'Complete HTML Mock Test 3 after passing Mock Test 2.',
          totalMarks: 5,
          passMark: 3,
          passingPercentage: 60,
          durationMinutes: 30,
          maxAttempts: 3,
          kind: AssessmentKind.MOCK_TEST,
          sequenceOrder: 2,
          sequentialUnlock: true,
          unlockMode: AssessmentUnlockMode.PASS,
          status: AssessmentStatus.PUBLISHED,
        },
      });

      const finalReview = await database.assessment.findFirst({
        where: { organizationId: organization.id, courseId: course.id, title: 'HTML Final Review Assessment' },
      });
      const finalReviewAssessment = finalReview ?? await database.assessment.create({
        data: {
          organizationId: organization.id,
          courseId: course.id,
          createdById: tutor.id,
          title: 'HTML Final Review Assessment',
          instructions: 'Pass this final review after completing and passing all HTML mock tests to qualify for the course certificate.',
          totalMarks: 5,
          passMark: 3,
          passingPercentage: 60,
          durationMinutes: 30,
          maxAttempts: 3,
          kind: AssessmentKind.FINAL_REVIEW,
          sequenceOrder: 0,
          sequentialUnlock: false,
          unlockMode: AssessmentUnlockMode.PASS,
          finalUnlockMode: FinalReviewUnlockMode.ALL_MOCKS_PASSED,
          status: AssessmentStatus.PUBLISHED,
        },
      });
      seededAssessments = [assessment, mockTwoAssessment, mockThreeAssessment, finalReviewAssessment];
    }

    for (const [assessmentIndex, seededAssessment] of seededAssessments.entries()) {
      const lastAssessmentQuestion = await database.assessmentQuestion.findFirst({
        where: { organizationId: organization.id, assessmentId: seededAssessment.id },
        orderBy: { order: 'desc' },
        select: { order: true },
      });
      let nextAssessmentOrder = (lastAssessmentQuestion?.order ?? 0) + 1;
      for (const [questionIndex, example] of examples.entries()) {
        const topic = topics[questionIndex % topics.length]!;
        const prompt = fixture.code === 'HTML101'
          ? `${assessmentIndex === 0 ? 'Mock Test 1' : assessmentIndex === 1 ? 'Mock Test 2' : assessmentIndex === 2 ? 'Mock Test 3' : 'Final Review'}: ${example.prompt}`
          : example.prompt;
        const existingAssessmentQuestion = await database.assessmentQuestion.findFirst({
          where: { organizationId: organization.id, assessmentId: seededAssessment.id, prompt },
        });
        const questionOptions = example.options === null ? Prisma.JsonNull : example.options;
        if (!existingAssessmentQuestion) {
          await database.assessmentQuestion.create({
            data: {
              organizationId: organization.id,
              assessmentId: seededAssessment.id,
              type: example.type,
              prompt,
              options: questionOptions,
              correctAnswer: example.answer,
              marks: 1,
              explanation: example.explanation,
              topic: topic.title,
              topicId: topic.id,
              order: nextAssessmentOrder,
            },
          });
          nextAssessmentOrder += 1;
        }
      }

      if (fixture.code === 'HTML101') {
        const snapshotRows = await database.assessmentQuestion.findMany({
          where: { organizationId: organization.id, assessmentId: seededAssessment.id },
          orderBy: { order: 'asc' },
          select: { id: true, type: true, prompt: true, options: true, correctAnswer: true, explanation: true, marks: true, topic: true, difficulty: true },
        });
        await database.assessment.update({
          where: { id: seededAssessment.id },
          data: { publishedSnapshot: snapshotRows as Prisma.InputJsonValue[] },
        });
      }
    }

    for (const [questionIndex, example] of examples.entries()) {
      const topic = topics[questionIndex % topics.length]!;
      const questionOptions = example.options === null ? Prisma.JsonNull : example.options;
      const existingPractice = await database.practiceQuestion.findFirst({
        where: { organizationId: organization.id, courseId: course.id, prompt: example.prompt },
      });
      if (!existingPractice) {
        await database.practiceQuestion.create({
          data: {
            organizationId: organization.id,
            courseId: course.id,
            topicId: topic.id,
            createdById: tutor.id,
            type: example.type,
            prompt: example.prompt,
            options: questionOptions,
            correctAnswer: example.answer,
            explanation: example.explanation,
            topic: topic.title,
            difficulty: QuestionDifficulty.BEGINNER,
          },
        });
      }
    }
    if (assessment.publishedSnapshot === null) {
      const snapshotRows = await database.assessmentQuestion.findMany({
        where: { organizationId: organization.id, assessmentId: assessment.id },
        orderBy: { order: 'asc' },
        select: { id: true, type: true, prompt: true, options: true, correctAnswer: true, explanation: true, marks: true, topic: true, difficulty: true },
      });
      await database.assessment.updateMany({
        where: { id: assessment.id, organizationId: organization.id },
        data: { publishedSnapshot: snapshotRows as Prisma.InputJsonValue[] },
      });
    }
    seededCourseCodes.push(fixture.code);
  }

  for (const [index, fixture] of schoolSubjectFixtures.entries()) {
    const tutor = activeTutors[index % activeTutors.length]!;
    const course = await database.course.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: fixture.code } },
      create: {
        organizationId: organization.id,
        code: fixture.code,
        title: fixture.title,
        description: fixture.description,
        category: fixture.category,
        learnerCategory: LearnerCategory.SCHOOL,
        eligibleLearnerCategories: [LearnerCategory.SCHOOL],
        plannedHours: fixture.plannedHours,
        registrationMonthlyFee: 500,
        startDate,
        endDate,
        status: 'PUBLISHED',
        minimumAttendancePercent: 75,
        requiresAssessmentPass: true,
        createdById: admin.id,
      },
      update: {
        title: fixture.title,
        description: fixture.description,
        category: fixture.category,
        learnerCategory: LearnerCategory.SCHOOL,
        eligibleLearnerCategories: [LearnerCategory.SCHOOL],
        plannedHours: fixture.plannedHours,
        registrationMonthlyFee: 500,
        status: 'PUBLISHED',
      },
    });
    await database.courseInstructor.createMany({
      data: [{ organizationId: organization.id, courseId: course.id, instructorId: tutor.id }],
      skipDuplicates: true,
    });
    seededCourseCodes.push(fixture.code);
  }

  const studentProfiles = await database.studentProfile.findMany({
    where: { organizationId: organization.id, userId: { in: activeStudents.map(({ id }) => id) } },
    select: { userId: true, learnerCategory: true },
  });
  const learnerCategoryByStudentId = new Map(studentProfiles.map(({ userId, learnerCategory }) => [userId, learnerCategory]));
  const enrollments = activeStudents.map((student, studentIndex) => ({
    student,
    courseIndexes: organization.code === 'northstar-academy'
      ? studentIndex === 0 ? [7, 8] : []
      : studentIndex === 0 ? [0, 1, 2, 3, 9, 10, 11]
        : studentIndex === 1 ? [0, 4, 6, 8]
        : studentIndex === 2 ? [7]
          : [studentIndex % 6, (studentIndex + 1) % 6],
  })).map(({ student, courseIndexes }) => ({
    student,
    courseIndexes: courseIndexes.filter((courseIndex) => eligibleCategoriesFor(
      courseFixtureCategories[courseFixtures[courseIndex]!.code],
    ).includes(learnerCategoryByStudentId.get(student.id) ?? LearnerCategory.PROFESSIONAL)),
  }));
  for (const { student, courseIndexes } of enrollments) {
    for (const courseIndex of courseIndexes) {
      const course = await database.course.findUniqueOrThrow({
        where: { organizationId_code: { organizationId: organization.id, code: courseFixtures[courseIndex]!.code } },
        select: { id: true },
      });
      await database.enrollment.upsert({
        where: { organizationId_courseId_studentId: { organizationId: organization.id, courseId: course.id, studentId: student.id } },
        update: {},
        create: { organizationId: organization.id, courseId: course.id, studentId: student.id, status: EnrollmentStatus.ACTIVE },
      });
      const currentEnrollment = await database.enrollment.findUniqueOrThrow({
        where: { organizationId_courseId_studentId: { organizationId: organization.id, courseId: course.id, studentId: student.id } },
        select: { id: true, selectedTutorId: true, pendingTutorId: true },
      });
      if (!currentEnrollment.selectedTutorId && !currentEnrollment.pendingTutorId) {
        const activeSubscription = await database.subscription.findFirst({
          where: {
            organizationId: organization.id,
            studentId: student.id,
            courseId: course.id,
            status: SubscriptionStatus.ACTIVE,
            endsAt: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!activeSubscription) {
          const assignment = await database.courseInstructor.findFirst({
            where: { organizationId: organization.id, courseId: course.id, instructorId: { in: activeTutors.map(({ id }) => id) } },
            orderBy: { assignedAt: 'asc' },
            select: { instructorId: true },
          });
          if (assignment) {
            await database.enrollment.updateMany({
              where: {
                id: currentEnrollment.id,
                organizationId: organization.id,
                selectedTutorId: null,
                pendingTutorId: null,
              },
              data: { selectedTutorId: assignment.instructorId },
            });
          }
        }
      }
    }
  }
  const demoComments = [
    'Clear explanations and helpful course guidance.',
    'Supportive Tutor with well-organized lessons.',
    'The examples made the topics easier to understand.',
    'Good pacing and useful feedback.',
  ];
  for (const [studentIndex, student] of activeStudents.entries()) {
    const courseIndexes = enrollments.find((entry) => entry.student.id === student.id)?.courseIndexes ?? [];
    for (const courseIndex of courseIndexes.slice(0, 2)) {
      const course = await database.course.findUniqueOrThrow({
        where: { organizationId_code: { organizationId: organization.id, code: courseFixtures[courseIndex]!.code } },
        select: { id: true },
      });
      const enrollment = await database.enrollment.findFirst({
        where: { organizationId: organization.id, studentId: student.id, courseId: course.id, status: EnrollmentStatus.ACTIVE },
        select: { selectedTutorId: true },
      });
      if (!enrollment?.selectedTutorId) continue;
      const existingReview = await database.tutorReview.findUnique({
        where: {
          organizationId_studentId_tutorId_courseId: {
            organizationId: organization.id,
            studentId: student.id,
            tutorId: enrollment.selectedTutorId,
            courseId: course.id,
          },
        },
        select: { id: true },
      });
      if (!existingReview) {
        await database.tutorReview.create({
          data: {
            organizationId: organization.id,
            studentId: student.id,
            tutorId: enrollment.selectedTutorId,
            courseId: course.id,
            rating: 2 + ((studentIndex + courseIndex) % 4),
            review: demoComments[(studentIndex + courseIndex) % demoComments.length],
          },
        });
      }
    }
  }
  console.log(`${organization.code ?? organization.id}: seeded course codes ${seededCourseCodes.join(', ')}`);
}

async function seedSelfCourseCatalog(
  organization: { id: string },
  superAdmin: User,
  passwordHash: string,
) {
  const today = new Date();
  const startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 14));
  const endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 365));
  const fixtures = [
    ...courseFixtures.map((fixture) => ({
      code: fixture.code,
      title: fixture.title,
      description: fixture.description,
      category: fixture.category,
      learnerCategory: courseFixtureCategories[fixture.code],
      plannedHours: fixture.plannedHours,
    })),
    ...schoolSubjectFixtures.map((fixture) => ({
      ...fixture,
      learnerCategory: LearnerCategory.SCHOOL,
    })),
  ];

  for (const fixture of fixtures) {
    const user = await seedUser({
      organizationId: organization.id,
      email: `demo-${fixture.code.toLowerCase()}@self.jishnu.invalid`,
      name: `${fixture.title} Demo Tutor`,
      role: Role.TUTOR,
      status: AccountStatus.APPROVED,
      passwordHash,
    });
    const tutorId = `TUT-SELF-${fixture.code}`;
    await prisma.tutorProfile.upsert({
      where: { userId: user.id },
      update: {
        tutorId,
        expertise: [fixture.title],
        educationQualification: 'Demonstration qualification',
      },
      create: {
        organizationId: organization.id,
        userId: user.id,
        tutorId,
        expertise: [fixture.title],
        educationQualification: 'Demonstration qualification',
      },
    });
    const course = await prisma.course.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: fixture.code } },
      update: {
        title: fixture.title,
        description: fixture.description,
        category: fixture.category,
        learnerCategory: fixture.learnerCategory,
        eligibleLearnerCategories: eligibleCategoriesFor(fixture.learnerCategory),
        plannedHours: fixture.plannedHours,
        status: 'PUBLISHED',
        createdById: null,
        createdBySuperAdminId: superAdmin.id,
      },
      create: {
        organizationId: organization.id,
        code: fixture.code,
        title: fixture.title,
        description: fixture.description,
        category: fixture.category,
        learnerCategory: fixture.learnerCategory,
        eligibleLearnerCategories: eligibleCategoriesFor(fixture.learnerCategory),
        plannedHours: fixture.plannedHours,
        startDate,
        endDate,
        status: 'PUBLISHED',
        createdById: null,
        createdBySuperAdminId: superAdmin.id,
      },
    });
    await prisma.courseInstructor.createMany({
      data: [{ organizationId: organization.id, courseId: course.id, instructorId: user.id }],
      skipDuplicates: true,
    });
  }
}

async function seedCompletedCourseSamples(
  database: PrismaClient,
  organization: { id: string; code?: string | null },
  admin: User,
  tutors: User[],
  students: User[],
) {
  const tutor = tutors.find((user) => user.status === AccountStatus.APPROVED);
  if (!tutor) throw new Error(`No approved Tutor found for ${organization.code ?? organization.id}`);
  const fixtures = [
    {
      code: 'SAMPLE-WEB-01',
      title: 'Web Development Fundamentals',
      description: 'A sample course covering semantic HTML, responsive CSS, and browser-based JavaScript.',
      category: 'Web Development',
      plannedHours: 24,
      thumbnailUrl: '/brand/course-web-development.svg',
      completedAt: new Date('2026-09-15T12:00:00.000Z'),
    },
    {
      code: 'SAMPLE-PY-01',
      title: 'Python Programming Essentials',
      description: 'A sample course covering Python syntax, data structures, functions, and practical scripting.',
      category: 'Programming',
      plannedHours: 30,
      thumbnailUrl: '/brand/course-python.svg',
      completedAt: new Date('2026-10-20T12:00:00.000Z'),
    },
  ] as const;
  const startDate = new Date('2026-06-01T00:00:00.000Z');
  const endDate = new Date('2026-11-30T00:00:00.000Z');
  const demoProfiles = await database.studentProfile.findMany({
    where: {
      organizationId: organization.id,
      userId: { in: students.filter((student) => student.status === AccountStatus.APPROVED).map(({ id }) => id) },
    },
    select: { userId: true, learnerCategory: true },
  });
  const demoCategoryByStudentId = new Map(demoProfiles.map(({ userId, learnerCategory }) => [userId, learnerCategory]));
  const demoStudents = students.filter((student) => student.status === AccountStatus.APPROVED
    && eligibleCategoriesFor(LearnerCategory.PROFESSIONAL).includes(
      demoCategoryByStudentId.get(student.id) ?? LearnerCategory.PROFESSIONAL,
    ));

  for (const fixture of fixtures) {
    const course = await database.course.upsert({
      where: { organizationId_code: { organizationId: organization.id, code: fixture.code } },
      create: {
        organizationId: organization.id,
        code: fixture.code,
        title: fixture.title,
        description: fixture.description,
        thumbnailUrl: fixture.thumbnailUrl,
        category: fixture.category,
        learnerCategory: LearnerCategory.PROFESSIONAL,
        eligibleLearnerCategories: [LearnerCategory.COLLEGE, LearnerCategory.PROFESSIONAL],
        plannedHours: fixture.plannedHours,
        startDate,
        endDate,
        status: 'PUBLISHED',
        createdById: admin.id,
      },
      update: {
        title: fixture.title,
        description: fixture.description,
        thumbnailUrl: fixture.thumbnailUrl,
        category: fixture.category,
        learnerCategory: LearnerCategory.PROFESSIONAL,
        eligibleLearnerCategories: [LearnerCategory.COLLEGE, LearnerCategory.PROFESSIONAL],
        plannedHours: fixture.plannedHours,
        status: 'PUBLISHED',
      },
      select: { id: true },
    });
    await database.courseInstructor.createMany({
      data: [{ organizationId: organization.id, courseId: course.id, instructorId: tutor.id }],
      skipDuplicates: true,
    });

    for (const student of demoStudents) {
      const completedAt = fixture.completedAt;
      await database.enrollment.upsert({
        where: {
          organizationId_courseId_studentId: {
            organizationId: organization.id,
            courseId: course.id,
            studentId: student.id,
          },
        },
        create: {
          organizationId: organization.id,
          courseId: course.id,
          studentId: student.id,
          selectedTutorId: tutor.id,
          status: EnrollmentStatus.COMPLETED,
          enrolledAt: new Date(completedAt.getTime() - 30 * 24 * 60 * 60 * 1000),
          completedAt,
        },
        update: {
          selectedTutorId: tutor.id,
          status: EnrollmentStatus.COMPLETED,
          completedAt,
        },
      });

      const existingSample = await database.certificate.findFirst({
        where: { organizationId: organization.id, courseId: course.id, studentId: student.id, isSample: true },
        select: { id: true },
      });
      if (!existingSample) {
        await database.certificate.create({
          data: {
            organizationId: organization.id,
            courseId: course.id,
            studentId: student.id,
            issuedStudentName: student.name,
            certificateNo: `SAMPLE-${organization.code ?? organization.id}-${student.id}-${fixture.code}`,
            verificationCode: randomUUID(),
            isSample: true,
            issuedAt: completedAt,
          },
        });
      }
    }
  }
  console.log(`${organization.code ?? organization.id}: seeded non-issuable completed-course samples`);
}

async function seedDashboardWidgetSamples(database: PrismaClient, organization: { id: string }, students: User[]) {
  const student = students.find((user) => user.status === AccountStatus.APPROVED);
  if (!student) return;

  const completedEnrollment = await database.enrollment.findFirst({
    where: { organizationId: organization.id, studentId: student.id, status: EnrollmentStatus.COMPLETED },
    orderBy: { completedAt: 'desc' },
    select: { courseId: true },
  });
  if (!completedEnrollment) return;

  const sampleQuestionId = `dashboard-sample:${student.id}`;
  const existingPractice = await database.practiceSession.findFirst({
    where: { organizationId: organization.id, studentId: student.id, courseId: completedEnrollment.courseId, questionIds: { equals: [sampleQuestionId] } },
    select: { id: true },
  });
  if (!existingPractice) {
    await database.practiceSession.create({
      data: {
        organizationId: organization.id,
        studentId: student.id,
        courseId: completedEnrollment.courseId,
        questionIds: [sampleQuestionId],
        totalQuestions: 1,
        answeredCount: 1,
        score: 1,
        status: PracticeSessionStatus.COMPLETED,
        completedAt: new Date(),
      },
    });
  }

  const sampleGame = await database.learningGame.findFirst({
    where: { isActive: true, OR: [{ organizationId: null }, { organizationId: organization.id }] },
    orderBy: { sortOrder: 'asc' },
    select: { id: true },
  });
  if (sampleGame) {
    await database.learningGameProgress.upsert({
      where: { organizationId_studentId_gameId: { organizationId: organization.id, studentId: student.id, gameId: sampleGame.id } },
      create: {
        organizationId: organization.id,
        studentId: student.id,
        gameId: sampleGame.id,
        openedAt: new Date(),
        completedAt: new Date(),
      },
      update: { openedAt: new Date(), completedAt: new Date() },
    });
  }

  const dateValue = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const today = new Date(`${dateValue}T00:00:00.000Z`);
  for (const daysAgo of [0, 1]) {
    const activityDate = new Date(today);
    activityDate.setUTCDate(activityDate.getUTCDate() - daysAgo);
    await database.userActivityDay.upsert({
      where: { userId_activityDate: { userId: student.id, activityDate } },
      create: {
        userId: student.id,
        role: Role.STUDENT,
        organizationId: organization.id,
        activityDate,
        loginCount: 1,
        activityCount: 1,
      },
      update: { loginCount: 1, activityCount: 1 },
    });
  }
}

async function seedDemoPayments(database: PrismaClient, organization: { id: string; code: string }, students: User[]) {
  const profiles = await database.studentProfile.findMany({
    where: {
      organizationId: organization.id,
      userId: { in: students.filter((student) => student.status === AccountStatus.APPROVED).map((student) => student.id) },
    },
    select: { userId: true, studentId: true, learnerCategory: true },
  });
  const studentsById = new Map(profiles.map((profile) => [profile.studentId, profile.userId]));
  const learnerCategoryByStudentId = new Map(profiles.map((profile) => [profile.userId, profile.learnerCategory]));
  const courses = await database.course.findMany({
    where: { organizationId: organization.id },
    orderBy: { code: 'asc' },
    select: { id: true, code: true, title: true, eligibleLearnerCategories: true },
  });
  if (!courses.length) throw new Error(`No courses available to seed payments for ${organization.code}`);
  const approvedTutors = await database.user.findMany({
    where: { organizationId: organization.id, role: Role.TUTOR, status: AccountStatus.APPROVED },
    select: { id: true },
  });
  if (!approvedTutors.length) throw new Error(`No approved Tutors are available to seed payments for ${organization.code}`);
  const plans = new Map<string, { id: string; tutorId: string; courseId: string; period: SubscriptionPeriod; price: Prisma.Decimal }>();
  const courseTutorIds = new Map<string, string[]>();
  const plansByTutor = new Map<string, { id: string; tutorId: string; courseId: string; period: SubscriptionPeriod; price: Prisma.Decimal }[]>();
  const periodValues = [SubscriptionPeriod.MONTHLY, SubscriptionPeriod.QUARTERLY, SubscriptionPeriod.YEARLY];

  for (const [courseIndex, course] of courses.entries()) {
    const assignments = await database.courseInstructor.findMany({
      where: { organizationId: organization.id, courseId: course.id },
      select: { instructorId: true },
      orderBy: { assignedAt: 'asc' },
    });
    const assignedTutorIds = [...new Set(assignments
      .map((assignment) => assignment.instructorId)
      .filter((tutorId) => approvedTutors.some((tutor) => tutor.id === tutorId)))];
    const tutorIds = assignedTutorIds.length
      ? assignedTutorIds
      : [approvedTutors[courseIndex % approvedTutors.length]!.id];
    courseTutorIds.set(course.id, tutorIds);

    for (const tutorId of tutorIds) {
      for (const [periodIndex, period] of periodValues.entries()) {
        const price = new Prisma.Decimal([600, 1650, 6000][periodIndex]! + courseIndex * 50);
        const plan = await database.tutorCoursePlan.upsert({
          where: { organizationId_tutorId_courseId_period: { organizationId: organization.id, tutorId, courseId: course.id, period } },
          update: {},
          create: { organizationId: organization.id, tutorId, courseId: course.id, period, price, isActive: true },
        });
        const history = await database.tutorCoursePlanHistory.findFirst({
          where: { organizationId: organization.id, planId: plan.id },
          select: { id: true },
        });
        if (!history) {
          await database.tutorCoursePlanHistory.create({
            data: {
              organizationId: organization.id,
              planId: plan.id,
              changedById: tutorId,
              previousPrice: null,
              newPrice: plan.price,
              reason: 'Development seed initial fee plan',
            },
          });
          await ensureSeedAudit(database, organization.id, 'TUTOR_PAYMENT_PLAN_PRICE_SET', 'TutorCoursePlan', plan.id, {
            tutorId, courseId: course.id, period, price: plan.price.toString(),
          });
        }
        plans.set(`${course.id}:${tutorId}:${period}`, { id: plan.id, tutorId, courseId: course.id, period, price: plan.price });
        const tutorPlans = plansByTutor.get(tutorId) ?? [];
        tutorPlans.push({ id: plan.id, tutorId, courseId: course.id, period, price: plan.price });
        plansByTutor.set(tutorId, tutorPlans);
      }
    }
  }

  const activeStudents = [...studentsById.values()];
  if (!activeStudents.length) throw new Error(`No approved Students are available to seed payments for ${organization.code}`);
  for (const studentId of activeStudents) {
    for (const course of courses) {
      const learnerCategory = learnerCategoryByStudentId.get(studentId) ?? LearnerCategory.PROFESSIONAL;
      if (!course.eligibleLearnerCategories.includes(learnerCategory)) continue;
      await database.enrollment.upsert({
        where: { organizationId_courseId_studentId: { organizationId: organization.id, courseId: course.id, studentId } },
        update: { status: EnrollmentStatus.ACTIVE },
        create: { organizationId: organization.id, courseId: course.id, studentId, status: EnrollmentStatus.ACTIVE },
      });
    }
  }

  const now = new Date();
  const scenarios = organization.code === 'northstar-academy'
    ? [
      { studentCode: 'STU-1001', courseIndex: 0, period: SubscriptionPeriod.MONTHLY, status: SubscriptionStatus.ACTIVE, days: 30, periodsPaid: 1 },
      { studentCode: 'STU-1001', courseIndex: 1, period: SubscriptionPeriod.QUARTERLY, status: SubscriptionStatus.INACTIVE, days: 45, periodsPaid: 2 },
      { studentCode: 'STU-1001', courseIndex: 2, period: SubscriptionPeriod.YEARLY, status: SubscriptionStatus.EXPIRED, days: -5, periodsPaid: 1 },
    ] as const
    : [
      { studentCode: 'STU-1003', courseIndex: 0, period: SubscriptionPeriod.MONTHLY, status: SubscriptionStatus.ACTIVE, days: 30, periodsPaid: 1 },
      { studentCode: 'STU-1004', courseIndex: 0, period: SubscriptionPeriod.MONTHLY, status: SubscriptionStatus.ACTIVE, days: 3, periodsPaid: 1 },
      { studentCode: 'STU-1007', courseIndex: 1, period: SubscriptionPeriod.MONTHLY, status: SubscriptionStatus.EXPIRED, days: -5, periodsPaid: 1 },
      { studentCode: 'STU-1008', courseIndex: 2, period: SubscriptionPeriod.QUARTERLY, status: SubscriptionStatus.ACTIVE, days: 60, periodsPaid: 3 },
    ] as const;
  for (const scenario of scenarios) {
    const studentId = studentsById.get(scenario.studentCode);
    const course = courses[scenario.courseIndex];
    if (!studentId || !course) continue;
    const learnerCategory = learnerCategoryByStudentId.get(studentId) ?? LearnerCategory.PROFESSIONAL;
    if (!course.eligibleLearnerCategories.includes(learnerCategory)) continue;
    const tutorId = courseTutorIds.get(course.id)?.[0];
    const plan = tutorId ? plans.get(`${course.id}:${tutorId}:${scenario.period}`) : undefined;
    if (!plan) continue;
    const endsAt = new Date(now);
    endsAt.setDate(endsAt.getDate() + scenario.days);
    const startsAt = new Date(endsAt);
    startsAt.setMonth(startsAt.getMonth() - (scenario.period === SubscriptionPeriod.MONTHLY ? 1 : scenario.period === SubscriptionPeriod.QUARTERLY ? 3 : 12));
    await database.subscription.upsert({
      where: {
        organizationId_studentId_tutorId_courseId: {
          organizationId: organization.id, studentId, tutorId: plan.tutorId, courseId: course.id,
        },
      },
      update: {
        planId: plan.id, status: scenario.status, startsAt, endsAt, periodsPaid: scenario.periodsPaid,
        deactivatedBy: null, deactivationReason: scenario.status === SubscriptionStatus.INACTIVE ? 'Development seed inactive subscription' : null,
      },
      create: {
        organizationId: organization.id, studentId, tutorId: plan.tutorId, courseId: course.id,
        planId: plan.id, status: scenario.status, startsAt, endsAt, periodsPaid: scenario.periodsPaid,
        deactivationReason: scenario.status === SubscriptionStatus.INACTIVE ? 'Development seed inactive subscription' : null,
      },
    });
  }

  const statuses = [PaymentStatus.PAID, PaymentStatus.PAID, PaymentStatus.FAILED, PaymentStatus.REFUNDED] as const;
  const paymentTutors = [...plansByTutor.entries()].sort(([left], [right]) => left.localeCompare(right));
  const paymentCount = Math.max(24, paymentTutors.length * statuses.length);
  for (let index = 0; index < paymentCount; index += 1) {
    const [, tutorPlans] = paymentTutors[Math.floor(index / statuses.length) % paymentTutors.length]!;
    const plan = tutorPlans[(index % statuses.length) % tutorPlans.length]!;
    const course = courses.find((candidate) => candidate.id === plan.courseId);
    const studentId = activeStudents[index % activeStudents.length];
    if (!course || !studentId) continue;
    const periodsCount = index % 3 + 1;
    const status = statuses[index % statuses.length]!;
    const periodStart = new Date(now);
    periodStart.setDate(periodStart.getDate() - (index + 5));
    const periodEnd = new Date(periodStart);
    periodEnd.setMonth(periodEnd.getMonth() + (plan.period === SubscriptionPeriod.MONTHLY ? 1 : plan.period === SubscriptionPeriod.QUARTERLY ? 3 : 12) * periodsCount);
    const receiptNumber = `JLL-SEED-${organization.code}-${String(index + 1).padStart(3, '0')}`;
    const subscription = await database.subscription.findUnique({
      where: {
        organizationId_studentId_tutorId_courseId: {
          organizationId: organization.id, studentId, tutorId: plan.tutorId, courseId: course.id,
        },
      },
      select: { id: true },
    });
    const payment = await database.payment.upsert({
      where: { organizationId_receiptNumber: { organizationId: organization.id, receiptNumber } },
      update: {
        studentId, tutorId: plan.tutorId, courseId: course.id, planId: plan.id,
        subscriptionId: subscription?.id ?? null, amount: plan.price.mul(periodsCount),
        currency: 'INR', status, periodStart, periodEnd, periodsCount,
        provider: PaymentProviderKind.MOCK,
        providerOrderId: `seed_order_${organization.code}_${index + 1}`,
        providerPaymentId: status === PaymentStatus.FAILED ? null : `seed_payment_${organization.code}_${index + 1}`,
      },
      create: {
        organizationId: organization.id, studentId, tutorId: plan.tutorId, courseId: course.id, planId: plan.id,
        subscriptionId: subscription?.id ?? null,
        amount: plan.price.mul(periodsCount), currency: 'INR', provider: PaymentProviderKind.MOCK,
        providerOrderId: `seed_order_${organization.code}_${index + 1}`,
        providerPaymentId: status === PaymentStatus.FAILED ? null : `seed_payment_${organization.code}_${index + 1}`,
        status, periodStart, periodEnd, periodsCount, receiptNumber,
      },
    });
    await ensureSeedAudit(database, organization.id, `PAYMENT_${status}`, 'Payment', payment.id, {
      studentId,
      tutorId: plan.tutorId,
      courseId: course.id,
      amount: plan.price.mul(periodsCount).toString(),
      source: 'development-seed',
    });
  }
  for (const [tutorId] of paymentTutors) {
    const paidPayments = await database.payment.count({
      where: {
        organizationId: organization.id,
        tutorId,
        status: PaymentStatus.PAID,
        receiptNumber: { startsWith: `JLL-SEED-${organization.code}-` },
      },
    });
    if (paidPayments === 0) throw new Error(`No paid development payments were seeded for Tutor ${tutorId}`);
  }
}

async function seedLibrarySamples(
  database: PrismaClient,
  organization: { id: string; name: string },
  tutors: User[],
) {
  const creator = tutors.find((tutor) => tutor.status === AccountStatus.APPROVED);
  if (!creator) throw new Error(`No approved Tutor is available to seed Library items for ${organization.name}`);
  const categories = [...new Set(courseFixtures.map(({ category }) => category))].sort();
  for (const category of categories) {
    for (const sampleNumber of [1, 2, 3]) {
      const title = `${category} Sample Reader ${sampleNumber}`;
      const existing = await database.libraryItem.findFirst({
        where: { organizationId: organization.id, category, title },
        select: { id: true, storageKey: true },
      });
      if (existing?.storageKey) continue;

      const pages = [
        [`${category} foundations`, `A short introduction to ${category.toLowerCase()} and the ideas behind this sample reader.`],
        [`Practice and reflection`, `Review the key ideas, write a short summary, and connect them to a practical example in ${category.toLowerCase()}.`],
        [`Knowledge check`, 'Explain one new concept in your own words and list a question you would like to explore next.'],
      ];
      const storageKey = await localDiskStorage.save(createSamplePdf(title, pages), '.pdf');
      try {
        const item = existing
          ? await database.libraryItem.update({
            where: { id: existing.id },
            data: { storageKey, originalName: `${title}.pdf`, mimeType: 'application/pdf', published: true },
          })
          : await database.libraryItem.create({
            data: {
              organizationId: organization.id,
              createdById: creator.id,
              kind: sampleNumber === 3 ? LibraryKind.DOCUMENT : LibraryKind.BOOK,
              category,
              title,
              description: `A three-page sample PDF for ${category.toLowerCase()}.`,
              storageKey,
              originalName: `${title}.pdf`,
              mimeType: 'application/pdf',
              published: true,
            },
          });
        await ensureSeedAudit(database, organization.id, 'LIBRARY_ITEM_CREATED', 'LibraryItem', item.id, { category, sample: true });
      } catch (error) {
        await localDiskStorage.remove(storageKey);
        throw error;
      }
    }
  }

  const studyNotes = [
    {
      title: 'Sample Study Note: Learning Foundations',
      description: 'A short, practical guide to organizing new ideas and checking your understanding.',
      contentText: 'Start with one clear question.\n\nWrite down the key idea in your own words, then connect it to an example you already understand.\n\nBefore moving on, explain the idea without looking at your notes and list one question to revisit.',
    },
    {
      title: 'Sample Study Note: Focused Practice',
      description: 'A simple routine for practicing in short, focused sessions.',
      contentText: 'Choose one skill to practice and set a small, specific goal.\n\nWork for a focused block of time, then take a short break. Review what felt easy and what needs another attempt.\n\nReturn to the same skill later and compare your understanding.',
    },
    {
      title: 'Sample Study Note: Reviewing Progress',
      description: 'Prompts to help reflect on learning and plan the next step.',
      contentText: 'What new idea can you explain clearly?\n\nWhich part still needs practice, and what example would make it easier to understand?\n\nChoose one achievable next step and record when you will return to it.',
    },
  ];
  for (const note of studyNotes) {
    const existing = await database.libraryItem.findFirst({
      where: { organizationId: organization.id, title: note.title, kind: LibraryKind.NOTE },
      select: { id: true },
    });
    if (existing) continue;
    const item = await database.libraryItem.create({
      data: {
        organizationId: organization.id,
        createdById: creator.id,
        kind: LibraryKind.NOTE,
        category: 'Study Notes',
        title: note.title,
        description: note.description,
        contentText: note.contentText,
        published: true,
        freePreview: true,
      },
    });
    await ensureSeedAudit(database, organization.id, 'LIBRARY_ITEM_CREATED', 'LibraryItem', item.id, { kind: 'NOTE', sample: true });
  }
}

async function seedLearningGames(database: PrismaClient) {
  const games = [
    { title: 'Flexbox Froggy', description: 'Learn CSS flexbox layout by guiding Froggy to the lily pads.', url: 'https://flexboxfroggy.com/', skillTags: ['CSS', 'flexbox'], courseCodes: ['CSS101'], icon: 'Gamepad2', embeddable: true, sortOrder: 10 },
    { title: 'CSS Grid Garden', description: 'Practice CSS grid layout by helping your garden grow.', url: 'https://cssgridgarden.com/', skillTags: ['CSS', 'grid'], courseCodes: ['CSS101'], icon: 'Grid2X2', embeddable: true, sortOrder: 20 },
    { title: 'Codepip', description: 'Play coding games for HTML, JavaScript and CSS.', url: 'https://codepip.com/', skillTags: ['HTML', 'JavaScript', 'CSS'], courseCodes: ['HTML101', 'JS101', 'CSS101'], icon: 'Code2', embeddable: true, sortOrder: 30 },
    { title: 'UX Challenge', description: 'Practice user interface and user experience design challenges.', url: 'https://uxchallenge.co/', skillTags: ['UI', 'UX', 'design'], courseCodes: [], icon: 'Palette', embeddable: false, sortOrder: 40 },
  ];

  for (const game of games) {
    const existing = await database.learningGame.findFirst({
      where: { organizationId: null, url: game.url },
      select: { id: true, embeddable: true },
    });
    if (existing) {
      if (existing.embeddable !== game.embeddable) {
        await database.learningGame.update({ where: { id: existing.id }, data: { embeddable: game.embeddable } });
      }
      continue;
    }
    await database.learningGame.create({
      data: { ...game, organizationId: null, createdById: null },
    });
  }
}

async function seedLegacyOrganizationCourses(database: PrismaClient, superAdmin: User) {
  const legacy = await database.organization.findUnique({
    where: { code: 'jll-legacy' },
    select: { id: true },
  });
  if (!legacy) return;
  const existingCourses = await database.course.findMany({
    where: { organizationId: legacy.id },
    select: { catalogSourceId: true },
  });
  if (existingCourses.length > 0 && !existingCourses.some(({ catalogSourceId }) => catalogSourceId !== null)) return;
  const sampleCourses = await database.course.findMany({
    where: {
      organization: { code: 'jll-demo' },
      status: CourseStatus.PUBLISHED,
    },
    orderBy: [{ learnerCategory: 'asc' }, { title: 'asc' }],
  });
  for (const source of sampleCourses) {
    const existingCopy = await database.course.findFirst({
      where: { organizationId: legacy.id, catalogSourceId: source.id },
      select: { id: true },
    });
    if (existingCopy) continue;

    let code = legacyCourseCode(source.code, source.id);
    let existingCode = await database.course.findUnique({
      where: { organizationId_code: { organizationId: legacy.id, code } },
      select: { catalogSourceId: true },
    });
    if (existingCode?.catalogSourceId === source.id) continue;
    if (existingCode) {
      code = legacyCourseCode(source.code, source.id, true);
      existingCode = await database.course.findUnique({
        where: { organizationId_code: { organizationId: legacy.id, code } },
        select: { catalogSourceId: true },
      });
      if (existingCode?.catalogSourceId === source.id) continue;
      if (existingCode) throw new Error(`Unable to generate a unique legacy course code for catalog course ${source.id}`);
    }

    await database.course.create({
      data: {
        organizationId: legacy.id,
        code,
        title: source.title,
        description: source.description,
        category: source.category,
        learnerCategory: source.learnerCategory,
        eligibleLearnerCategories: source.eligibleLearnerCategories,
        plannedHours: source.plannedHours,
        startDate: source.startDate,
        endDate: source.endDate,
        status: CourseStatus.PUBLISHED,
        minimumAttendancePercent: source.minimumAttendancePercent,
        requiresAssessmentPass: source.requiresAssessmentPass,
        createdBySuperAdminId: superAdmin.id,
        catalogSourceId: source.id,
      },
    });
  }
}

async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed development credentials in production');
  const passwordHash = await bcrypt.hash(developmentPassword, 12);
  const superAdminPasswordHash = await bcrypt.hash(superAdminPassword, 12);
  const superAdmin = await seedUser({
    organizationId: null,
    username: superAdminUsername,
    email: superAdminEmail.toLowerCase(),
    name: superAdminUsername,
    role: Role.SUPER_ADMIN,
    status: AccountStatus.APPROVED,
    passwordHash: superAdminPasswordHash,
    syncPassword: true,
  });
  await seedUser({
    organizationId: null,
    username: 'JIT_Admin_2',
    email: 'admin2@jishnu.local',
    name: 'Secondary Super Admin',
    role: Role.SUPER_ADMIN,
    status: AccountStatus.APPROVED,
    passwordHash: superAdminPasswordHash,
    syncPassword: true,
  });
  await seedUser({
    organizationId: null,
    username: 'COMP_Admin_1',
    email: 'companyadmin1@jishnu.local',
    name: 'Company Operations Admin',
    role: Role.COMPANY_ADMIN,
    status: AccountStatus.APPROVED,
    passwordHash,
    syncPassword: true,
  });
  await seedUser({
    organizationId: null,
    username: 'COMP_Admin_2',
    email: 'companyadmin2@jishnu.local',
    name: 'Company Academic Admin',
    role: Role.COMPANY_ADMIN,
    status: AccountStatus.APPROVED,
    passwordHash,
    syncPassword: true,
  });

  const primaryOrganization = await seedOrganization({
    name: 'Jishnu Learning Labs Demo',
    code: 'jll-demo',
    headName: 'Demo Organization Head',
    email: 'orgadmin@jll-demo.local',
    status: OrganizationStatus.ACTIVE,
  });
  await seedUser({
    organizationId: primaryOrganization.id,
    email: 'orgadmin2@jll-demo.local',
    name: 'Demo Co-Admin',
    role: Role.ORG_ADMIN,
    status: AccountStatus.APPROVED,
    passwordHash,
    syncPassword: true,
  });
  const secondOrganization = await seedOrganization({
    name: 'Northstar Academy',
    code: 'northstar-academy',
    headName: 'Northstar Organization Head',
    email: 'orgadmin@northstar.local',
    status: OrganizationStatus.ACTIVE,
  });
  const selfOrganization = await seedSystemOrganization();
  if (!primaryOrganization.code || !secondOrganization.code) {
    throw new Error('Approved seed organizations must have organization codes');
  }
  await prisma.organization.update({
    where: { id: primaryOrganization.id },
    data: { paymentsEnabled: true, currency: 'INR' },
  });
  await prisma.organization.update({
    where: { id: secondOrganization.id },
    data: { paymentsEnabled: true, currency: 'INR' },
  });
  await prisma.$transaction(async (tx) => {
    const currentOwner = await tx.organization.findFirst({
      where: { isPlatformOwner: true },
      select: { id: true },
    });
    if (currentOwner && currentOwner.id !== primaryOrganization.id) {
      throw new Error('Another organization is already the platform owner. Change it in Super Admin before running the seed.');
    }
    await tx.organization.update({
      where: { id: primaryOrganization.id },
      data: { isPlatformOwner: true },
    });
  }, { isolationLevel: 'Serializable' });

  const primarySeed = await seedTenant({ ...primaryOrganization, code: primaryOrganization.code }, passwordHash, {
    adminEmail: 'orgadmin@jll-demo.local',
    tutors: [
      { email: 'tutor-a@jll-demo.local', tutorId: 'TUT-0101', name: 'Asha Tutor', status: AccountStatus.APPROVED },
      { email: 'tutor-b@jll-demo.local', tutorId: 'TUT-0102', name: 'Ravi Tutor', status: AccountStatus.APPROVED },
      { email: 'pending-tutor-a@jll-demo.local', tutorId: 'TUT-0103', name: 'Pending Tutor', status: AccountStatus.PENDING },
      { email: 'tutor1@jll-demo.local', legacyEmail: 'staff1@jll-demo.local', tutorId: 'STF-1001', name: 'Development Tutor One', status: AccountStatus.APPROVED },
      { email: 'tutor2@jll-demo.local', legacyEmail: 'staff2@jll-demo.local', tutorId: 'STF-1002', name: 'Development Tutor Two', status: AccountStatus.APPROVED },
      { email: 'pending-tutor@jll-demo.local', legacyEmail: 'pending-staff@jll-demo.local', tutorId: 'STF-1003', name: 'Pending Tutor', status: AccountStatus.PENDING },
    ],
    students: [
    { studentId: 'STU-1001', email: 'pending1@jll-demo.local', name: 'Pending Student One', status: AccountStatus.PENDING },
    { studentId: 'STU-1002', email: 'pending2@jll-demo.local', name: 'Pending Student Two', status: AccountStatus.PENDING },
    { studentId: 'STU-1003', email: 'approved1@jll-demo.local', name: 'Approved Student One', status: AccountStatus.APPROVED, learnerCategory: LearnerCategory.COLLEGE, demoProfile: { aadhaar: '200000000009', apaarId: '000000000001', educationYear: 'Year 2', course: 'Computer Science' } },
    { studentId: 'STU-1004', email: 'approved2@jll-demo.local', name: 'Approved Student Two', status: AccountStatus.APPROVED, learnerCategory: LearnerCategory.SCHOOL, demoProfile: { aadhaar: '200000000013', apaarId: '000000000002', educationYear: 'Year 1', course: 'Mathematics' } },
    { studentId: 'STU-1005', email: 'rejected@jll-demo.local', name: 'Rejected Student', status: AccountStatus.REJECTED },
    { studentId: 'STU-1006', email: 'pending3@jll-demo.local', name: 'Additional Pending Student', status: AccountStatus.PENDING },
    { studentId: 'STU-1007', email: 'demo-expired@jll-demo.local', name: 'Demo Expired Student', status: AccountStatus.APPROVED },
    { studentId: 'STU-1008', email: 'demo-multi-period@jll-demo.local', name: 'Demo Multi Period Student', status: AccountStatus.APPROVED },
    { studentId: 'STU-1009', email: 'demo-unsubscribed@jll-demo.local', name: 'Demo Unsubscribed Student', status: AccountStatus.APPROVED },
    { studentId: 'STU-1010', email: 'demo-extra@jll-demo.local', name: 'Demo Extra Student', status: AccountStatus.APPROVED },
    ],
  });
  const secondSeed = await seedTenant({ ...secondOrganization, code: secondOrganization.code }, passwordHash, {
    adminEmail: 'orgadmin@northstar.local',
    tutors: [
      { email: 'tutor-a@northstar.local', tutorId: 'TUT-2003', name: 'Northstar Tutor Three', status: AccountStatus.APPROVED },
      { email: 'tutor-b@northstar.local', tutorId: 'TUT-2004', name: 'Northstar Tutor Four', status: AccountStatus.APPROVED },
      { email: 'tutor@northstar.local', legacyEmail: 'staff@northstar.local', tutorId: 'STF-2001', name: 'Northstar Tutor', status: AccountStatus.APPROVED },
      { email: 'tutor2@northstar.local', legacyEmail: 'staff2@northstar.local', tutorId: 'STF-2002', name: 'Northstar Tutor Two', status: AccountStatus.APPROVED },
    ],
    students: [
    { studentId: 'STU-1001', email: 'student1@northstar.local', name: 'Northstar Student One', status: AccountStatus.APPROVED, learnerCategory: LearnerCategory.COLLEGE, demoProfile: { aadhaar: '200000000021', apaarId: '000000000003', educationYear: 'Year 1', course: 'Environmental Science' } },
    { studentId: 'NST-2002', email: 'student2@northstar.local', name: 'Northstar Student Two', status: AccountStatus.PENDING },
    ],
  });
  await seedLearningGames(prisma);
  await seedCourses(prisma, primaryOrganization, primarySeed.admin, primarySeed.tutors, primarySeed.students);
  await seedCourses(prisma, secondOrganization, secondSeed.admin, secondSeed.tutors, secondSeed.students);
  await seedLegacyOrganizationCourses(prisma, superAdmin);
  await seedSelfCourseCatalog(selfOrganization, superAdmin, passwordHash);
  await seedDemoPayments(prisma, { id: primaryOrganization.id, code: primaryOrganization.code }, primarySeed.students);
  await seedDemoPayments(prisma, { id: secondOrganization.id, code: secondOrganization.code }, secondSeed.students);
  await seedLibrarySamples(prisma, primaryOrganization, primarySeed.tutors);
  await seedLibrarySamples(prisma, secondOrganization, secondSeed.tutors);
  const [selfOwner, brandingOwner, ownerCount] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { code: 'SELF' }, select: { isSystem: true, isPlatformOwner: true } }),
    prisma.organization.findUniqueOrThrow({ where: { code: 'jll-demo' }, select: { isPlatformOwner: true } }),
    prisma.organization.count({ where: { isPlatformOwner: true } }),
  ]);
  if (!selfOwner.isSystem || selfOwner.isPlatformOwner || !brandingOwner.isPlatformOwner || ownerCount !== 1) {
    throw new Error('Seed invariant failed: SELF must remain system-only and jll-demo must remain the sole platform owner');
  }
  if (process.env.NODE_ENV !== 'production') {
    await seedCompletedCourseSamples(prisma, primaryOrganization, primarySeed.admin, primarySeed.tutors, primarySeed.students);
    await seedCompletedCourseSamples(prisma, secondOrganization, secondSeed.admin, secondSeed.tutors, secondSeed.students);
    await seedDashboardWidgetSamples(prisma, primaryOrganization, primarySeed.students);
    await seedDashboardWidgetSamples(prisma, secondOrganization, secondSeed.students);
  }

  console.log('\n=== DEVELOPMENT-ONLY SEED CREDENTIALS ===');
  console.log(`Password for all seeded accounts: ${developmentPassword}`);
  console.log(`SUPER_ADMIN: ${superAdminUsername} / ${superAdminPassword} (email ${superAdminEmail}, no organization code)`);
  console.log(`SUPER_ADMIN 2: JIT_Admin_2 / ${superAdminPassword} (email admin2@jishnu.local, no organization code)`);
  console.log(`COMPANY_ADMIN: COMP_Admin_1 / ${developmentPassword} (email companyadmin1@jishnu.local, no organization code)`);
  console.log(`COMPANY_ADMIN 2: COMP_Admin_2 / ${developmentPassword} (email companyadmin2@jishnu.local, no organization code)`);
  console.log('Jishnu Learning Labs Demo organization code: jll-demo');
  console.log('ORG_ADMIN: orgadmin@jll-demo.local, orgadmin2@jll-demo.local');
  console.log('TUTOR accounts: tutor-a@jll-demo.local (TUT-0101), tutor-b@jll-demo.local (TUT-0102)');
  console.log('PENDING TUTOR: pending-tutor-a@jll-demo.local (TUT-0103)');
  console.log('TUTOR: STF-1001 (tutor1@jll-demo.local), STF-1002 (tutor2@jll-demo.local), pending STF-1003 (pending-tutor@jll-demo.local)');
  console.log('STUDENTS: pending STU-1001/STU-1002/STU-1006; approved STU-1003/STU-1004; rejected STU-1005');
  console.log('Northstar Academy organization code: northstar-academy');
  console.log('Northstar ORG_ADMIN: orgadmin@northstar.local');
  console.log('Northstar TUTORS: tutor-a@northstar.local (TUT-2003), tutor-b@northstar.local (TUT-2004), tutor@northstar.local (STF-2001), tutor2@northstar.local (STF-2002); STUDENTS: STU-1001 / NST-2002');
  console.log('Do not use these credentials outside local development.');

}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error: unknown) => {
    console.error('Seed failed:', error);
    process.exitCode = 1;
  }).finally(async () => prisma.$disconnect());
}
