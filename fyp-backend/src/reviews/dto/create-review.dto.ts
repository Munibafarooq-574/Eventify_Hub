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
  Equals,
  Matches,
  IsUrl,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ReviewMediaType } from 'src/schemas/review.schema';

export class ReviewMediaDto {
  @Equals(ReviewMediaType.IMAGE, { message: "Only photos can be attached to a review." })
  type: ReviewMediaType.IMAGE;

  @IsUrl()
  @Matches(/^(?![^?#]*\.(?:mp4|mov|m4v|webm|mkv|avi|3gp)(?:[?#]|$))/i, {
    message: "Only photo links can be attached to a review.",
  })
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
