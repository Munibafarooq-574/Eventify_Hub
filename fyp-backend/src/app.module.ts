import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from './auth/auth.module';
import { CategoryModule } from './category/category.module';
import { VendorModule } from './vendor/vendor.module';
import { VendorGrowthModule } from './vendor/growth/vendor-growth.module';
import { MessagesModule } from './messages/messages.module';
import { ChatModule } from './chat/chat.module';
import { OrderModule } from './order/order.module';
import { join } from 'path';
import { ServeStaticModule } from '@nestjs/serve-static';
import { ReviewsModule } from './reviews/reviews.module';
import { NotificationsModule } from './notifications/notifications.module';
import { VendorAvailabilityModule } from './vendor-availability/vendor-availability.module';
import { PaymentModule } from './payment/payment.module';
import { PayoutModule } from './payout/payout.module';
import { CancellationModule } from './cancellation/cancellation.module';
import { BookingChangeModule } from './booking-change/booking-change.module';
import { AdminModule } from './admin/admin.module';
import { CityModule } from './city/city.module';
import { PlannerModule } from './planner/planner.module';


@Module({
  imports: [

    ConfigModule.forRoot({ isGlobal: true }),

    ScheduleModule.forRoot(),
    MongooseModule.forRoot(process.env.MONGODB_URI || 'mongodb://localhost/auth-db'),
    AuthModule,
    CategoryModule,
    VendorModule,
     CityModule,
    VendorGrowthModule,
    MessagesModule,
    ChatModule,
    OrderModule,
    ReviewsModule,
    NotificationsModule,
    VendorAvailabilityModule,
    PaymentModule,
    PayoutModule,
    CancellationModule,
    BookingChangeModule,
    AdminModule,
    PlannerModule,
    ServeStaticModule.forRoot({
      rootPath: join(__dirname, '..', 'public'),
      exclude: ['/api/(.*)'],
    }),
  ],
})
export class AppModule { }