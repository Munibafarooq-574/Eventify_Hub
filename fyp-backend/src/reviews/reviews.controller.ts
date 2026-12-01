import { MarketplaceGuard } from '../city/marketplace.guard';
//fyp-backend/src/reviews/reviews.controller.ts
import {
    Body,
    BadRequestException,
    ForbiddenException,
    UploadedFiles,
UseInterceptors,
    Controller,
    Get,
    Param,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { FileUploadService } from 'src/file-upload/file-upload.service';

import { CreateReviewDto } from './dto/create-review.dto';
import { ReviewQueryDto } from './dto/review-query.dto';
import { ReplyReviewDto } from './dto/reply-review.dto';
import { ReviewsService } from './reviews.service';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';

function isReviewPhoto({ mimetype, buffer }: Express.Multer.File): boolean {
  if (mimetype === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
  if (mimetype === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  return mimetype === 'image/webp' &&
    buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
}

@Controller('reviews')
export class ReviewsController {
     constructor(
  private readonly reviewsService: ReviewsService,
  private readonly fileUploadService: FileUploadService,
) {}

// POST /reviews/media
@UseGuards(JwtAuthGuard)
@Post('media')
@UseInterceptors(
  FilesInterceptor('files', 8, {
    limits: {
      fileSize: 50 * 1024 * 1024,
      files: 8,
    },
    fileFilter: (req, file, callback) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
        return callback(new BadRequestException('Only JPG, PNG and WEBP photos are allowed.'), false);
      }

      callback(null, true);
    },
  }),
)
async uploadReviewMedia(
  @Req() req: any,
  @UploadedFiles() files: Express.Multer.File[],
) {
  const role = String(req.user?.role || '').toLowerCase();

  if (role !== 'client' && role !== 'organizer') {
    throw new BadRequestException(
      'Only Client accounts can upload review media.',
    );
  }

  if (!files?.length) {
    throw new BadRequestException(
      'Please select at least one photo.',
    );
  }

  if (!files.every(isReviewPhoto)) {
    throw new BadRequestException('Only JPG, PNG and WEBP photos are allowed.');
  }

  const urls =
    await this.fileUploadService.uploadMultipleFiles(files);

  return {
    message: 'Review media uploaded successfully',
    urls,
  };
}
    @UseGuards(JwtAuthGuard)
    @Post()
    async create(@Req() request: any, @Body() dto: CreateReviewDto) {
        const role = String(request.user.role).toLowerCase();
        if (role !== 'client' && role !== 'organizer') {
            throw new ForbiddenException('Only clients can submit reviews.');
        }
        return this.reviewsService.createReview(request.user.id, dto);
    }

    @UseGuards(JwtAuthGuard)
    @Get('mine')
    getMyModeratedReviews(@Req() request: any, @Query('vendorId') vendorId: string) {
        return this.reviewsService.getMyModeratedReviews(request.user.id, vendorId);
    }

    // GET /reviews?vendorId=xyz&rating=5&withMedia=true&sort=recent&page=1&limit=20
    @Get()
    async getReviews(@Query() query: ReviewQueryDto) {
        return this.reviewsService.getVendorReviews(query);
    }

    // GET /reviews/summary?vendorId=xyz
    @Get('summary')
    async getSummary(@Query('vendorId') vendorId: string) {
        return this.reviewsService.getVendorReviewSummary(vendorId);
    }

    // GET /reviews/top-vendors
  @Get('top-vendors')
@UseGuards(JwtAuthGuard, MarketplaceGuard)
async getTopVendors(
    @Query('limit') limit?: string,
  @Req() request?: any,
) {
    const parsedLimit = Number(limit);

    return this.reviewsService.getTopVendorsByRating(
        Number.isFinite(parsedLimit) && parsedLimit > 0
            ? parsedLimit
            : 5,
        request?.marketplace,
    );
}

    // POST /reviews/:reviewId/reply
    @UseGuards(JwtAuthGuard)
@Post(':reviewId/reply')
async replyToReview(
    @Param('reviewId') reviewId: string,
    @Body() dto: ReplyReviewDto,
    @Req() req: any,
) {
    console.log('REPLY REQUEST USER:', req.user);

    const vendorId = req.user.id;

    return this.reviewsService.replyToReview(
        reviewId,
        vendorId,
        dto,
    );
}
}