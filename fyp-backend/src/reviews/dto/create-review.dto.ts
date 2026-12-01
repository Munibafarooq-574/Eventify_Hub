import {
  IsNotEmpty,
  IsString,
  IsMongoId,
  IsInt,
  Max,
  MaxLength,
  Min,
  IsOptional,
  IsArray,
  ArrayMaxSize,
  ValidateNested,
  IsEnum,
  IsUrl,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ReviewMediaType } from 'src/schemas/review.schema';

export class ReviewMediaDto {
  @IsEnum(ReviewMediaType)
  type: ReviewMediaType;

  @IsUrl()
  url: string;

  @IsOptional()
  @IsUrl()
  thumbnailUrl?: string;
}

export class CreateReviewDto {
  @IsMongoId()
  vendorId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  reviewText: string;

  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => ReviewMediaDto)
  media?: ReviewMediaDto[];
}
