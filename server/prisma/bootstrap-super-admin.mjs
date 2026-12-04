import 'dotenv/config';
import process from 'node:process';
import bcrypt from 'bcrypt';
import { AccountStatus, PrismaClient, Role } from '@prisma/client';

const prisma = new PrismaClient();

function requiredValue(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} must be set as a deployment secret or environment variable`);
  return value;
}

async function main() {
  const username = process.env.SUPER_ADMIN_USERNAME?.trim() || 'JIT_Admin';
  const email = requiredValue('SUPER_ADMIN_EMAIL').toLowerCase();
  const password = requiredValue('SUPER_ADMIN_PASSWORD');

  if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) {
    throw new Error('SUPER_ADMIN_USERNAME must be 3-40 characters using letters, numbers, dot, underscore, or hyphen');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('SUPER_ADMIN_EMAIL must be a valid email address');
  }
  if (password.length < 8 || password.length > 128) {
    throw new Error('SUPER_ADMIN_PASSWORD must be between 8 and 128 characters');
  }

  const [usernameAccount, emailAccount] = await Promise.all([
    prisma.user.findFirst({ where: { username: { equals: username, mode: 'insensitive' } } }),
    prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, organizationId: null } }),
  ]);
  for (const account of [usernameAccount, emailAccount]) {
    if (account && (account.organizationId !== null || account.role !== Role.SUPER_ADMIN)) {
      throw new Error('The configured username or email already belongs to a non-Super Admin account');
    }
  }
  if (usernameAccount && emailAccount && usernameAccount.id !== emailAccount.id) {
    throw new Error('The configured username and email belong to different Super Admin accounts');
  }

  const existing = usernameAccount ?? emailAccount;
  const passwordHash = await bcrypt.hash(password, 12);
  const result = await prisma.$transaction(async (tx) => {
    const user = existing
      ? await tx.user.update({
        where: { id: existing.id },
        data: {
          username,
          email,
          name: username,
          passwordHash,
          role: Role.SUPER_ADMIN,
          status: AccountStatus.APPROVED,
          isActive: true,
          rejectionReason: null,
          mustChangePassword: false,
          approvedAt: existing.approvedAt ?? new Date(),
        },
      })
      : await tx.user.create({
        data: {
          username,
          email,
          name: username,
          passwordHash,
          role: Role.SUPER_ADMIN,
          status: AccountStatus.APPROVED,
          isActive: true,
          mustChangePassword: false,
          approvedAt: new Date(),
        },
      });

    await tx.auditLog.create({
      data: {
        action: existing ? 'SUPER_ADMIN_CREDENTIALS_ROTATED' : 'SUPER_ADMIN_BOOTSTRAPPED',
        targetType: 'User',
        targetId: user.id,
        metadata: { username },
      },
    });
    return user;
  });

  process.stdout.write(`Super Admin ${result.username} is ready. Password was not printed.\n`);
}

main()
  .catch((error) => {
    process.stderr.write(`Super Admin bootstrap failed: ${error instanceof Error ? error.message : 'Unknown error'}\n`);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
