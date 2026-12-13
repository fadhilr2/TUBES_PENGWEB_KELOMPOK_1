import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class ComplaintDraftDto {
  @ApiProperty({
    minLength: 5,
    maxLength: 2000,
    example: 'warna logonya beda sama brief, harusnya biru',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(5, 2000)
  notes!: string;
}
