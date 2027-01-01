import { AccountStatus, OrderStatus, Prisma, PrismaClient, Role } from '@prisma/client';
import { hash } from 'argon2';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

interface DemoFixtureUser {
  id: string;
  name: string;
  email: string;
  role: string;
  location: string;
  balance: number;
  avatar?: string;
  password: string;
  status: string;
  skills?: string;
  experience?: string;
  createdAt: string;
}

interface DemoFixtureService {
  id: string;
  ownerId: string;
  title: string;
  category: string;
  description: string;
  days: number;
  portfolioUrl?: string;
  image: string;
  hidden?: boolean;
  createdAt: string;
  location?: string;
  packages: Array<{ id?: string; name: string; description?: string; price: number }>;
}

interface DemoFixture {
  users: DemoFixtureUser[];
  services: DemoFixtureService[];
  orders: Array<Record<string, unknown>>;
  reviews: Array<Record<string, unknown>>;
  favorites: Record<string, string[]>;
  recent: Record<string, string[]>;
  logs: Array<Record<string, unknown>>;
}

function resolveFixturePath() {
  const candidates = [
    path.resolve(__dirname, '../../prisma/fixtures/demo.json'),
    path.resolve(process.cwd(), 'prisma/fixtures/demo.json'),
    path.resolve(process.cwd(), 'backend/prisma/fixtures/demo.json'),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    throw new Error(`Demo fixture not found. Checked: ${candidates.join(', ')}`);
  }
  return found;
}

export async function seedDemoData(database = new PrismaClient()) {
  if (process.env.NODE_ENV === 'production' && process.env.DEMO_SEED_ENABLED === 'false') {
    throw new Error('Demo seed is disabled in production');
  }
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.PAYMENT_DEMO_ENABLED === 'false' &&
    process.env.DEMO_SEED_ENABLED !== 'true'
  ) {
    throw new Error('Demo seed is disabled when PAYMENT_DEMO_ENABLED=false');
  }

  const fixture = JSON.parse(readFileSync(resolveFixturePath(), 'utf8')) as DemoFixture;
  const hashes = new Map<string, string>();
  for (const user of fixture.users) {
    if (!hashes.has(user.password)) {
      hashes.set(user.password, await hash(user.password));
    }
  }

  await database.$transaction(
    async (tx) => {
      const userIdMap = new Map<string, string>();
      let createdUsers = 0;

      for (const u of fixture.users) {
        const email = u.email.toLowerCase();
        const existing = await tx.user.findFirst({
          where: { OR: [{ email }, { id: u.id }] },
          select: { id: true },
        });
        if (existing) {
          userIdMap.set(u.id, existing.id);
          continue;
        }
        const created = await tx.user.create({
          data: {
            id: u.id,
            name: u.name,
            email,
            passwordHash: hashes.get(u.password)!,
            role: u.role as Role,
            status: u.status as AccountStatus,
            location: u.location,
            balance: BigInt(u.balance),
            avatar: u.avatar || '',
            skills: u.skills || '',
            experience: u.experience || '',
            createdAt: new Date(u.createdAt),
          },
        });
        await tx.balanceEntry.create({
          data: {
            userId: created.id,
            amount: BigInt(u.balance),
            kind: 'opening',
            operationKey: `opening:${created.id}`,
          },
        });
        userIdMap.set(u.id, created.id);
        createdUsers++;
      }

      let createdServices = 0;
      if ((await tx.service.count()) === 0) {
        for (const s of fixture.services) {
          const { packages, location: _location, ...data } = s;
          await tx.service.create({
            data: {
              ...data,
              ownerId: userIdMap.get(s.ownerId) || s.ownerId,
              createdAt: new Date(s.createdAt),
              packages: {
                create: packages.map((p, position) => ({ ...p, position })),
              },
            },
          });
          createdServices++;
        }

        if ((await tx.order.count()) === 0) {
          for (const o of fixture.orders) {
            const buyerId = String(o.buyerId);
            const sellerId = String(o.sellerId);
            const adminId = o.adminId ? String(o.adminId) : null;
            const data: Record<string, unknown> = {
              ...o,
              buyerId: userIdMap.get(buyerId) || buyerId,
              sellerId: userIdMap.get(sellerId) || sellerId,
              adminId: adminId ? userIdMap.get(adminId) || adminId : null,
              status: o.status as OrderStatus,
              attachments: o.attachments as Prisma.InputJsonValue,
            };
            for (const key of [
              'createdAt',
              'paymentAttemptAt',
              'paidAt',
              'deliveredAt',
              'reviewedByBuyerAt',
              'closedAt',
            ]) {
              if (data[key]) {
                data[key] = new Date(String(data[key]));
              }
            }
            await tx.order.create({ data: data as Prisma.OrderUncheckedCreateInput });
          }
        }

        if ((await tx.review.count()) === 0) {
          for (const r of fixture.reviews) {
            const userId = String(r.userId);
            await tx.review.create({
              data: {
                ...(r as Prisma.ReviewUncheckedCreateInput),
                userId: userIdMap.get(userId) || userId,
                createdAt: new Date(String(r.createdAt)),
              },
            });
          }
        }

        for (const [rawUserId, ids] of Object.entries(fixture.favorites)) {
          const userId = userIdMap.get(rawUserId) || rawUserId;
          for (const serviceId of ids) {
            await tx.favorite.upsert({
              where: { userId_serviceId: { userId, serviceId } },
              create: { userId, serviceId },
              update: {},
            });
          }
        }

        for (const [rawUserId, ids] of Object.entries(fixture.recent)) {
          const userId = userIdMap.get(rawUserId) || rawUserId;
          for (const [position, serviceId] of ids.entries()) {
            await tx.recentView.upsert({
              where: { userId_serviceId: { userId, serviceId } },
              create: { userId, serviceId, viewedAt: new Date(Date.now() - position) },
              update: {},
            });
          }
        }

        if ((await tx.activityLog.count()) === 0) {
          for (const row of fixture.logs) {
            const actorId = row.actorId ? String(row.actorId) : null;
            await tx.activityLog.create({
              data: {
                ...(row as Prisma.ActivityLogUncheckedCreateInput),
                actorId: actorId ? userIdMap.get(actorId) || actorId : null,
                createdAt: new Date(String(row.createdAt)),
              },
            });
          }
        }
      }

      if (createdUsers === 0 && createdServices === 0) {
        console.log('Database already contains demo data; seed skipped without changes.');
      } else {
        console.log(`Seed applied: ${createdUsers} users, ${createdServices} services.`);
      }
    },
    { timeout: 30000, isolationLevel: 'Serializable' },
  );
}
