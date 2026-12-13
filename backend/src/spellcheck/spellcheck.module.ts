import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  HttpCode,
  HttpException,
  Injectable,
  Module,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { AuthRequest, Roles } from '../auth/access';
import { SpellCheckDto } from './spellcheck.dto';
import { SpellCheckService } from './spellcheck.service';

@Injectable()
export class SpellCheckRateGuard implements CanActivate {
  private readonly hits = new Map<string, number[]>();
  private readonly windowMs = 60 * 1000;
  private readonly limit = 10;

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const key = request.user?.id || request.ip || 'anonymous';
    const now = Date.now();
    const recent = (this.hits.get(key) || []).filter((timestamp) => now - timestamp < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      throw new HttpException(
        { code: 'RATE_LIMIT', message: 'Terlalu banyak percobaan. Coba lagi nanti.' },
        429,
      );
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}

@ApiTags('SpellCheck')
@Controller('spellcheck')
export class SpellCheckController {
  constructor(private readonly spellCheck: SpellCheckService) {}

  @Post()
  @HttpCode(200)
  @Roles('penyedia')
  @UseGuards(SpellCheckRateGuard)
  @ApiBearerAuth()
  @ApiSecurity({ cookie: [], csrf: [] })
  @ApiOperation({ summary: 'Correct spelling and grammar for a service or package description' })
  @ApiResponse({
    status: 200,
    schema: { example: { data: { text: 'Saya menyediakan jasa desain logo untuk UMKM lokal.' } } },
  })
  @ApiResponse({ status: 400, description: 'Invalid description text.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 403, description: 'The current role or CSRF validation denied access.' })
  @ApiResponse({ status: 429, description: 'Too many spell-check requests.' })
  @ApiResponse({ status: 502, description: 'Gemini returned an invalid correction.' })
  @ApiResponse({ status: 503, description: 'Gemini is unavailable.' })
  @ApiResponse({ status: 504, description: 'Gemini did not respond in time.' })
  check(@Body() body: SpellCheckDto) {
    return this.spellCheck.correctText(body.text, body.target);
  }
}

@Module({
  controllers: [SpellCheckController],
  providers: [SpellCheckService, SpellCheckRateGuard],
})
export class SpellCheckModule {}
