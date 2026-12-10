import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { AuthRequest, Roles } from '../auth/access';
import {
  AdminDecisionDto,
  AdminUserDto,
  AdminUserPatchDto,
  CatalogQuery,
  LogQuery,
  ModerationDto,
  OrderQuery,
  PageQuery,
} from '../common/dto';
import { UsersService } from '../users/users.service';
import { ServicesService } from '../services/services.service';
import { OrdersService } from '../orders/orders.service';
import { DatabaseService } from '../database/database.service';
import { fail, publicUserSelect } from '../common/domain';

@ApiTags('Administration')
@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly users: UsersService,
    private readonly services: ServicesService,
    private readonly orders: OrdersService,
    private readonly database: DatabaseService,
  ) {}
  @Get('summary') async summary() {
    const [users, services, orders, logs] = await this.database.$transaction([
      this.database.user.findMany({
        where: { deletedAt: null },
        select: { role: true, status: true },
      }),
      this.database.service.findMany({ where: { deletedAt: null }, select: { hidden: true } }),
      this.database.order.findMany({
        select: { status: true, price: true, fee: true, total: true },
      }),
      this.database.activityLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { actor: { select: publicUserSelect } },
      }),
    ]);
    const latestLogs = [];
    for (const activity of logs) {
      let actorName = 'Sistem';
      if (activity.actor) {
        actorName = activity.actor.name;
        if (activity.actor.deletedAt) {
          actorName = 'Akun dihapus';
        }
      }
      latestLogs.push({
        id: activity.id,
        actorId: activity.actorId,
        action: activity.action,
        details: activity.details,
        createdAt: activity.createdAt,
        actorName,
      });
    }
    const summary = {
      userCount: users.length,
      providerCount: 0,
      blockedCount: 0,
      serviceCount: services.length,
      visibleCount: 0,
      hiddenCount: 0,
      waitingPaymentCount: 0,
      inProgressCount: 0,
      orderCount: orders.length,
      pendingCount: 0,
      completedCount: 0,
      refundedCount: 0,
      completedValue: 0,
      feeRevenue: 0,
      latestLogs,
    };
    for (const user of users) {
      if (user.role === 'penyedia') {
        summary.providerCount++;
      }
      if (user.status === 'diblokir') {
        summary.blockedCount++;
      }
    }
    for (const service of services) {
      if (service.hidden) {
        summary.hiddenCount++;
      } else {
        summary.visibleCount++;
      }
    }
    for (const order of orders) {
      if (order.status === 'menunggu_pembayaran') {
        summary.waitingPaymentCount++;
      }
      if (order.status === 'dibayar' || order.status === 'dikirim') {
        summary.inProgressCount++;
      }
      if (order.status === 'menunggu_admin') {
        summary.pendingCount++;
      }
      if (order.status === 'direfund') {
        summary.refundedCount++;
      }
      if (order.status === 'selesai') {
        summary.completedCount++;
        summary.completedValue += order.price;
        summary.feeRevenue += order.fee;
      }
    }
    return summary;
  }
  @Get('orders') listOrders(@Query() query: OrderQuery, @Req() request: AuthRequest) {
    return this.orders.list(request.user, query, true);
  }
  @Get('orders/:id') detail(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.orders.detail(id, request.user, true);
  }
  @Post('orders/:id/review') @HttpCode(200) review(
    @Param('id') id: string,
    @Body() body: AdminDecisionDto,
    @Req() request: AuthRequest,
  ) {
    return this.orders.review(id, request.user.id, body.approve);
  }
  @Get('users') listUsers(@Query() query: PageQuery) {
    return this.users.list(query);
  }
  @Post('users') create(@Body() body: AdminUserDto, @Req() request: AuthRequest) {
    return this.users.save(request.user.id, body);
  }
  @Patch('users/:id') update(
    @Param('id') id: string,
    @Body() body: AdminUserPatchDto,
    @Req() request: AuthRequest,
  ) {
    return this.users.save(request.user.id, body, id);
  }
  @Delete('users/:id') @HttpCode(204) removeUser(
    @Param('id') id: string,
    @Req() request: AuthRequest,
  ) {
    return this.users.remove(id, request.user.id);
  }
  @Get('services') listServices(@Query() query: CatalogQuery) {
    return this.services.list(query, undefined, true);
  }
  @Get('services/:id') serviceDetail(@Param('id') id: string) {
    return this.services.detail(id, undefined, true);
  }
  @Patch('services/:id/moderation') moderate(
    @Param('id') id: string,
    @Body() body: ModerationDto,
    @Req() request: AuthRequest,
  ) {
    return this.services.moderate(id, body.hidden, request.user.id);
  }
  @Delete('services/:id') @HttpCode(204) removeService(
    @Param('id') id: string,
    @Req() request: AuthRequest,
  ) {
    return this.services.remove(id, request.user.id, request.user.role);
  }
  @Get('logs') async logs(@Query() query: LogQuery) {
    for (const date of [query.from, query.to]) {
      if (
        date &&
        (Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
      ) {
        fail('Tanggal filter tidak valid.');
      }
    }
    const where: Prisma.ActivityLogWhereInput = {};
    if (query.actorId) {
      where.actorId = query.actorId;
    }
    if (query.action) {
      where.action = query.action;
    }
    if (query.q) {
      where.details = { contains: query.q, mode: 'insensitive' };
    }
    const dateFilter: Prisma.DateTimeFilter = {};
    if (query.from) {
      dateFilter.gte = new Date(query.from);
    }
    if (query.to) {
      dateFilter.lt = new Date(new Date(query.to).getTime() + 86400000);
    }
    if (query.from || query.to) {
      where.createdAt = dateFilter;
    }
    const [rows, total] = await this.database.$transaction([
      this.database.activityLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        include: { actor: { select: publicUserSelect } },
      }),
      this.database.activityLog.count({ where }),
    ]);
    const activities = [];
    for (const activity of rows) {
      let actorName = 'Sistem';
      if (activity.actor) {
        actorName = activity.actor.name;
        if (activity.actor.deletedAt) {
          actorName = 'Akun dihapus';
        }
      }
      activities.push({
        id: activity.id,
        actorId: activity.actorId,
        action: activity.action,
        details: activity.details,
        createdAt: activity.createdAt,
        actorName,
      });
    }
    return {
      data: activities,
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
  }
}
