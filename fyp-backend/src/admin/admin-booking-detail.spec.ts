import { Types } from 'mongoose';
import { AdminService } from './admin.service';
const query = (value: unknown): any => {
    const q: any = { select: jest.fn(() => q), populate: jest.fn(() => q), sort: jest.fn(() => q), lean: jest.fn(async () => value) };
    return q;
};
describe('Admin booking cancellation and financial detail', () => {
    it('returns the existing payment/refund records using the loaded canonical booking ID', async () => {
        const bookingId = new Types.ObjectId();
        const booking = { _id: bookingId, status: 'cancelled', cancelledBy: 'organizer', cancellationReason: 'Testing purpose', cancelledAt: new Date() };
        const payments = [{ vendorOrderId: bookingId, amount: 2000, status: 'SUCCESS', type: 'DOWN_PAYMENT' }];
        const refund = { vendorOrderId: bookingId, amountPaid: 2000, refundAmount: 0, withheldAmount: 2000, status: 'PENDING' };
        const vendorModel = { findById: jest.fn(() => query(booking)), find: () => query([]) };
        const paymentModel = { find: jest.fn(() => query(payments)) };
        const refundModel = { findOne: jest.fn(() => query(refund)) };
        const payoutModel = { findOne: jest.fn(() => query(null)) };
        const service = new AdminService(vendorModel as any, { findOne: () => query({}) } as any, paymentModel as any, payoutModel as any, refundModel as any, {} as any, { find: () => query([]) } as any);
        const result = await service.getBookingDetail(bookingId.toHexString().toUpperCase());
        expect(result).toMatchObject({ vendorOrder: booking, payments, refund });
        expect(paymentModel.find).toHaveBeenCalledWith({ vendorOrderId: bookingId });
        expect(refundModel.findOne).toHaveBeenCalledWith({ vendorOrderId: bookingId });
        expect(payoutModel.findOne).toHaveBeenCalledWith({ vendorOrderId: bookingId });
    });
    it('does not query unrelated financial records for a missing booking', async () => {
        const paymentModel = { find: jest.fn() };
        const service = new AdminService({ findById: () => query(null) } as any, {} as any, paymentModel as any, {} as any, {} as any, {} as any, { find: () => query([]) } as any);
        expect(await service.getBookingDetail(new Types.ObjectId().toString())).toBeNull();
        expect(paymentModel.find).not.toHaveBeenCalled();
    });
});

describe('Admin booking type display metadata', () => {
    it('resolves only the booked package type and loads the event city timezone', async () => {
        const bookingId = new Types.ObjectId();
        const booking = { _id: bookingId, packageId: 'delivery', vendorId: { packages: [{ _id: 'other', bookingType: 'DURATION_BASED' }, { _id: 'delivery', bookingType: 'DELIVERY_BASED' }] } };
        const orderQuery = query({ eventTime: '13:00', eventDurationMinutes: 180, eventCityId: { name: 'Islamabad', timeZone: 'Asia/Karachi' },
            eventAddress: 'Saved event venue', selectedCategoryIds: [{ name: 'Makeup' }, { name: 'Photography' }] });
        const service = new AdminService({ findById: () => query(booking), find: () => query([]) } as any, { findOne: () => orderQuery } as any, { find: () => query([]) } as any, { findOne: () => query(null) } as any, { findOne: () => query(null) } as any, {} as any, { find: () => query([]) } as any);
        const result = await service.getBookingDetail(bookingId.toString());
        expect(result?.vendorOrder.bookingType).toBe('DELIVERY_BASED');
        expect(orderQuery.populate).toHaveBeenCalledWith({ path: 'eventCityId', select: 'name stateProvinceName countryName timeZone' });
        expect(orderQuery.populate).toHaveBeenCalledWith({ path: 'selectedCategoryIds', select: 'name' });
        expect(result?.order).toMatchObject({
            eventDurationMinutes: 180,
            eventCityId: { name: 'Islamabad', timeZone: 'Asia/Karachi' },
            eventAddress: 'Saved event venue',
            selectedCategoryIds: [{ name: 'Makeup' }, { name: 'Photography' }],
        });
    });
    it('leaves an unknown legacy package type unspecified instead of guessing delivery', async () => {
        const bookingId = new Types.ObjectId();
        const booking = { _id: bookingId, packageId: 'deleted-package', vendorId: { packages: [] } };
        const service = new AdminService({ findById: () => query(booking), find: () => query([]) } as any, { findOne: () => query({}) } as any, { find: () => query([]) } as any, { findOne: () => query(null) } as any, { findOne: () => query(null) } as any, {} as any, { find: () => query([]) } as any);
        expect((await service.getBookingDetail(bookingId.toString()))?.vendorOrder.bookingType).toBeNull();
    });
});

