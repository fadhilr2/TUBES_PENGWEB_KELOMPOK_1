import {
  ArgumentsHost,
  BadRequestException,
  Body,
  Catch,
  Controller,
  Delete,
  ExceptionFilter,
  Get,
  HttpCode,
  HttpException,
  Param,
  Patch,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  UploadedFile,
  UseFilters,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from '@nestjs/swagger';
import { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AuthRequest } from '../auth/access';
import { MediaQueryDto, UpdateMediaDto, UploadMediaDto } from './media.dto';
import { MediaService, storageDirectory } from './media.service';

export { storageDirectory };

function mapUploadMessage(rawMessage: string) {
  if (rawMessage.includes('Unexpected field')) {
    return 'Nama field unggahan harus "file".';
  }
  if (rawMessage.includes('Too many files')) {
    return 'Hanya boleh mengunggah 1 gambar per permintaan.';
  }
  if (rawMessage.includes('Too many fields') || rawMessage.includes('Too many parts')) {
    return 'Permintaan hanya boleh berisi field file dan altText.';
  }
  return 'Permintaan unggah gambar tidak valid.';
}

@Catch()
export class MediaUploadExceptionFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const request = host.switchToHttp().getRequest<Request>();
    const requestId = String(response.getHeader('X-Request-Id') || randomUUID());

    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Layanan sedang bermasalah. Coba lagi.';
    let fields: unknown = {};

    if (error instanceof PayloadTooLargeException) {
      status = 413;
      code = 'FILE_TOO_LARGE';
      message = 'Ukuran gambar maksimal 5 MB.';
    } else if (error instanceof BadRequestException) {
      status = 400;
      const body = error.getResponse() as { code?: string; message?: string | string[] };
      if (body.code) {
        code = body.code;
        message = typeof body.message === 'string' ? body.message : error.message;
      } else if (Array.isArray(body.message)) {
        code = 'INVALID_REQUEST';
        fields = body.message;
        message = 'Periksa data yang dikirim.';
      } else {
        code = 'INVALID_UPLOAD';
        message = mapUploadMessage(body.message || error.message);
      }
    } else if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse() as { code?: string; message?: string | string[] };
      code =
        body.code ||
        (status === 401 ? 'UNAUTHENTICATED' : status === 403 ? 'FORBIDDEN' : 'INVALID_REQUEST');
      if (Array.isArray(body.message)) {
        fields = body.message;
        message = 'Periksa data yang dikirim.';
      } else {
        message = typeof body === 'string' ? body : body.message || error.message;
      }
    } else if (
      error instanceof Error &&
      (error.name === 'MulterError' ||
        error.message.includes('Multipart') ||
        error.message.includes('Unexpected end of form'))
    ) {
      status = 400;
      code = 'INVALID_UPLOAD';
      message = 'Gunakan format multipart/form-data dengan field file gambar.';
    }

    if (status === 500) {
      console.error(
        JSON.stringify({
          requestId,
          path: request.path,
          error: error instanceof Error ? error.name : 'UnknownError',
        }),
      );
    }

    response.status(status).json({ error: { code, message, fields }, requestId });
  }
}

@ApiTags('Images')
@ApiBearerAuth()
@ApiSecurity({ cookie: [], csrf: [] })
@UseFilters(MediaUploadExceptionFilter)
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('images')
  @ApiOperation({ summary: 'Upload an image and store its WebP metadata' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
        altText: { type: 'string', maxLength: 200 },
      },
    },
  })
  @ApiResponse({ status: 201, description: 'Image uploaded, converted to WebP, and persisted.' })
  @ApiResponse({ status: 400, description: 'Invalid or unsupported image upload.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 413, description: 'Image exceeds 5 MB limit.' })
  @ApiResponse({ status: 429, description: 'Too many uploads.' })
  @ApiResponse({ status: 500, description: 'Failed to store uploaded image.' })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 1 } }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: UploadMediaDto,
    @Req() request: AuthRequest,
  ) {
    return this.media.create(request.user.id, file, body);
  }

  @Get('images')
  @ApiOperation({ summary: 'List uploaded images owned by the current user (or all for admin)' })
  @ApiResponse({ status: 200, description: 'Paginated list of uploaded images.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  list(@Query() query: MediaQueryDto, @Req() request: AuthRequest) {
    return this.media.list(request.user, query);
  }

  @Get('images/:id')
  @ApiOperation({ summary: 'Get metadata for a single uploaded image' })
  @ApiResponse({ status: 200, description: 'Image metadata returned.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 404, description: 'Image not found.' })
  detail(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.media.detail(id, request.user);
  }

  @Patch('images/:id')
  @ApiOperation({ summary: 'Update uploaded image metadata' })
  @ApiResponse({ status: 200, description: 'Image metadata updated.' })
  @ApiResponse({ status: 400, description: 'Validation error.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 404, description: 'Image not found.' })
  update(
    @Param('id') id: string,
    @Body() body: UpdateMediaDto,
    @Req() request: AuthRequest,
  ) {
    return this.media.update(id, request.user, body);
  }

  @Delete('images/:id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an unused uploaded image' })
  @ApiResponse({ status: 204, description: 'Image deleted.' })
  @ApiResponse({ status: 401, description: 'Authentication required.' })
  @ApiResponse({ status: 404, description: 'Image not found.' })
  @ApiResponse({ status: 409, description: 'Image is still referenced by an active resource.' })
  remove(@Param('id') id: string, @Req() request: AuthRequest) {
    return this.media.remove(id, request.user);
  }
}
