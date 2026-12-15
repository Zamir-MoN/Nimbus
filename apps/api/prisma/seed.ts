import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { DEFAULT_TOOL_DEFINITIONS } from '@nimbus/shared';

const prisma = new PrismaClient();

async function main() {
  const email = process.env.NIMBUS_OWNER_EMAIL || 'owner@nimbus.local';
  const name = process.env.NIMBUS_OWNER_NAME || 'Owner';
  const password = process.env.NIMBUS_OWNER_PASSWORD || 'ChangeMeToAStrongPassword!123';

  const existingUser = await prisma.user.findUnique({ where: { email } });

  if (!existingUser) {
    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    const user = await prisma.user.create({
      data: {
        email,
        name,
        passwordHash,
      },
    });

    await prisma.appSetting.create({
      data: {
        userId: user.id,
      },
    });

    console.log(`[Seed] Created owner account: ${email}`);
  } else {
    console.log(`[Seed] Owner account already exists: ${email}`);
  }

  for (const tool of DEFAULT_TOOL_DEFINITIONS) {
    await prisma.toolRegistry.upsert({
      where: { id: tool.id },
      update: {
        name: tool.name,
        description: tool.description,
        icon: tool.icon,
        category: tool.category,
        runsOn: tool.runsOn,
        enabled: tool.enabled,
        requiresPermissionNote: tool.requiresPermissionNote ?? null,
      },
      create: {
        id: tool.id,
        name: tool.name,
        description: tool.description,
        icon: tool.icon,
        category: tool.category,
        runsOn: tool.runsOn,
        enabled: tool.enabled,
        requiresPermissionNote: tool.requiresPermissionNote ?? null,
      },
    });
  }
  await prisma.toolRegistry.deleteMany({
    where: {
      id: { notIn: DEFAULT_TOOL_DEFINITIONS.map((t) => t.id) },
    },
  });
  console.log(`[Seed] Synced ${DEFAULT_TOOL_DEFINITIONS.length} tools to ToolRegistry`);

  const existingPrimaryServer = await prisma.serverConfig.findFirst({
    where: { isPrimary: true },
  });

  if (!existingPrimaryServer) {
    await prisma.serverConfig.create({
      data: {
        name: 'NIMBUS Host',
        host: 'localhost',
        port: 4000,
        isPrimary: true,
        lastStatus: 'online',
      },
    });
    console.log('[Seed] Created primary ServerConfig');
  }
}

main()
  .catch((err) => {
    console.error('[Seed] Error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