it('returns each stored request once and uses the selected package slot from vendor proposals', async () => {
    const id = new Types.ObjectId();
    const siblingId = new Types.ObjectId();
    const orderId = new Types.ObjectId();
    const clientId = new Types.ObjectId();
    const oldStart = new Date('2026-11-25T09:00:00Z');
    const oldEnd = new Date('2026-11-25T10:00:00Z');
    const newStart = new Date('2026-11-26T09:00:00Z');
    const newEnd = new Date('2026-11-26T11:00:00Z');
    const requestedAt = new Date('2026-11-23');
    const respondedAt = new Date('2026-11-24');
    const requestId = new Types.ObjectId();
    const proposal = {
        id: 'proposal', reason: 'Vendor availability', status: 'ACCEPTED', requestedAt, resolvedAt: respondedAt,
        slots: [{ bookingId: siblingId }, { bookingId: id, currentStart: oldStart, currentEnd: oldEnd, proposedStart: newStart, proposedEnd: newEnd }],
    };
    const requestModel = { find: jest.fn(() => query([{
        _id: requestId, requestedBy: clientId, reason: 'Client availability', status: 'ACCEPTED',
        createdAt: requestedAt, respondedAt, oldServiceStartDateTime: oldStart, oldServiceEndDateTime: oldEnd,
        newServiceStartDateTime: newStart, newServiceEndDateTime: newEnd,
    }])) };
    const service = new AdminService(
        { findById: () => query({ _id: id }), find: () => query([{ vendorScheduleProposal: proposal, vendorScheduleProposalHistory: [proposal] }]) } as any,
        { findOne: () => query({ _id: orderId, vendorOrders: [id, siblingId], organizerId: { _id: clientId }, eventCityId: { timeZone: 'Asia/Karachi' } }) } as any,
        { find: () => query([]) } as any, { findOne: () => query(null) } as any,
        { findOne: () => query(null) } as any, {} as any, requestModel as any,
    );
    const detail = await service.getBookingDetail(String(id));
    expect(requestModel.find).toHaveBeenCalledWith({ vendorOrderId: id });
    expect(detail?.rescheduleHistory).toHaveLength(2);
    expect(detail?.rescheduleHistory).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: String(requestId), requestedBy: 'Client', respondedBy: 'Vendor',
            requestedAt, respondedAt, reason: 'Client availability', oldStart, oldEnd, newStart, newEnd }),
        expect.objectContaining({ id: 'proposal', requestedBy: 'Vendor', respondedBy: 'Client',
            requestedAt, respondedAt, reason: 'Vendor availability', oldStart, oldEnd, newStart, newEnd }),
    ]));
});

it('resolves booked categories for legacy orders without saved service selections', async () => {
    const orderId = new Types.ObjectId();
    const bookingId = new Types.ObjectId();
    const category = (name: string) => ({ vendorId: { buisnessCategory: { name } } });
    const find = jest.fn((filter) => query(filter.replacementOutcome
        ? [category('Makeup'), category('Photography'), category('Makeup'), { vendorId: null }]
        : []));
    const service = new AdminService(
        { findById: () => query({ _id: bookingId }), find } as any,
        { findOne: () => query({ _id: orderId, vendorOrders: [bookingId] }) } as any,
        { find: () => query([]) } as any, { findOne: () => query(null) } as any,
        { findOne: () => query(null) } as any, {} as any, { find: () => query([]) } as any,
    );
    const detail = await service.getBookingDetail(String(bookingId));
    expect(detail?.bookedServiceCategories).toEqual(['Makeup', 'Photography']);
    expect(find).toHaveBeenCalledWith({
        $or: [{ orderId }, { _id: { $in: [bookingId] } }],
        replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' },
    });
});
