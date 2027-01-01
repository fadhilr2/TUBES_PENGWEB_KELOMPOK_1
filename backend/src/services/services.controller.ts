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
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CatalogQuery, ServiceDto } from '../common/dto';
import { AuthRequest, Public, Roles } from '../auth/access';
import { ServicesService } from './services.service';
import { AiSearchDto } from './services.dto';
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
  @Post('services/ai-search')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiSecurity({ cookie: [], csrf: [] })
  @ApiOperation({ summary: 'Find catalog services that match a need with Gemini' })
  @ApiResponse({
    status: 200,
    schema: {
      example: {
        data: { results: [{ serviceId: 't2', reason: 'Cocok untuk logo kedai kopi.' }] },
      },
    },
  })
  @ApiResponse({ status: 400, description: 'Invalid need.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 429, description: 'Too many AI searches.' })
  @ApiResponse({ status: 502, description: 'Gemini returned an invalid result.' })
  @ApiResponse({ status: 503, description: 'Gemini is unavailable.' })
  @ApiResponse({ status: 504, description: 'Gemini did not respond in time.' })
  aiSearch(@Body() body: AiSearchDto, @Req() request: AuthRequest) {
    return this.services.aiSearch(request.user.id, body.need);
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
