import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class BriefDraftDto {
  @ApiProperty({
    minLength: 10,
    maxLength: 5000,
    example: 'Butuh logo kedai kopi bergaya minimalis.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(10, 5000)
  brief!: string;
}
