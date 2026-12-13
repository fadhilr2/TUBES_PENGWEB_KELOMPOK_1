import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { PageQuery } from '../common/dto';

const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class UploadMediaDto {
  @ApiProperty({ required: false, maxLength: 200, example: 'Logo kedai kopi minimalis' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @trim()
  altText?: string;
}

export class UpdateMediaDto {
  @ApiProperty({ maxLength: 200, example: 'Ilustrasi paket desain logo utama' })
  @IsString()
  @MaxLength(200)
  @trim()
  altText!: string;
}

export class MediaQueryDto extends PageQuery {}
