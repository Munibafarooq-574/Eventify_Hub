import { CityModule } from '../city/city.module';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

import { Order, OrderSchema } from 'src/schemas/order.schema';
import { VendorOrder, VendorOrderSchema } from 'src/schemas/vendor-order.schema';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

import { Review, ReviewSchema } from 'src/schemas/review.schema';
import { VendorGrowthModule } from 'src/vendor/growth/vendor-growth.module';
import { FileUploadService } from 'src/file-upload/file-upload.service';

@Module({
  imports: [
    CityModule,
    MongooseModule.forFeature([
      { name: Review.name, schema: ReviewSchema },
      { name: Order.name, schema: OrderSchema },
      { name: VendorOrder.name, schema: VendorOrderSchema },
    ]),
    VendorGrowthModule,
  ],

  controllers: [ReviewsController],

  providers: [
    ReviewsService,
    FileUploadService,
  ],
})
export class ReviewsModule {}