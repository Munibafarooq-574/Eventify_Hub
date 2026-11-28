import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, createConnection, Schema, Types } from 'mongoose';
import { PaymentSchema } from '../schemas/payment.schema';
import { AdminFinanceService } from './admin-finance.service';

describe('Admin booking payment events', () => {
  let mongo: MongoMemoryServer;
  let db: Connection;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create({ instance: { args: ['--nounixsocket'] } });
    db = await createConnection(mongo.getUri()).asPromise();
  }, 60000);

  afterAll(async () => {
    await db?.close();
    await mongo?.stop();
  });

  it('groups events and transactions without duplicating package totals or timestamps', async () => {
    const users = db.model('User', new Schema({ name: String }));
    const cities = db.model('City', new Schema({ timeZone: String }));
    const orders = db.model('Order', new Schema({
      organizerId: { type: Schema.Types.ObjectId, ref: 'User' },
      eventCityId: { type: Schema.Types.ObjectId, ref: 'City' },
      eventName: String, vendorOrders: [Schema.Types.ObjectId],
    }, { timestamps: true }));
    const packages = db.model('VendorOrder', new Schema({
      orderId: Schema.Types.ObjectId,
      vendorId: { type: Schema.Types.ObjectId, ref: 'User' },
      serviceName: String, price: Number, status: String, paymentStatus: String, currency: String,
      bookingChatTimeZone: String, completedAt: Date,
    }, { timestamps: true }));
    db.model('RescheduleRequest', new Schema({ orderId: Schema.Types.ObjectId, resolutionStatus: String }));
    const payments = db.model('Payment', PaymentSchema);
    const [client, makeup, catering, photography] = await users.create([
      { name: 'Muniba' }, { name: 'Makeup16' }, { name: 'Catering17' }, { name: 'Photo19' },
    ]);
    const city = await cities.create({ timeZone: 'UTC' });
    const order = await orders.create({ organizerId: client._id, eventCityId: city._id, eventName: 'Mendhi night capacity test' });
    const completedAt = new Date('2026-11-28T16:00:00Z');
    const lines = await packages.create([
      { vendorId: makeup._id, serviceName: 'Signature bridal glam', price: 180 },
      { vendorId: catering._id, serviceName: 'Buffet', price: 350 },
      { vendorId: photography._id, serviceName: 'Portraits', price: 450 },
    ].map(line => ({ ...line, orderId: order._id, currency: 'USD', status: 'completed',
      paymentStatus: 'PARTIALLY_PAID', completedAt, bookingChatTimeZone: 'America/Los_Angeles' })));
    await orders.updateOne({ _id: order._id }, { vendorOrders: lines.map(line => line._id) });
    const group = new Types.ObjectId();
    const paidAt = new Date('2026-11-24T19:07:00Z');
    const failedAt = new Date('2026-11-28T17:07:00Z');
    const common = (line: typeof lines[number]) => ({
      orderId: order._id, organizerId: client._id, vendorOrderId: line._id, vendorId: line.vendorId, currency: 'USD',
    });
    await payments.create([
      ...lines.map((line, index) => ({ ...common(line), amount: [81, 140, 135][index], paidAt, type: 'DOWN_PAYMENT', status: 'SUCCESS' })),
      { ...common(lines[0]), amount: 99, checkoutGroupId: group, type: 'REMAINING', status: 'PENDING' },
      { ...common(lines[2]), amount: 315, checkoutGroupId: group, type: 'REMAINING', status: 'PENDING' },
      { ...common(lines[1]), amount: 210, type: 'REMAINING', status: 'PENDING' },
      { ...common(lines[0]), amount: 99, type: 'REMAINING', status: 'FAILED', failedAt, failureReason: 'Declined' },
    ]);
    const service: AdminFinanceService = Object.assign(Object.create(AdminFinanceService.prototype), {
      paymentModel: payments, vendorOrderModel: packages,
      payments: { buildPaymentVerificationUrl: () => 'https://example.invalid/receipt' },
    });
    const listed = await service.getBookingPaymentEvents('PENDING');
    expect(listed.events).toHaveLength(1);
    expect(listed.events[0]).toMatchObject({ name: order.eventName, clientName: 'Muniba', zone: 'America/Los_Angeles',
      totals: [{ currency: 'USD', total: 980, paid: 356, remaining: 624, pending: 624 }] });
    const detail = await service.getBookingPaymentEvent(String(order._id));
    expect(detail.packages).toHaveLength(3);
    const makeupPackage = detail.packages!.find(line => line.id === String(lines[0]._id));
    expect(makeupPackage).toMatchObject({ completedAt, remaining: 99, pending: 99, available: 0 });
    expect(makeupPackage!.payments).toEqual(expect.arrayContaining([
      expect.objectContaining({ confirmedAt: paidAt, milestone: 'Partially paid' }),
      expect.objectContaining({ failedAt, failureReason: 'Declined' }),
    ]));
    const combined = detail.transactions!.filter(transaction => transaction.combined);
    expect(combined).toHaveLength(1);
    expect(combined[0]).toMatchObject({ amount: 414, status: 'PENDING', allocations: [
      expect.objectContaining({ amount: 99 }), expect.objectContaining({ amount: 315 }),
    ] });
    await payments.updateMany({ checkoutGroupId: group }, { status: 'SUCCESS', paidAt: completedAt });
    const refreshed = await service.getBookingPaymentEvent(String(order._id));
    expect(refreshed.totals).toMatchObject([{ paid: 770, remaining: 210, pending: 210 }]);
    expect(refreshed.transactions!.find(transaction => transaction.id === String(group))).toMatchObject({
      amount: 414, status: 'SUCCESS', confirmedAt: completedAt, receiptUrl: 'https://example.invalid/receipt',
    });
  });
});
