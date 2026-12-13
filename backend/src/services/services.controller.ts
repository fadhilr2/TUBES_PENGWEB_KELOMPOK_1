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
import { CatalogQuery, ServiceDto } from '../common/dto';
import { AuthRequest, Public, Roles } from '../auth/access';
import { ServicesService } from './services.service';
import { CATEGORIES } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { available } from '../common/domain';

@ApiTags('Services')
@Controller()
export class ServicesController {
  constructor(
    private readonly services: ServicesService,
    private readonly database: DatabaseService,
  ) {}
  @Public() @Get('catalog/meta') async meta() {
    const services = await this.database.service.findMany({
      where: available,
      select: { owner: { select: { location: true } } },
    });
    return {
      categories: CATEGORIES,
      locations: [...new Set(services.map((s) => s.owner.location))].sort(),
    };
  }
  @Public() @Get('services') list(@Query() query: CatalogQuery) {
    return this.services.list(query);
  }
  @Public() @Get('services/:id') detail(@Param('id') id: string) {
    return this.services.detail(id);
  }
  @Roles('penyedia') @Post('services') create(
    @Body() body: ServiceDto,
    @Req() request: AuthRequest,
  ) {
    return this.services.save(request.user.id, body);
  }
  @Roles('penyedia') @Patch('services/:id') update(
    @Param('id') id: string,
    @Body() body: ServiceDto,
    @Req() request: AuthRequest,
  ) {
    return this.services.save(request.user.id, body, id);
  }
  @Roles('penyedia') @Delete('services/:id') @HttpCode(204) remove(
    @Param('id') id: string,
    @Req() request: AuthRequest,
  ) {
    return this.services.remove(id, request.user.id, request.user.role);
  }
}
