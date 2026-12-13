import { prisma } from '@/app/lib/prisma';
import { config } from '@/app/config';
import { hashPassword } from '@/app/utils/crypto';

let seedPromise: Promise<void> | null = null;

async function seedSuperAdminIfMissing(): Promise<void> {
  const { email, username, name, password } = config.superAdmin;
  if (!email || !password) return;

  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ email }, { username }, { role: 'SUPERADMIN' }],
    },
    select: { id: true, passwordHash: true },
  });

  if (existing) {
    // Upgrade legacy non-bcrypt hash (e.g. from pre-refactor scrypt seed) to bcrypt
    if (!existing.passwordHash.startsWith('$2')) {
      await prisma.user.update({
        where: { id: existing.id },
        data: { passwordHash: await hashPassword(password) },
      });
      console.log(`[bootstrap] Upgraded SUPERADMIN password hash to bcrypt (${email})`);
    }
    return;
  }

  await prisma.user.create({
    data: {
      username,
      email,
      name,
      passwordHash: await hashPassword(password),
      role: 'SUPERADMIN',
      roleName: 'System Super Admin',
      factory: 'Regards Fashion Ltd.',
      isActive: true,
    },
  });

  console.log(`[bootstrap] Auto-seeded SUPERADMIN (${email})`);
}

export async function ensureSuperAdmin(): Promise<void> {
  if (!seedPromise) {
    seedPromise = seedSuperAdminIfMissing().catch((err) => {
      seedPromise = null;
      console.error('[bootstrap] SuperAdmin auto-seed failed:', err);
    });
  }
  await seedPromise;
}
