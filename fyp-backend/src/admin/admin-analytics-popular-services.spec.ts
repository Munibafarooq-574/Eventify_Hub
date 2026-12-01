import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection, createConnection, Schema, Types } from 'mongoose';
import { AdminAnalyticsService } from './admin-analytics.service';

it('ranks exact packages separately and omits links for unavailable legacy packages', async () => {
    const mongo = await MongoMemoryServer.create({ instance: { args: ['--nounixsocket'] } });
    let connection: Connection | undefined;
    try {
        connection = await createConnection(mongo.getUri()).asPromise();
        const users = connection.model('User', new Schema({ role: String, packages: [Schema.Types.Mixed] }));
        const orders = connection.model('VendorOrder', new Schema({
            vendorId: Schema.Types.ObjectId, packageId: String, serviceName: String, status: String,
        }));
        const first = new Types.ObjectId();
        const second = new Types.ObjectId();
        const [a, b] = await users.create([
            { role: 'Vendor', packages: [{ _id: first, packageName: 'Renamed cake' }] },
            { role: 'Vendor', packages: [{ _id: second, packageName: 'Cake' }] },
        ]);
        const booking = { vendorId: a._id, packageId: String(first), serviceName: 'Cake', status: 'completed' };
        await orders.create([
            booking,
            { ...booking, serviceName: 'Renamed cake' },
            { ...booking, status: 'cancelled' },
            { ...booking, vendorId: b._id, packageId: String(second) },
            { ...booking, packageId: String(new Types.ObjectId()), serviceName: 'Deleted cake' },
            { ...booking, packageId: null, serviceName: 'Legacy cake' },
        ]);
        const service: AdminAnalyticsService = Object.assign(Object.create(AdminAnalyticsService.prototype), {
            userModel: users, vendorOrderModel: orders,
        });
        const rows = await service.getPopularServices();
        expect(rows).toHaveLength(4);
        expect(rows[0]).toEqual({ vendorId: String(a._id), packageId: String(first), service: 'Renamed cake', bookings: 2 });
        expect(rows).toEqual(expect.arrayContaining([
            { vendorId: String(b._id), packageId: String(second), service: 'Cake', bookings: 1 },
            { vendorId: String(a._id), packageId: null, service: 'Deleted cake', bookings: 1 },
            { vendorId: String(a._id), packageId: null, service: 'Legacy cake', bookings: 1 },
        ]));
    } finally {
        await connection?.close();
        await mongo.stop();
    }
}, 60000);
