import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { Connection, createConnection, Schema, Types } from 'mongoose';
import { PaymentSchema } from '../schemas/payment.schema';
import { PaymentService } from './payment.service';

describe('combined remaining payment transactions', () => {
    let mongo: MongoMemoryReplSet;
    let db: Connection;
    beforeAll(async () => {
        mongo = await MongoMemoryReplSet.create({ instanceOpts: [{ args: ['--nounixsocket'] }] });
        db = await createConnection(mongo.getUri()).asPromise();
    }, 60000);
    afterAll(async () => {
        await db?.close();
        await mongo?.stop();
    });

    async function fixture() {
        const database = db.useDb(new Types.ObjectId().toString());
        const orderModel = database.model('Order', new Schema({ organizerId: Schema.Types.ObjectId }));
        const userModel = database.model('User', new Schema({ name: String }));
        const vendorOrderModel = database.model('VendorOrder', new Schema({
            orderId: Schema.Types.ObjectId, vendorId: Schema.Types.ObjectId, serviceName: String,
            status: String, paymentStatus: String, currency: String, price: Number,
            remainingAmount: Number, paymentDeadline: Date, holdExpiresAt: Date, remainingPaymentDeadline: Date,
        }));
        const paymentModel = database.model('Payment', PaymentSchema);
        await Promise.all([orderModel.init(), userModel.init(), vendorOrderModel.init(), paymentModel.init()]);
        const order = await orderModel.create({ organizerId: new Types.ObjectId() });
        const vendors = await userModel.create([{ name: 'Catering' }, { name: 'Makeup' }, { name: 'Photo' }]);
        const bookings = await vendorOrderModel.create(vendors.map((vendor, i) => ({
            orderId: order._id, vendorId: vendor._id, serviceName: vendor.name, status: 'completed',
            paymentStatus: 'PARTIALLY_PAID', currency: 'USD', price: [350, 180, 200][i],
        })));
        await paymentModel.create(bookings.map((booking, i) => ({
            vendorOrderId: booking._id, orderId: order._id, organizerId: order.organizerId,
            vendorId: booking.vendorId, currency: 'USD', amount: [140, 81, 80][i], type: 'DOWN_PAYMENT', status: 'SUCCESS',
        })));
        const payout = jest.fn();
        const receipt = jest.fn();
        const service: PaymentService = Object.assign(Object.create(PaymentService.prototype), {
            vendorOrderModel, orderModel, paymentModel, userModel,
            payoutService: { createPayoutIfEligible: payout },
            sendBookingPaymentReceipt: receipt,
            buildPaymentVerificationUrl: () => 'receipt',
        });
        const id = String(bookings[0]._id);
        const owner = String(order.organizerId);
        return { service, paymentModel, vendorOrderModel, bookings, order, payout, receipt, id, owner,
            quote: () => service.getEventRemainingPaymentQuote(id, owner),
            initiate: (key: string) => service.initiateEventRemainingPayment(id, 'card', owner, key) };
    }

    it('splits one payment across vendors and confirms exactly once', async () => {
        const f = await fixture();
        await f.service.initiateRemainingPayment(String(f.bookings[2]._id), 'card', f.owner);
        const quote = await f.quote();
        expect(quote.outstandingAmount).toBe(309);
        expect(quote.packages.map(pkg => [pkg.vendorName, pkg.amount])).toEqual([['Catering', 210], ['Makeup', 99]]);
        await expect(f.service.getEventRemainingPaymentQuote(f.id, String(new Types.ObjectId()))).rejects.toThrow('do not own');
        await expect(f.service.initiateEventRemainingPayment(f.id, 'jazzcash', f.owner, quote.quoteKey)).rejects.toThrow('require card');
        const results = await Promise.allSettled([f.initiate(quote.quoteKey), f.initiate(quote.quoteKey)]);
        const successful = results.filter(result => result.status === 'fulfilled');
        expect(successful).toHaveLength(1);
        const group = successful[0].value;
        expect(group.amount).toBe(309);
        const allocations = await f.paymentModel.find({ checkoutGroupId: group.checkoutGroupId }).sort({ _id: 1 }).lean();
        expect(allocations.map(row => [String(row.vendorId), row.amount])).toEqual(
            f.bookings.slice(0, 2).map((booking, index) => [String(booking.vendorId), [210, 99][index]]),
        );
        await expect(f.service.initiateRemainingPayment(f.id, 'card', f.owner)).rejects.toThrow('no longer payable');
        await f.service.confirmPayment(String(group.id), 'test-ref');
        await expect(f.service.confirmPayment(String(group.id), 'test-ref')).rejects.toThrow('already resolved');
        expect(f.payout).toHaveBeenCalledTimes(2);
        expect(f.receipt).toHaveBeenCalledTimes(1);
        expect(await f.vendorOrderModel.countDocuments({ paymentStatus: 'PAID', remainingAmount: 0 })).toBe(2);
        const saved = await f.paymentModel.findById(group.id).orFail();
        const combinedReceipt = await (f.service as any).getCombinedReceipt(saved);
        expect(combinedReceipt).toMatchObject({ amount: 309, packages: [
            { vendorName: 'Catering', amount: 210 }, { vendorName: 'Makeup', amount: 99 },
        ] });
    });

    it('allows only one pending allocation when an individual and combined checkout race', async () => {
        const f = await fixture();
        const quote = await f.quote();
        const attempts = await Promise.allSettled([
            f.initiate(quote.quoteKey),
            f.service.initiateRemainingPayment(f.id, 'card', f.owner),
        ]);
        expect(attempts.filter(result => result.status === 'fulfilled')).toHaveLength(1);
        expect(await f.paymentModel.countDocuments({ vendorOrderId: f.bookings[0]._id, type: 'REMAINING', status: 'PENDING' })).toBe(1);
    });

    it('rejects stale quotes and rolls back all allocations if confirmation fails on a later booking', async () => {
        const f = await fixture();
        const before = await f.quote();
        await f.vendorOrderModel.updateOne({ _id: f.bookings[1]._id }, { $inc: { price: 1 } });
        await expect(f.initiate(before.quoteKey)).rejects.toThrow('amounts changed');
        expect(await f.paymentModel.countDocuments({ type: 'REMAINING' })).toBe(0);
        const result = await f.initiate((await f.quote()).quoteKey);
        await f.vendorOrderModel.updateOne({ _id: f.bookings[1]._id }, { $inc: { price: 1 } });
        await expect(f.service.confirmPayment(String(result.id))).rejects.toThrow('balance changed');
        expect(await f.paymentModel.countDocuments({ checkoutGroupId: result.checkoutGroupId, status: 'PENDING' })).toBe(3);
        expect(await f.vendorOrderModel.countDocuments({ paymentStatus: 'PAID' })).toBe(0);
        expect(f.receipt).not.toHaveBeenCalled();
        await f.service.failPayment(String(result.id), 'Declined');
        expect(await f.paymentModel.countDocuments({ checkoutGroupId: result.checkoutGroupId, status: 'FAILED' })).toBe(3);
        expect((await f.quote()).outstandingAmount).toBe(431);
    });
});
