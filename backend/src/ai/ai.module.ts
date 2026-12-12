import { Body, Controller, HttpCode, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/access';
import { BriefDraftDto } from './ai.dto';
import { AiService } from './ai.service';

@ApiTags('AI')
@Controller('ai')
class AiController {
  constructor(private readonly ai: AiService) {}

  @Post('brief-draft')
  @HttpCode(200)
  @Roles('pencari', 'penyedia')
  @ApiBearerAuth()
  @ApiSecurity({ cookie: [], csrf: [] })
  @ApiOperation({ summary: 'Generate an order brief draft for review' })
  @ApiResponse({
    status: 200,
    schema: { example: { data: { brief: 'Buat logo minimalis untuk kedai kopi.' } } },
  })
  @ApiResponse({ status: 400, description: 'Invalid brief.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 403, description: 'The current role or CSRF validation denied access.' })
  @ApiResponse({ status: 429, description: 'Too many AI requests.' })
  @ApiResponse({ status: 502, description: 'Gemini returned an invalid draft.' })
  @ApiResponse({ status: 503, description: 'Gemini is unavailable.' })
  @ApiResponse({ status: 504, description: 'Gemini did not respond in time.' })
  draftBrief(@Body() body: BriefDraftDto) {
    return this.ai.draftBrief(body.brief);
  }
}

@Module({ controllers: [AiController], providers: [AiService] })
export class AiModule {}
