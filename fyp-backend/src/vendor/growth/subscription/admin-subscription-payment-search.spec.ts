import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, createConnection, Schema } from 'mongoose';
import { SubscriptionService } from './subscription.service';

it('filters by vendor contact before counting and paginating subscription payments', async () => {
  const mongo = await MongoMemoryServer.create({ instance: { args: ['--nounixsocket'] } });
  let connection: Connection | undefined;
  try {
    connection = await createConnection(mongo.getUri()).asPromise();
    const users = connection.model('User', new Schema({ role: String, email: String, phone_number: String }));
    const payments = connection.model('VendorSubscription', new Schema({
      vendorId: { type: Schema.Types.ObjectId, ref: 'User' },
      verifiedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      paymentStatus: String, plan: String, paymentReference: String, createdAt: Date,
    }));
    const [vendor, other] = await users.create([
      { role: 'Vendor', email: 'vendor+test@example.test', phone_number: '+1 (555) 010-1234' },
      { role: 'Vendor', email: 'other@example.test', phone_number: '03000000000' },
    ]);
    const base = { vendorId: vendor._id, paymentStatus: 'paid', plan: 'basic', createdAt: new Date('2026-11-30') };
    await payments.create([
      { ...base, paymentReference: 'first' },
      { ...base, paymentReference: 'second' },
      { ...base, vendorId: other._id },
      { ...base, paymentStatus: 'pending' },
    ]);
    const service: SubscriptionService = Object.assign(Object.create(SubscriptionService.prototype), {
      userModel: users, subscriptionModel: payments,
    });

    const first = await service.getAdminSubscriptionPayments('PAID', 'BASIC', 1, 0, 'VENDOR+TEST@EXAMPLE.TEST');
    const second = await service.getAdminSubscriptionPayments('PAID', 'BASIC', 1, 1, '15550101234');
    expect(first).toMatchObject({ total: 2, items: [{ paymentReference: 'second', vendor: { phone: '+1 (555) 010-1234' } }] });
    expect(second).toMatchObject({ total: 2, items: [{ paymentReference: 'first' }] });
    expect(await service.getAdminSubscriptionPayments('ALL', 'ALL', 10, 0, '.*'))
      .toMatchObject({ total: 0, items: [] });
  } finally {
    await connection?.close();
    await mongo.stop();
  }
}, 60000);
