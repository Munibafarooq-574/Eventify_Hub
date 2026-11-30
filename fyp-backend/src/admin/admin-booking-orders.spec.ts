import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, createConnection, Schema, Types } from 'mongoose';
import { OrderSchema } from '../schemas/order.schema';
import { VendorOrderSchema } from '../schemas/vendor-order.schema';
import { AdminService } from './admin.service';

describe('Admin booking orders', () => {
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

  it('paginates by order while keeping all sibling packages and their own schedules', async () => {
    const users = db.model('User', new Schema({ name: String, contactDetails: { brandName: String } }));
    const cities = db.model('City', new Schema({ timeZone: String }));
    const orders = db.model('Order', OrderSchema);
    const bookings = db.model('VendorOrder', VendorOrderSchema);
    const payouts = db.model('Payout', new Schema({
      vendorOrderId: Schema.Types.ObjectId, status: String,
    }, { timestamps: true }));
    const refunds = db.model('Refund', new Schema({ vendorOrderId: Schema.Types.ObjectId, status: String }));
    const service: AdminService = Object.assign(Object.create(AdminService.prototype), {
      orderModel: orders, vendorOrderModel: bookings, payoutModel: payouts, refundModel: refunds,
    });

    const client = await users.create({ name: 'Client' });
    const vendor = await users.create({ name: 'Vendor', contactDetails: { brandName: 'Studio' } });
    const city = await cities.create({ timeZone: 'Asia/Karachi' });
    const orderId = new Types.ObjectId();
    const olderOrderId = new Types.ObjectId();
    const start = new Date('2026-11-25T09:00:00Z');
    const end = new Date('2026-11-25T14:00:00Z');
    const baseBooking = {
      orderId, vendorId: vendor._id, price: 500, originalAmount: 500, finalAmount: 500,
      eventStartDateTime: start, eventEndDateTime: end,
    };
    const lines = await bookings.create([
      ...Array.from({ length: 5 }, (_, index) => ({
        ...baseBooking, serviceName: `Completed package ${index}`, status: 'completed', paymentStatus: 'PAID',
      })),
      { ...baseBooking, serviceName: 'Portraits', status: 'pending',
        eventStartDateTime: new Date('2026-11-25T11:00:00Z'), eventEndDateTime: new Date('2026-11-25T13:00:00Z') },
      { ...baseBooking, serviceName: 'Cancelled package', status: 'cancelled_by_vendor' },
    ]);
    const [olderLine] = await bookings.create([{ ...baseBooking, orderId: olderOrderId,
      serviceName: 'Older package', status: 'completed' }]);
    const orderData = {
      organizerId: client._id, eventCityId: city._id, eventName: 'Same event title',
      eventAddress: 'Venue', guests: 1, eventDate: start, eventTime: '14:00',
      eventStartDateTime: start, eventEndDateTime: end, eventDurationMinutes: 300,
      totalAmount: 500, finalAmount: 500, discount: 0,
    };
    await orders.create([
      { ...orderData, _id: orderId, createdAt: start, vendorOrders: lines.slice(0, 6).map(line => line._id) },
      { ...orderData, _id: olderOrderId, createdAt: new Date('2026-11-24'), vendorOrders: [olderLine._id] },
    ]);
    await bookings.collection.updateOne({ _id: olderLine._id }, { $unset: { orderId: '' } });
    const pendingLine = lines[5];
    await bookings.updateOne({ _id: lines[0]._id }, { vendorScheduleProposal: {
      id: 'proposal', reason: 'Availability', requestedAt: start, status: 'PENDING', slots: [{
        bookingId: pendingLine._id, name: pendingLine.serviceName,
        currentStart: pendingLine.eventStartDateTime, currentEnd: pendingLine.eventEndDateTime,
        proposedStart: start, proposedEnd: end,
      }],
    } });
    await payouts.create({ vendorOrderId: lines[1]._id, status: 'PENDING' });
    await refunds.create({ vendorOrderId: lines[6]._id, status: 'PAID' });

    const expectedOrder = {
      orderId: String(orderId), organizerName: 'Client', timeZone: 'Asia/Karachi',
      eventDurationMinutes: 300, createdAt: start, packageCount: 7, completed: 5, remaining: 1, cancelled: 1,
    };
    expect(await service.getBookingOrders('Completed', 1, 0)).toMatchObject([expectedOrder]);
    expect(await service.getBookingOrders('Completed', 1, 1)).toMatchObject([
      { orderId: String(olderOrderId), packageCount: 1 },
    ]);
    for (const filter of ['Pending', 'Payout Pending', 'Refunded', 'Cancelled']) {
      expect(await service.getBookingOrders(filter)).toMatchObject([expectedOrder]);
    }

    const detail = await service.getBookingOrder(String(orderId));
    expect(detail.packages).toHaveLength(7);
    expect(detail.packages.find(line => line.bookingId === String(lines[1]._id))).toMatchObject({
      vendorName: 'Studio', paymentStatus: 'PAID', payoutStatus: 'PENDING',
    });
    expect(detail.packages.find(line => line.bookingId === String(pendingLine._id))).toMatchObject({
      packageName: 'Portraits', timeZone: 'Asia/Karachi', serviceStart: pendingLine.eventStartDateTime,
      serviceEnd: pendingLine.eventEndDateTime, proposedStart: start, proposedEnd: end,
    });
    await expect(service.getBookingOrder(String(new Types.ObjectId()))).rejects.toMatchObject({ status: 404 });
  });
});
