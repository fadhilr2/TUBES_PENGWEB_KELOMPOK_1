import { Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { DatabaseService } from '../database/database.service';
import { CatalogQuery, PageQuery, ServiceDto } from '../common/dto';
import {
  available,
  conflict,
  FINAL,
  log,
  missing,
  paginate,
  serviceDto,
  serviceInclude,
  fail,
} from '../common/domain';

export function safeUrl(value: string, internal = false) {
  if (!value) {
    return '';
  }
  if (internal && /^\/(?!\/)[a-zA-Z0-9/_ .-]+$/.test(value) && !value.includes('..')) {
    return value;
  }
  try {
    const parsed = new URL(value);
    if (['http:', 'https:'].includes(parsed.protocol)) {
      return parsed.href;
    }
  } catch {}
  return fail('Gunakan URL http/https yang valid.');
}

function getMinimumPrice(packages: { price: number }[]) {
  let minimum = Infinity;
  for (const servicePackage of packages) {
    if (servicePackage.price < minimum) {
      minimum = servicePackage.price;
    }
  }
  return minimum;
}

@Injectable()
export class ServicesService {
  constructor(private readonly database: DatabaseService) {}

  async list(query: CatalogQuery, ownerId?: string, admin = false) {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      fail('Rentang harga tidak valid.');
    }
    let where: Prisma.ServiceWhereInput = available;
    if (admin) {
      where = { deletedAt: null };
    } else if (ownerId) {
      where = { deletedAt: null, ownerId };
    }
    const rows = await this.database.service.findMany({
      where,
      include: serviceInclude,
    });
    const items = [];
    for (const row of rows) {
      const service = serviceDto(row);
      if (query.category && service.category !== query.category) {
        continue;
      }
      if (query.location && service.location !== query.location) {
        continue;
      }
      if (query.q) {
        const searchText =
          `${service.title} ${service.description} ${service.owner.name} ${service.location}`.toLowerCase();
        if (!searchText.includes(query.q.toLowerCase())) {
          continue;
        }
      }
      const price = getMinimumPrice(service.packages);
      if (query.minPrice !== undefined && price < query.minPrice) {
        continue;
      }
      if (query.maxPrice !== undefined && price > query.maxPrice) {
        continue;
      }
      items.push(service);
    }
    items.sort(function compareServices(first, second) {
      let difference = second.rating - first.rating;
      if (query.sort === 'harga-asc') {
        difference = getMinimumPrice(first.packages) - getMinimumPrice(second.packages);
      } else if (query.sort === 'harga-desc') {
        difference = getMinimumPrice(second.packages) - getMinimumPrice(first.packages);
      }
      if (difference) {
        return difference;
      }
      return first.id.localeCompare(second.id);
    });
    return paginate(items, query);
  }

  async detail(id: string, ownerId?: string, admin = false) {
    let where: Prisma.ServiceWhereInput = { id, ...available };
    if (admin) {
      where = { id, deletedAt: null };
    } else if (ownerId) {
      where = { id, deletedAt: null, ownerId };
    }
    const service = await this.database.service.findFirst({
      where,
      include: serviceInclude,
    });
    if (!service) {
      missing();
    }
    return serviceDto(service);
  }

  async save(ownerId: string, body: ServiceDto, id?: string) {
    const names: string[] = [];
    const ids: string[] = [];
    for (const servicePackage of body.packages) {
      const name = servicePackage.name.toLowerCase();
      if (names.includes(name)) {
        fail('Nama paket tidak boleh sama.');
      }
      names.push(name);
      if (servicePackage.id) {
        if (ids.includes(servicePackage.id)) {
          fail('ID paket tidak boleh sama.');
        }
        ids.push(servicePackage.id);
      }
    }
    const portfolioUrl = safeUrl(body.portfolioUrl || '');
    const image = safeUrl(body.image || '/assets/images/studio-website.webp', true);
    return this.database.transaction(async (transaction) => {
      let current = null;
      if (id) {
        current = await transaction.service.findFirst({ where: { id, ownerId, deletedAt: null } });
      }
      if (id && !current) {
        missing();
      }
      const serviceData = {
        title: body.title,
        category: body.category,
        description: body.description,
        days: body.days,
        portfolioUrl,
        image,
      };
      let service;
      if (current) {
        service = await transaction.service.update({
          where: { id: current.id },
          data: serviceData,
        });
      } else {
        service = await transaction.service.create({ data: { ownerId, ...serviceData } });
      }
      await transaction.servicePackage.updateMany({
        where: { serviceId: service.id },
        data: { active: false },
      });
      for (const [position, servicePackage] of body.packages.entries()) {
        let existing = null;
        if (servicePackage.id) {
          existing = await transaction.servicePackage.findUnique({
            where: { id: servicePackage.id },
          });
        }
        if (existing && existing.serviceId !== service.id) {
          fail('Paket bukan milik jasa ini.');
        }
        const data = {
          name: servicePackage.name,
          description: servicePackage.description || '',
          price: servicePackage.price,
          position,
          active: true,
        };
        if (existing) {
          await transaction.servicePackage.update({ where: { id: existing.id }, data });
        } else {
          await transaction.servicePackage.create({ data: { ...data, serviceId: service.id } });
        }
      }
      await log(
        transaction,
        ownerId,
        id ? 'jasa_diperbarui' : 'jasa_ditambahkan',
        `Jasa ${service.title} disimpan.`,
      );
      return serviceDto(
        await transaction.service.findUniqueOrThrow({
          where: { id: service.id },
          include: serviceInclude,
        }),
      );
    });
  }

  async remove(id: string, userId: string, role: Role) {
    await this.database.transaction(async (transaction) => {
      const where: Prisma.ServiceWhereInput = { id, deletedAt: null };
      if (role !== 'admin') {
        where.ownerId = userId;
      }
      const service = await transaction.service.findFirst({
        where,
      });
      if (!service) {
        missing();
      }
      if (
        await transaction.order.count({ where: { serviceId: id, status: { notIn: [...FINAL] } } })
      ) {
        conflict('Jasa masih memiliki pesanan aktif.');
      }
      await transaction.service.update({ where: { id }, data: { deletedAt: new Date() } });
      await transaction.favorite.deleteMany({ where: { serviceId: id } });
      await transaction.recentView.deleteMany({ where: { serviceId: id } });
      await log(transaction, userId, 'jasa_dihapus', `Jasa ${service.title} dihapus.`);
    });
  }

  async moderate(id: string, hidden: boolean, adminId: string) {
    return this.database.transaction(async (transaction) => {
      if (!(await transaction.service.findFirst({ where: { id, deletedAt: null } }))) {
        missing();
      }
      await transaction.service.update({ where: { id }, data: { hidden } });
      await log(
        transaction,
        adminId,
        hidden ? 'jasa_disembunyikan' : 'jasa_ditampilkan',
        `Visibilitas jasa ${id} diperbarui.`,
      );
      return { id, hidden };
    });
  }

  async favorites(userId: string, query: PageQuery) {
    const rows = await this.database.favorite.findMany({
      where: { userId, service: available },
      include: { service: { include: serviceInclude } },
    });
    return paginate(
      rows.map((row) => serviceDto(row.service)),
      query,
    );
  }

  async favorite(userId: string, serviceId: string, enabled: boolean) {
    await this.database.transaction(async (transaction) => {
      if (enabled) {
        if (!(await transaction.service.findFirst({ where: { id: serviceId, ...available } }))) {
          missing();
        }
        await transaction.favorite.upsert({
          where: { userId_serviceId: { userId, serviceId } },
          create: { userId, serviceId },
          update: {},
        });
      } else {
        await transaction.favorite.deleteMany({ where: { userId, serviceId } });
      }
    });
    return { favorite: enabled };
  }

  async recent(userId: string) {
    const rows = await this.database.recentView.findMany({
      where: { userId, service: available },
      orderBy: { viewedAt: 'desc' },
      take: 12,
      include: { service: { include: serviceInclude } },
    });
    return rows.map((row) => serviceDto(row.service));
  }

  async view(userId: string, serviceId: string) {
    await this.database.transaction(async (transaction) => {
      if (!(await transaction.service.findFirst({ where: { id: serviceId, ...available } }))) {
        missing();
      }
      await transaction.recentView.upsert({
        where: { userId_serviceId: { userId, serviceId } },
        create: { userId, serviceId },
        update: { viewedAt: new Date() },
      });
      const remove = await transaction.recentView.findMany({
        where: { userId },
        orderBy: [{ viewedAt: 'desc' }, { serviceId: 'asc' }],
        skip: 12,
      });
      if (remove.length) {
        await transaction.recentView.deleteMany({
          where: { userId, serviceId: { in: remove.map((recentView) => recentView.serviceId) } },
        });
      }
    });
    return { success: true };
  }
}
