import { HttpException, Injectable } from '@nestjs/common';
import { Media, Prisma, User } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { conflict, fail, log, missing } from '../common/domain';
import { DatabaseService } from '../database/database.service';
import { MediaQueryDto, UpdateMediaDto, UploadMediaDto } from './media.dto';

export function storageDirectory() {
  return resolve(process.env.STORAGE_DIR || 'storage/uploads');
}

function mediaDto(record: Media) {
  return {
    id: record.id,
    ownerId: record.ownerId,
    filename: record.filename,
    url: record.url,
    mimeType: record.mimeType,
    size: record.size,
    altText: record.altText,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function ownershipWhere(id: string, user: User): Prisma.MediaWhereInput {
  if (user.role === 'admin') {
    return { id, deletedAt: null };
  }
  return { id, ownerId: user.id, deletedAt: null };
}

@Injectable()
export class MediaService {
  constructor(private readonly database: DatabaseService) {}

  async create(ownerId: string, file?: Express.Multer.File, body: UploadMediaDto = {}) {
    if (!file || !file.buffer || file.buffer.length === 0) {
      fail('Pilih gambar JPEG, PNG, atau WebP, maksimal 5 MB.', 'MISSING_FILE', 400);
    }
    let buffer: Buffer;
    try {
      const image = sharp(file.buffer, { limitInputPixels: 25000000, animated: false });
      const metadata = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(metadata.format || '')) {
        fail('Format gambar harus JPEG, PNG, atau WebP.', 'UNSUPPORTED_IMAGE_FORMAT', 400);
      }
      buffer = await image
        .rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      fail(
        'Gambar tidak valid. Gunakan JPEG, PNG, atau WebP maksimal 25 megapiksel.',
        'INVALID_IMAGE',
        400,
      );
    }
    if (buffer.length === 0) {
      fail('Gambar tidak valid atau kosong.', 'INVALID_IMAGE', 400);
    }

    const filename = `${randomUUID()}.webp`;
    const filePath = resolve(storageDirectory(), filename);
    try {
      await mkdir(storageDirectory(), { recursive: true });
      await writeFile(filePath, buffer, { flag: 'wx' });
    } catch {
      fail('Gagal menyimpan file gambar. Coba lagi.', 'STORAGE_ERROR', 500);
    }

    try {
      return await this.database.transaction(async (transaction) => {
        const record = await transaction.media.create({
          data: {
            ownerId,
            filename,
            url: `/uploads/${filename}`,
            mimeType: 'image/webp',
            size: buffer.length,
            altText: body.altText || '',
          },
        });
        await log(transaction, ownerId, 'gambar_diunggah', `Gambar ${record.filename} diunggah.`);
        return mediaDto(record);
      });
    } catch (error) {
      await unlink(filePath).catch(() => undefined);
      throw error;
    }
  }

  async list(user: User, query: MediaQueryDto) {
    const where: Prisma.MediaWhereInput = { deletedAt: null };
    if (user.role !== 'admin') {
      where.ownerId = user.id;
    }
    if (query.q) {
      where.OR = [
        { altText: { contains: query.q, mode: 'insensitive' } },
        { filename: { contains: query.q, mode: 'insensitive' } },
      ];
    }
    const [rows, total] = await this.database.$transaction([
      this.database.media.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.database.media.count({ where }),
    ]);
    return {
      data: rows.map(mediaDto),
      meta: { page: query.page, pageSize: query.pageSize, total },
    };
  }

  async detail(id: string, user: User) {
    const record = await this.database.media.findFirst({
      where: ownershipWhere(id, user),
    });
    if (!record) {
      missing();
    }
    return mediaDto(record);
  }

  async update(id: string, user: User, body: UpdateMediaDto) {
    return this.database.transaction(async (transaction) => {
      const existing = await transaction.media.findFirst({
        where: ownershipWhere(id, user),
      });
      if (!existing) {
        missing();
      }
      const updated = await transaction.media.update({
        where: { id: existing.id },
        data: { altText: body.altText },
      });
      await log(
        transaction,
        user.id,
        'gambar_diperbarui',
        `Metadata gambar ${updated.filename} diperbarui.`,
      );
      return mediaDto(updated);
    });
  }

  async remove(id: string, user: User) {
    const filename = await this.database.transaction(async (transaction) => {
      const existing = await transaction.media.findFirst({
        where: ownershipWhere(id, user),
      });
      if (!existing) {
        missing();
      }
      const [serviceCount, avatarCount] = await Promise.all([
        transaction.service.count({ where: { image: existing.url, deletedAt: null } }),
        transaction.user.count({ where: { avatar: existing.url, deletedAt: null } }),
      ]);
      if (serviceCount > 0 || avatarCount > 0) {
        conflict('Gambar masih digunakan pada jasa atau profil aktif.');
      }
      await transaction.media.update({
        where: { id: existing.id },
        data: { deletedAt: new Date() },
      });
      await log(transaction, user.id, 'gambar_dihapus', `Gambar ${existing.filename} dihapus.`);
      return existing.filename;
    });
    await unlink(resolve(storageDirectory(), filename)).catch(() => undefined);
  }
}
