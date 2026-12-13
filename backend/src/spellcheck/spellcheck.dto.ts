import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsString, Length } from 'class-validator';

export class SpellCheckDto {
  @ApiProperty({
    minLength: 3,
    maxLength: 5000,
    example: 'Sy mnyediakn jsa desain logoo untk umkm lokal.',
  })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 5000)
  text!: string;

  @ApiProperty({ enum: ['service', 'package'], example: 'service' })
  @IsIn(['service', 'package'])
  target!: 'service' | 'package';
}
