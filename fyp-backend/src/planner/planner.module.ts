import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Schema } from 'mongoose';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { Order, OrderSchema } from '../schemas/order.schema';
import { PlannerController, OptionalInvitationAuthGuard } from './planner.controller';
import { User, UserSchema } from '../schemas/user.schema';
import { PlannerBrowserSessionService, browserSessionModel, browserSessionSchema } from './planner-browser-session.service';
import { PlannerService } from './planner.service';
import { PlannerPreviewController } from './planner-preview.controller';

const plannerSchema = new Schema({
  owner: { type: String, required: true, index: true },
  orderId: String,
  revision: { type: Number, default: 0 },
  event: { type: Schema.Types.Mixed, required: true },
  guests: { type: [Schema.Types.Mixed], default: [] },
  expenses: { type: [Schema.Types.Mixed], default: [] },
  limits: { type: Schema.Types.Mixed, default: {} },
  budget: { type: Number, default: 0 },
  tasks: { type: [Schema.Types.Mixed], default: [] },
  card: { type: Schema.Types.Mixed, required: true },
  invitationDesigns: { type: Schema.Types.Mixed, default: {} },
  share: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true, minimize: false });
plannerSchema.index({ owner: 1, orderId: 1 }, { unique: true, partialFilterExpression: { orderId: { $type: 'string' } } });
plannerSchema.index({ 'guests.invite': 1 });
plannerSchema.index({ 'expenses.due': 1 });

@Module({
  imports: [AuthModule, NotificationsModule, MongooseModule.forFeature([
    { name: 'EventPlanner', schema: plannerSchema },
    { name: Order.name, schema: OrderSchema },
    { name: User.name, schema: UserSchema },
    { name: browserSessionModel, schema: browserSessionSchema },
  ])],
  controllers: [PlannerController, PlannerPreviewController],
  providers: [PlannerService, PlannerBrowserSessionService, OptionalInvitationAuthGuard],
})
export class PlannerModule {}
