import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

export class AiSearchDto {
  @ApiProperty({
    minLength: 10,
    maxLength: 500,
    example: 'Butuh logo untuk kedai kopi dengan budget sekitar 100 ribu.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(10, 500)
  need!: string;
}
