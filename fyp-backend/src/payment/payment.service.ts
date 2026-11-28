import { renderEventifyPaymentEmail } from '../email/payment-email-layout';
import { currencyOf, currencySymbol, roundMoney } from '../common/utils/currency';
import type { City } from '../schemas/city.schema';
import { ChatGateway } from '../chat/chat.gateway';
import { displayDeliveryWeight } from '../common/utils/delivery-booking';
import { effectiveDownPaymentDeadline, withBookingPaymentLock, applyLegacyPaymentWindow, paymentVerificationOverdue, servicePaymentCutoff } from '../common/utils/booking-payment-window';
import { ClientSession, Types } from 'mongoose';
import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
    createHash,
    createHmac,
    timingSafeEqual,
} from 'crypto';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { VendorOrder } from 'src/schemas/vendor-order.schema';
import { Order } from 'src/schemas/order.schema';
import { Payment } from 'src/schemas/payment.schema';
import { PaymentBreakdown } from './payment.types';
import { PayoutService } from 'src/payout/payout.service';
import { User } from 'src/schemas/user.schema';
import { RescheduleRequest } from 'src/schemas/reschedule-request.schema';
import { EmailService } from 'src/email/email.service';

@Injectable()
export class PaymentService {
    constructor(
        @InjectModel(VendorOrder.name)
        private readonly vendorOrderModel: Model<VendorOrder>,

        @InjectModel(RescheduleRequest.name)
        private readonly rescheduleRequestModel: Model<RescheduleRequest>,

        @InjectModel(Order.name)
        private readonly orderModel: Model<Order>,

        @InjectModel(Payment.name)
        private readonly paymentModel: Model<Payment>,

        @InjectModel(User.name)
        private readonly userModel: Model<User>,
        private readonly emailService: EmailService,
        private readonly payoutService: PayoutService,
        private readonly configService: ConfigService,
        private readonly chatGateway: ChatGateway,
    ) {}

    private async normalizeLegacyPaymentWindow(booking:any) {
        if(booking.paymentPreparationMinutes != null || !booking.eventStartDateTime)return;
        const vendor=await this.userModel.findById(booking.vendorId).select('availabilitySettings').lean();
        const order=await this.orderModel.findById(booking.orderId).lean();
        const city=order?.eventCityId?await this.vendorOrderModel.db.model('City').findById(order.eventCityId).select('timeZone').lean():null;
        applyLegacyPaymentWindow(booking,(vendor as any)?.availabilitySettings,(city as any)?.timeZone||'UTC');
    }

    private getVerificationSecret(): string {
    const secret =
        this.configService.get<string>(
            'JWT_SECRET',
        );

    if (!secret) {
        throw new Error(
            'JWT_SECRET is not configured',
        );
    }

    return secret;
}

private createPaymentVerificationToken(
    paymentId: string,
    vendorOrderId: string,
): string {
    const payload = Buffer.from(
        JSON.stringify({
            paymentId,
            vendorOrderId,
        }),
        'utf8',
    ).toString('base64url');

    const signature = createHmac(
        'sha256',
        this.getVerificationSecret(),
    )
        .update(
            `eventify-payment-receipt:${payload}`,
        )
        .digest('base64url');

    return `${payload}.${signature}`;
}

buildPaymentVerificationUrl(
    paymentId: string,
    vendorOrderId: string,
): string {
    const token =
        this.createPaymentVerificationToken(
            paymentId,
            vendorOrderId,
        );

    const baseUrl =
        (
            this.configService.get<string>(
                'PUBLIC_API_URL',
            ) ||
            'https://eventify-hub.onrender.com'
        ).replace(/\/+$/, '');

    return `${baseUrl}/payment/verify/${encodeURIComponent(
        token,
    )}`;
}

private async getCombinedReceipt(payment: Pick<Payment, 'checkoutGroupId' | 'organizerId' | 'orderId' | 'vendorId' | 'currency' | 'type'>) {
    if (!payment.checkoutGroupId) return undefined;
    const rows = await this.paymentModel.find({
        checkoutGroupId: payment.checkoutGroupId, organizerId: payment.organizerId,
        orderId: payment.orderId, ...(payment.type === 'REMAINING' ? {} : { vendorId: payment.vendorId }), status: 'SUCCESS',
    }).sort({ _id: 1 }).lean();
    if (!rows.length) return undefined;
    const bookings = await this.vendorOrderModel.find({ _id: { $in: rows.map(row => row.vendorOrderId) } }).lean();
    const first = rows[0];
    const vendors = payment.type === 'REMAINING' ? await this.paymentVendorNames(rows.map(row => row.vendorId)) : undefined;
    return {
        groupId: String(payment.checkoutGroupId),
        amount: roundMoney(rows.reduce((sum, row) => sum + row.amount, 0)),
        packages: rows.map(row => ({
            name: bookings.find(item => String(item._id) === String(row.vendorOrderId))?.serviceName || 'Package',
            amount: row.amount,
            ...(vendors ? { vendorName: vendors.get(String(row.vendorId)) || 'Vendor' } : {}),
        })),
        method: first.method, transactionRef: first.transactionRef, paidAt: first.paidAt,
        verificationUrl: this.buildPaymentVerificationUrl(String(first._id), String(first.vendorOrderId)),
    };
}

async verifyPaymentReceipt(
    token: string,
) {
    const parts = String(
        token || '',
    ).split('.');

    if (parts.length !== 2) {
        throw new NotFoundException(
            'Invalid payment verification link',
        );
    }

    const [
        payloadPart,
        suppliedSignature,
    ] = parts;

    const expectedSignature =
        createHmac(
            'sha256',
            this.getVerificationSecret(),
        )
            .update(
                `eventify-payment-receipt:${payloadPart}`,
            )
            .digest('base64url');

    const suppliedBuffer =
        Buffer.from(
            suppliedSignature,
            'utf8',
        );

    const expectedBuffer =
        Buffer.from(
            expectedSignature,
            'utf8',
        );

    if (
        suppliedBuffer.length !==
            expectedBuffer.length ||
        !timingSafeEqual(
            suppliedBuffer,
            expectedBuffer,
        )
    ) {
        throw new NotFoundException(
            'Invalid payment verification link',
        );
    }

    let payload: {
        paymentId?: string;
        vendorOrderId?: string;
    };

    try {
        payload = JSON.parse(
            Buffer.from(
                payloadPart,
                'base64url',
            ).toString('utf8'),
        );
    } catch {
        throw new NotFoundException(
            'Invalid payment verification link',
        );
    }

    if (
        !payload.paymentId ||
        !payload.vendorOrderId
    ) {
        throw new NotFoundException(
            'Invalid payment verification link',
        );
    }

    const payment =
    await this.paymentModel
        .findById(
            payload.paymentId,
        )
        .lean();

if (
    !payment ||
    payment.status !== 'SUCCESS' ||
    String(
        payment.vendorOrderId,
    ) !==
        String(
            payload.vendorOrderId,
        )
) {
    throw new NotFoundException(
        'Verified payment not found',
    );
}

    const vendorOrder =
        await this.vendorOrderModel
            .findById(
                payload.vendorOrderId,
            )
            .lean();

    if (!vendorOrder) {
        throw new NotFoundException(
            'Booking not found',
        );
    }

    const [
        client,
        vendor,
        successfulPayments,
    ] = await Promise.all([
        this.userModel
            .findById(
                payment.organizerId,
            )
            .select('name')
            .lean(),

        this.userModel
            .findById(
                payment.vendorId,
            )
            .select('name packages._id packages.packageName')
            .lean(),

        this.paymentModel
            .find({
                vendorOrderId:
                    vendorOrder._id,

                status:
                    'SUCCESS',
            })
            .select('amount')
            .lean(),
    ]);

    const totalAmount =
        Number(
            vendorOrder.finalAmount ??
                vendorOrder.price ??
                0,
        );

    const paidSoFar =
        successfulPayments.reduce(
            (
                total,
                item,
            ) =>
                total +
                Number(
                    item.amount ||
                        0,
                ),
            0,
        );

    const remainingAmount =
        Math.max(
            roundMoney(totalAmount -
                paidSoFar),
            0,
        );

    const bookedPackage = vendor?.packages?.find(
        (item: any) => String(item._id) === String(vendorOrder.packageId),
    );
    const order = await this.orderModel.findById(vendorOrder.orderId)
        .select('eventCityId').populate({ path: 'eventCityId', select: 'timeZone' }).lean();

    const combinedReceipt = await this.getCombinedReceipt(payment);

    return {
        verified: true,
        ...(combinedReceipt ? { combinedReceipt } : {}),
        currency: currencyOf(vendorOrder),
        delivery: combinedReceipt ? undefined : vendorOrder.delivery,
        deliveryStartDateTime: !combinedReceipt && vendorOrder.delivery ? vendorOrder.eventStartDateTime : undefined,
        packageName: bookedPackage?.packageName || vendorOrder.serviceName || 'N/A',
        eventTimeZone: (order?.eventCityId as any)?.timeZone || 'UTC',

        bookingReference:
            `EH-${String(
                combinedReceipt?.groupId ?? vendorOrder._id,
            )
                .slice(-8)
                .toUpperCase()}`,

        clientName:
            client?.name ||
            'Client',

        vendorName:
            vendor?.name ||
            'Vendor',

        serviceName:
            vendorOrder.serviceName ||
            'N/A',

        paymentType:
            payment.type,

        amountPaid:
            combinedReceipt?.amount ?? Number(payment.amount || 0),

        paymentMethod:
            payment.method ||
            null,

        transactionReference:
            payment.transactionRef ||
            null,

        paidAt:
            payment.paidAt ||
            null,

        transactionStatus:
            payment.status,

        bookingPaymentStatus:
            vendorOrder.paymentStatus,

        totalAmount,

        paidSoFar,

        remainingAmount,
    };
}

  private async assertOrganizerOwnsVendorOrder(
    vendorOrderId: string,
    organizerId: string,
) {
    const vendorOrder =
        await this.vendorOrderModel.findById(
            vendorOrderId,
        );

    if (!vendorOrder) {
        throw new NotFoundException(
            'Vendor order not found',
        );
    }

    const order =
        await this.orderModel.findById(
            vendorOrder.orderId,
        );

    if (!order) {
        throw new NotFoundException(
            'Parent order not found',
        );
    }

    if (
        order.organizerId.toString() !==
        organizerId
    ) {
        throw new ForbiddenException(
            'You do not own this booking.',
        );
    }

    return order;
}

    // ===== Read-only status / breakdown, used by mobile UI =====
    private async findSuccessfulBookingPayments(booking: VendorOrder, order: Order) {
        const direct = await this.paymentModel.find({ vendorOrderId: booking._id, status: 'SUCCESS' }).lean();
        if (!order._id || !booking.vendorId) return direct;

        // Older combined allocations can be visible in the order ledger even
        // when the booking-reference query misses them. Match the exact booking
        // and deduplicate before calculating or reconciling its balance.
        const grouped = await this.paymentModel.find({
            orderId: order._id, vendorId: booking.vendorId, organizerId: order.organizerId,
            checkoutGroupId: { $ne: null }, status: 'SUCCESS',
        }).lean();
        const byId = new Map(direct.map(row => [String(row._id), row]));
        for (const row of grouped) {
            if (String(row.vendorOrderId) === String(booking._id)) byId.set(String(row._id), row);
        }
        return [...byId.values()];
    }

    async getPaymentStatus(
    vendorOrderId: string,
    organizerId: string,
): Promise<PaymentBreakdown> {
        const vendorOrder =
            await this.vendorOrderModel.findById(vendorOrderId);

        if (!vendorOrder) {
            throw new NotFoundException('Vendor order not found');
        }

const order = await this.assertOrganizerOwnsVendorOrder(
    vendorOrderId,
    organizerId,
);
        const bookingAmount =
    vendorOrder.finalAmount ??
    vendorOrder.price;

const successfulPayments = await this.findSuccessfulBookingPayments(vendorOrder, order);

const paidAmount =
    successfulPayments.reduce(
        (sum, payment) =>
            sum + Number(payment.amount || 0),
        0,
    );

    const confirmedGroupPayment = successfulPayments.find(payment => payment.type === 'DOWN_PAYMENT' && payment.checkoutGroupId && payment.amount > 0);
    if (confirmedGroupPayment && vendorOrder.status === 'accepted' &&
        ['PAYMENT_REQUIRED', 'PAYMENT_FAILED'].includes(vendorOrder.paymentStatus)) {
        const paid = roundMoney(paidAmount);
        const remaining = Math.max(roundMoney(bookingAmount - paid), 0);
        const correctedStatus = remaining === 0 ? 'PAID' : 'PARTIALLY_PAID';
        const corrected = await this.vendorOrderModel.findOneAndUpdate(
            { _id: vendorOrder._id, status: 'accepted', paymentStatus: vendorOrder.paymentStatus, __v: vendorOrder.__v },
            { $set: {
                paymentStatus: correctedStatus, remainingAmount: remaining,
                confirmationTime: vendorOrder.confirmationTime || confirmedGroupPayment.paidAt,
                paymentDeadline: null, holdExpiresAt: null,
            }, $inc: { __v: 1 } },
            { new: true },
        );
        if (corrected) {
            vendorOrder.paymentStatus = corrected.paymentStatus;
            vendorOrder.remainingAmount = corrected.remainingAmount;
        }
    }

    const pendingPayment =
    await this.paymentModel
        .findOne({
            vendorOrderId: vendorOrder._id,
            status: 'PENDING',
        })
        .sort({ createdAt: -1 })
        .lean();

await this.normalizeLegacyPaymentWindow(vendorOrder);
const outstandingAmount = Math.max(
    roundMoney(bookingAmount - paidAmount),
    0,
);

const latestSuccessfulPayment = [...successfulPayments].sort((first, second) =>
    (second.paidAt?.getTime() ?? 0) - (first.paidAt?.getTime() ?? 0) ||
    String(second._id).localeCompare(String(first._id)),
)[0];

const vendor = vendorOrder.vendorId
    ? await this.userModel.findById(vendorOrder.vendorId)
        .select('name email contactDetails.brandName contactDetails.bookingEmail').lean()
    : null;

// The mobile receipt reads this endpoint, rather than /financials. Carry the
// booked timezone here too; old bookings can resolve it from their event city.
let eventTimeZone = vendorOrder.bookingChatTimeZone || (order.eventCityId as any)?.timeZone || 'UTC';
if (!vendorOrder.bookingChatTimeZone && order.eventCityId && !(order.eventCityId as any)?.timeZone) {
    const city = await this.vendorOrderModel.db.model<City>('City')
        .findById(order.eventCityId).select('timeZone').lean();
    eventTimeZone = city?.timeZone || 'UTC';
}

const groupedPayment = successfulPayments.find(payment => payment.type === 'DOWN_PAYMENT' && payment.checkoutGroupId);
const groupedRemaining = successfulPayments.find(payment => payment.type === 'REMAINING' && payment.checkoutGroupId);
const combinedRemainingReceipt = groupedRemaining ? await this.getCombinedReceipt(groupedRemaining) : undefined;
const combinedDownPaymentReceipt = groupedPayment ? await this.getCombinedReceipt(groupedPayment) : undefined;

return {
    vendorOrderId,
    ...(combinedDownPaymentReceipt ? { combinedDownPaymentReceipt } : {}),
    ...(combinedRemainingReceipt ? { combinedRemainingReceipt } : {}),
    organizerId,
    eventTimeZone,
    currency: currencyOf(vendorOrder),
    delivery: vendorOrder.delivery,
    deliveryStartDateTime: vendorOrder.delivery ? vendorOrder.eventStartDateTime : undefined,
    vendor: {
        name: vendor?.name || null,
        brandName: vendor?.contactDetails?.brandName || null,
        email: vendor?.contactDetails?.bookingEmail || vendor?.email || null,
    },
    totalAmount: bookingAmount,

    downPaymentType:
        vendorOrder.downPaymentType ?? null,

    downPaymentPercentage:
        vendorOrder.downPaymentPercentage ?? null,

    downPaymentAmount:
        vendorOrder.downPaymentAmount ?? 0,

    remainingAmount:
        vendorOrder.remainingAmount ??
        Math.max(
            roundMoney(bookingAmount -
                Number(
                    vendorOrder.downPaymentAmount ?? 0,
                )),
            0,
        ),

    paidAmount,
    outstandingAmount,

    paymentVerificationOverdue: paymentVerificationOverdue(vendorOrder,pendingPayment),
    paymentServiceCutoff: servicePaymentCutoff(vendorOrder),
    paymentStatus:
        vendorOrder.paymentStatus,

    paymentDeadline:
    ['PAYMENT_REQUIRED','PAYMENT_FAILED'].includes(vendorOrder.paymentStatus) ? effectiveDownPaymentDeadline(vendorOrder) : null,
    remainingPaymentDeadline: vendorOrder.remainingPaymentDeadline ?? null,

pendingPayment: pendingPayment
    ? {
          paymentId:
              pendingPayment._id.toString(),
          type: String(
              pendingPayment.type || '',
          ),
          amount: Number(
              pendingPayment.amount || 0,
          ),
          method: String(
              pendingPayment.method || '',
          ),
      }
    : null,

    latestSuccessfulPayment:
    latestSuccessfulPayment
        ? {
              ...(latestSuccessfulPayment.checkoutGroupId ? { checkoutGroupId: String(latestSuccessfulPayment.checkoutGroupId) } : {}),
              paymentId:
                  latestSuccessfulPayment._id.toString(),

              type: String(
                  latestSuccessfulPayment.type || '',
              ),

              amount: Number(
                  latestSuccessfulPayment.amount || 0,
              ),

              method: String(
                  latestSuccessfulPayment.method || '',
              ),

              transactionRef:
                  latestSuccessfulPayment.transactionRef ??
                  null,

              paidAt:
                  latestSuccessfulPayment.paidAt ??
                  null,
                verificationUrl:
                    this.buildPaymentVerificationUrl(
                        latestSuccessfulPayment._id.toString(),
                        vendorOrder._id.toString(),
                    ),
                
          }
        : null,
};
    }

    // ===== Organizer initiates the down payment =====
    private async withCheckoutLocks<T>(ids: Types.ObjectId[], work: (session: ClientSession) => Promise<T>) {
        if (!ids.length) throw new ConflictException('No packages found for this payment.');
        const sorted = [...new Set(ids.map(String))].sort();
        return withBookingPaymentLock(this.vendorOrderModel.db, this.vendorOrderModel, sorted[0], async session => {
            for (const id of sorted.slice(1)) {
                await this.vendorOrderModel.updateOne({ _id: id }, { $inc: { __v: 1 } }, { session });
            }
            return work(session);
        });
    }

    private async vendorDownPaymentQuote(anchor: VendorOrder, order: Order, session?: ClientSession) {
        const reschedule = await this.rescheduleRequestModel.exists({
            orderId: order._id, resolutionStatus: { $in: ['PENDING', 'REPLACEMENT_REQUIRED'] },
        }).session(session ?? null);
        if (reschedule) throw new ConflictException('Payment is temporarily unavailable while the date/time change is being resolved.');
        const bookings = await this.vendorOrderModel.find({
            orderId: order._id, vendorId: anchor.vendorId, status: 'accepted',
            paymentStatus: { $in: ['PAYMENT_REQUIRED', 'PAYMENT_FAILED'] },
            replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' },
        }).sort({ _id: 1 }).session(session ?? null);
        const blocked = await this.paymentModel.distinct('vendorOrderId', {
            vendorOrderId: { $in: bookings.map(booking => booking._id) },
            type: 'DOWN_PAYMENT', status: { $in: ['PENDING', 'SUCCESS'] },
        }).session(session ?? null);
        const grouped = await this.paymentModel.find({
            orderId: order._id, vendorId: anchor.vendorId, organizerId: order.organizerId,
            checkoutGroupId: { $ne: null }, type: 'DOWN_PAYMENT', status: { $in: ['PENDING', 'SUCCESS'] },
        }).session(session ?? null).lean();
        const blockedIds = new Set([...blocked.map(String), ...grouped.map(row => String(row.vendorOrderId))]);
        const currency = currencyOf(anchor);
        const packages: { vendorOrderId: string; name: string; total: number; amount: number; deadline: string }[] = [];
        for (const booking of bookings) {
            if (blockedIds.has(String(booking._id)) || currencyOf(booking) !== currency) continue;
            await this.normalizeLegacyPaymentWindow(booking);
            const deadline = effectiveDownPaymentDeadline(booking);
            if (!deadline || deadline.getTime() <= Date.now()) continue;
            const amount = Number(booking.downPaymentAmount ?? NaN);
            const total = Number(booking.finalAmount ?? booking.price);
            if (!Number.isFinite(amount) || !Number.isFinite(total) || amount < 0 || amount > total || roundMoney(amount) !== amount) {
                throw new ConflictException(`${booking.serviceName}: invalid down-payment amount.`);
            }
            if (amount > 0) packages.push({ vendorOrderId: String(booking._id), name: booking.serviceName, total, amount, deadline: deadline.toISOString() });
        }
        if (!packages.length) throw new ConflictException('No packages currently have a down payment available.');
        const downPaymentAmount = packages.reduce((cents, pkg) => cents + Math.round(pkg.amount * 100), 0) / 100;
        const totalAmount = roundMoney(packages.reduce((sum, pkg) => sum + pkg.total, 0));
        const quoteKey = createHash('sha256').update(JSON.stringify([String(order._id), String(anchor.vendorId), currency, packages])).digest('hex');
        return {
            currency, packages, quoteKey, downPaymentAmount, totalAmount, organizerId: String(order.organizerId),
            remainingAmount: roundMoney(totalAmount - downPaymentAmount), paidSoFar: 0,
            outstandingAmount: totalAmount, fullyPaid: false, paymentStatus: 'PAYMENT_REQUIRED',
            paymentDeadline: packages.map(pkg => pkg.deadline).sort()[0],
            eventTimeZone: (order.eventCityId as any)?.timeZone || anchor.bookingChatTimeZone || 'UTC',
            vendorOrderId: String(anchor._id),
        };
    }

    async getVendorDownPaymentQuote(vendorOrderId: string, organizerId: string) {
        const order = await this.assertOrganizerOwnsVendorOrder(vendorOrderId, organizerId);
        const anchor = await this.vendorOrderModel.findById(vendorOrderId);
        if (!anchor) throw new NotFoundException('Vendor booking not found.');
        return this.vendorDownPaymentQuote(anchor, order);
    }

    async initiateVendorDownPayment(vendorOrderId: string, method: string, organizerId: string, quoteKey: string, sendReceipt = true) {
        if (!['card', 'jazzcash', 'easypaisa'].includes(method) || typeof quoteKey !== 'string' || !/^[a-f0-9]{64}$/.test(quoteKey)) {
            throw new BadRequestException('Review the vendor payment and choose a payment method.');
        }
        const order = await this.assertOrganizerOwnsVendorOrder(vendorOrderId, organizerId);
        const anchor = await this.vendorOrderModel.findById(vendorOrderId);
        if (!anchor) throw new NotFoundException('Vendor booking not found.');
        const reviewed = await this.vendorDownPaymentQuote(anchor, order);
        if (reviewed.quoteKey !== quoteKey) throw new ConflictException('Packages or payment amounts changed. Review the checkout again.');
        if (reviewed.currency === 'USD' && method !== 'card') throw new BadRequestException('USD bookings require card payment.');
        const ids = reviewed.packages.map(pkg => new Types.ObjectId(pkg.vendorOrderId));
        return this.withCheckoutLocks(ids, async session => {
            const current = await this.vendorDownPaymentQuote(anchor, order, session);
            if (current.quoteKey !== quoteKey) throw new ConflictException('Packages or payment amounts changed. Review the checkout again.');
            const checkoutGroupId = new Types.ObjectId();
            const records = await this.paymentModel.create(current.packages.map(pkg => ({
                currency: current.currency, vendorOrderId: pkg.vendorOrderId, orderId: order._id,
                organizerId: order.organizerId, vendorId: anchor.vendorId, amount: pkg.amount,
                type: 'DOWN_PAYMENT', status: 'PENDING', sendReceipt, method, checkoutGroupId,
            })), { session, ordered: true });
            if (Date.parse(current.paymentDeadline) <= Date.now()) throw new ConflictException('The down-payment deadline has passed.');
            return { id: records[0]._id, checkoutGroupId, amount: current.downPaymentAmount, status: 'PENDING' };
        });
    }

    private async paymentVendorNames(ids: Types.ObjectId[]) {
        const vendors = await this.userModel.find({ _id: { $in: ids } }).select('name contactDetails.brandName').lean();
        return new Map(vendors.map(vendor => [String(vendor._id), vendor.contactDetails?.brandName || vendor.name || 'Vendor']));
    }

    private async remainingPaymentLines(bookings: VendorOrder[], session?: ClientSession) {
        const payments = await this.paymentModel.find({
            vendorOrderId: { $in: bookings.flatMap(booking => [booking._id, String(booking._id)]) },
            status: { $in: ['PENDING', 'SUCCESS'] },
        }).session(session ?? null).lean();
        const byBooking = new Map<string, typeof payments>();
        for (const payment of payments) {
            const id = String(payment.vendorOrderId);
            const rows = byBooking.get(id) ?? [];
            rows.push(payment);
            byBooking.set(id, rows);
        }
        return bookings.flatMap(booking => {
            const rows = byBooking.get(String(booking._id)) ?? [];
            if (booking.status !== 'completed' || booking.paymentStatus !== 'PARTIALLY_PAID' ||
                booking.replacementOutcome === 'NO_LONGER_ASSIGNED' ||
                rows.some(payment => payment.status === 'PENDING' || payment.type === 'REMAINING')) return [];
            const total = Number(booking.finalAmount ?? booking.price);
            const amount = roundMoney(total - rows.reduce((sum, payment) => sum + Number(payment.amount), 0));
            if (!Number.isFinite(amount) || !Number.isFinite(total) || amount <= 0 || amount > total) return [];
            return [{ vendorOrderId: String(booking._id), vendorId: String(booking.vendorId),
                name: booking.serviceName, total, amount, currency: currencyOf(booking) }];
        });
    }

    private async eventRemainingPaymentQuote(anchor: VendorOrder, order: Order, session?: ClientSession) {
        const currency = currencyOf(anchor);
        const bookings = await this.vendorOrderModel.find({
            orderId: order._id, status: 'completed', paymentStatus: 'PARTIALLY_PAID',
            replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' },
        }).sort({ _id: 1 }).session(session ?? null);
        const packages = (await this.remainingPaymentLines(bookings, session)).filter(pkg => pkg.currency === currency);
        if (packages.length < 2) throw new ConflictException('At least two balances must be available to pay together. Refresh My Events.');
        const amount = packages.reduce((cents, pkg) => cents + Math.round(pkg.amount * 100), 0) / 100;
        const totalAmount = roundMoney(packages.reduce((sum, pkg) => sum + pkg.total, 0));
        const quoteKey = createHash('sha256').update(JSON.stringify(['REMAINING', String(order._id), currency,
            packages.map(pkg => [pkg.vendorOrderId, pkg.vendorId, pkg.amount])])).digest('hex');
        return { packages, currency, quoteKey, totalAmount, paidSoFar: roundMoney(totalAmount - amount),
            outstandingAmount: amount, remainingAmount: amount, downPaymentAmount: 0, fullyPaid: false,
            paymentStatus: 'PARTIALLY_PAID', organizerId: String(order.organizerId), vendorOrderId: String(anchor._id),
            eventTimeZone: (order.eventCityId as any)?.timeZone || anchor.bookingChatTimeZone || 'UTC' };
    }

    async getEventRemainingPaymentQuote(vendorOrderId: string, organizerId: string) {
        const order = await this.assertOrganizerOwnsVendorOrder(vendorOrderId, organizerId);
        const anchor = await this.vendorOrderModel.findById(vendorOrderId);
        if (!anchor) throw new NotFoundException('Vendor booking not found.');
        const quote = await this.eventRemainingPaymentQuote(anchor, order);
        const names = await this.paymentVendorNames(quote.packages.map(pkg => new Types.ObjectId(pkg.vendorId)));
        return { ...quote, packages: quote.packages.map(pkg => ({ ...pkg, vendorName: names.get(pkg.vendorId) || 'Vendor' })) };
    }

    async initiateEventRemainingPayment(vendorOrderId: string, method: string, organizerId: string, quoteKey: string, sendReceipt = true) {
        if (!['card', 'jazzcash', 'easypaisa'].includes(method) || !/^[a-f0-9]{64}$/.test(quoteKey)) {
            throw new BadRequestException('Review the combined balance and choose a payment method.');
        }
        const order = await this.assertOrganizerOwnsVendorOrder(vendorOrderId, organizerId);
        const anchor = await this.vendorOrderModel.findById(vendorOrderId);
        if (!anchor) throw new NotFoundException('Vendor booking not found.');
        const reviewed = await this.eventRemainingPaymentQuote(anchor, order);
        if (reviewed.quoteKey !== quoteKey) throw new ConflictException('Payment amounts changed. Review the checkout again.');
        if (reviewed.currency === 'USD' && method !== 'card') throw new BadRequestException('USD bookings require card payment.');
        return this.withCheckoutLocks(reviewed.packages.map(pkg => new Types.ObjectId(pkg.vendorOrderId)), async session => {
            const current = await this.eventRemainingPaymentQuote(anchor, order, session);
            if (current.quoteKey !== quoteKey) throw new ConflictException('Payment amounts changed. Review the checkout again.');
            const checkoutGroupId = new Types.ObjectId();
            const records = await this.paymentModel.create(current.packages.map(pkg => ({
                currency: current.currency, vendorOrderId: new Types.ObjectId(pkg.vendorOrderId), orderId: order._id,
                organizerId: order.organizerId, vendorId: new Types.ObjectId(pkg.vendorId), amount: pkg.amount,
                type: 'REMAINING', status: 'PENDING', sendReceipt, method, checkoutGroupId,
            })), { session, ordered: true });
            return { id: records[0]._id, checkoutGroupId, amount: current.remainingAmount, status: 'PENDING' };
        });
    }

    async initiatePayment(vendorOrderId: string, method: string, organizerId: string, sendReceipt = true) {
        return withBookingPaymentLock(this.vendorOrderModel.db, this.vendorOrderModel, vendorOrderId,
            session => this.initiateDownPaymentLocked(vendorOrderId, method, organizerId, sendReceipt, session));
    }

    private async initiateDownPaymentLocked(
    vendorOrderId: string,
    method: string,
    organizerId: string,
    sendReceipt = true,
    session: ClientSession,
) {
        const vendorOrder =
            await this.vendorOrderModel.findById(vendorOrderId).session(session);

        if (!vendorOrder) {
            throw new NotFoundException('Vendor order not found');
        }

        if (currencyOf(vendorOrder) === 'USD' && method !== 'card') {
            throw new BadRequestException('USD bookings require card payment.');
        }
        const order =
    await this.assertOrganizerOwnsVendorOrder(
        vendorOrderId,
        organizerId,
    );

        const unresolvedReschedule = await this.rescheduleRequestModel.exists({
            orderId: order._id,
            resolutionStatus: { $in: ['PENDING', 'REPLACEMENT_REQUIRED'] },
        });
        if (unresolvedReschedule) {
            throw new ConflictException(
                'Payment is temporarily unavailable while the date/time change is being resolved.',
            );
        }

        if (vendorOrder.paymentStatus === 'PAID') {
            throw new ConflictException(
                'This booking is already paid.',
            );
        }

        if (
            vendorOrder.paymentStatus !== 'PAYMENT_REQUIRED' &&
            vendorOrder.paymentStatus !== 'PAYMENT_FAILED'
        ) {
            throw new ConflictException(
                'Payment is not currently required for this booking.',
            );
        }

        if (vendorOrder.status !== 'accepted') throw new ConflictException('This booking is not available for a down payment.');
        await this.normalizeLegacyPaymentWindow(vendorOrder);
        const deadline = effectiveDownPaymentDeadline(vendorOrder);
        if (!deadline || deadline.getTime() <= Date.now()) {
            throw new ConflictException('The down-payment deadline has passed. This unpaid vendor booking is no longer available for payment.');
        }

        const bookingAmount =
    Number(
        vendorOrder.finalAmount ??
        vendorOrder.price,
    )
    if (vendorOrder.downPaymentAmount == null) {
    throw new BadRequestException(
        'Down payment amount not calculated for this booking yet.',
    );
}
const requiredDownPayment =
    Number(
        vendorOrder.downPaymentAmount,
    );

    
if (
    !Number.isFinite(bookingAmount) ||
    bookingAmount < 0
) {
    throw new BadRequestException(
        'Booking amount is invalid.',
    );
}

if (
    !Number.isFinite(requiredDownPayment) ||
    requiredDownPayment < 0 ||
    requiredDownPayment > bookingAmount
) {
    throw new BadRequestException(
        'Down payment amount is invalid for this booking.',
    );
}

        // Prevent duplicate pending down-payment transactions
        const existingPendingPayment =
            await this.paymentModel.findOne({
            vendorOrderId: vendorOrder._id,
                type: 'DOWN_PAYMENT',
                status: 'PENDING',
            }).session(session);

        if (existingPendingPayment) {
            throw new ConflictException(
                'A down payment is already pending for this booking.',
            );
        }

        // Prevent duplicate successful down payment
        const existingSuccessfulDownPayment =
            await this.paymentModel.findOne({
            vendorOrderId: vendorOrder._id,
                type: 'DOWN_PAYMENT',
                status: 'SUCCESS',
            }).session(session);

        if (existingSuccessfulDownPayment) {
            throw new ConflictException(
                'Down payment has already been completed for this booking.',
            );
        }

        if (deadline.getTime() <= Date.now()) throw new ConflictException('The down-payment deadline has passed.');
        const [payment] = await this.paymentModel.create([{
            currency: currencyOf(vendorOrder),
            vendorOrderId: vendorOrder._id,
            orderId: order._id,
            organizerId: order.organizerId,
            vendorId: vendorOrder.vendorId,
            amount: requiredDownPayment,
            type: 'DOWN_PAYMENT',
            status: 'PENDING',
            sendReceipt,
            method,
        }], {session});

        if (deadline.getTime() <= Date.now()) throw new ConflictException('The down-payment deadline has passed.');
        // Real gateway integration will confirm or fail this payment later.
        return payment;
    }

    private escapeHtml(
    value: unknown,
): string {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

private buildPaymentReceiptEmail(
    data: {
        currency?: string;
        amount: number;
        paymentType: string;
        method: string;
        transactionRef: string;
        paidAt: Date;

        eventName: string;
        eventType?: string | null;
        eventDate?: Date | null;
        eventTime?: string | null;
        eventDurationMinutes?: number | null;
        guests?: number | null;
        eventAddress?: string | null;

        vendorName: string;
        brandName?: string | null;
        vendorPhone?: string | null;
        vendorEmail?: string | null;
        vendorAddress?: string | null;

        categoryName?: string | null;
        delivery?: any;
        bookingType?: string | null;
        eventTimeZone?: string | null;
        packages?: { name: string; amount: number; total: number; remaining: number; quantity?: number | null; people?: number | null; pricing?: string | null; start?: Date | null; end?: Date | null }[];
        packageName?: string | null;
        pricingMethod?: string | null;
        quantity?: number | null;
        personCount?: number | null;
        groupSize?: number | null;

        serviceStart?: Date | null;
        serviceEnd?: Date | null;

        bookingTotal: number;
        previouslyPaid: number;
        totalPaid: number;
        remainingBalance: number;
        paymentStatus: string;
    },
): string {
    const money = (value: number) =>
        Number(value || 0).toLocaleString('en-PK');

    // eventDate is a calendar date; never shift it into another timezone.
    const formatDate = (value?: Date | null) => {
        if (!value || !Number.isFinite(new Date(value).getTime())) return 'N/A';
        return new Date(value).toLocaleDateString('en-PK', { dateStyle: 'medium', timeZone: 'UTC' });
    };
    const formatEventTime = (value?: string | null) => {
        const match = value?.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
        if (!match) return 'N/A';
        const hour = Number(match[1]); const minute = Number(match[2]);
        const period = match[3]?.toUpperCase();
        if (minute > 59 || hour > (period ? 12 : 23) || (period && hour < 1)) return 'N/A';
        return `${hour % 12 || 12}:${match[2]} ${period || (hour >= 12 ? 'PM' : 'AM')}`;
    };
    const formatDateTime = (value?: Date | null) => {
        if (!value || !Number.isFinite(new Date(value).getTime())) return 'N/A';
        const timeZone = data.eventTimeZone || 'UTC';
        try {
            return `${new Date(value).toLocaleString('en-PK', {
                dateStyle: 'medium', timeStyle: 'short', hour12: true, timeZone,
            })} (${timeZone})`;
        } catch { return 'N/A'; }
    };
    const serviceTimes = data.bookingType === 'DELIVERY_BASED'
        ? [{ label: 'Delivery at', value: data.serviceStart }]
        : [{ label: 'Service Start', value: data.serviceStart }, { label: 'Service End', value: data.serviceEnd }];

    const formatDuration = (
        minutes?: number | null,
    ) => {
        if (
            !minutes ||
            !Number.isFinite(minutes)
        ) {
            return 'N/A';
        }

        const hours = Math.floor(
            minutes / 60,
        );

        const remainingMinutes =
            minutes % 60;

        if (
            hours > 0 &&
            remainingMinutes > 0
        ) {
            return `${hours} hr ${remainingMinutes} min`;
        }

        if (hours > 0) {
            return `${hours} hr`;
        }

        return `${remainingMinutes} min`;
    };

    const paymentType =
        data.paymentType ===
        'DOWN_PAYMENT'
            ? 'Down Payment'
            : data.paymentType ===
                'REMAINING'
              ? 'Remaining Payment'
              : data.paymentType;

    const method =
        data.method === 'card'
            ? 'Credit / Debit Card'
            : data.method ===
                'jazzcash'
              ? 'JazzCash'
              : data.method ===
                  'easypaisa'
                ? 'EasyPaisa'
                : data.method;

    return renderEventifyPaymentEmail('Payment Receipt', `


      <div
        style="
          font-size:22px;
          font-weight:700;
          color:#278A4B;
        "
      >
        Payment Successful
      </div>

      <p>
        Your payment has been confirmed successfully.
      </p>

      <div
        style="
          margin-top:24px;
          font-size:17px;
          font-weight:700;
          color:#7D0C72;
        "
      >
        Event Details
      </div>

      <div
        style="
          margin-top:12px;
          padding:18px;
          background:#FAF5F9;
          border-radius:12px;
        "
      >
        <div>
          <strong>Event Name:</strong>
          ${this.escapeHtml(data.eventName)}
        </div>

        <div style="margin-top:8px;">
          <strong>Event Type:</strong>
          ${this.escapeHtml(
              data.eventType || 'N/A',
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Event Date:</strong>
          ${this.escapeHtml(
              formatDate(data.eventDate),
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Event Time:</strong>
          ${this.escapeHtml(
              formatEventTime(data.eventTime),
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Duration:</strong>
          ${this.escapeHtml(
              formatDuration(
                  data.eventDurationMinutes,
              ),
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Guests:</strong>
          ${this.escapeHtml(
              data.guests ?? 'N/A',
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Event Address:</strong>
          ${this.escapeHtml(
              data.eventAddress || 'N/A',
          )}
        </div>
      </div>

      <div
        style="
          margin-top:24px;
          font-size:17px;
          font-weight:700;
          color:#7D0C72;
        "
      >
        Vendor Details
      </div>

      <div
        style="
          margin-top:12px;
          padding:18px;
          background:#FAF5F9;
          border-radius:12px;
        "
      >
        <div>
          <strong>Brand Name:</strong>
          ${this.escapeHtml(
              data.brandName ||
                  data.vendorName,
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Vendor Name:</strong>
          ${this.escapeHtml(
              data.vendorName,
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Contact Number:</strong>
          ${this.escapeHtml(
              data.vendorPhone || 'N/A',
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Booking Email:</strong>
          ${this.escapeHtml(
              data.vendorEmail || 'N/A',
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Office Address:</strong>
          ${this.escapeHtml(
              data.vendorAddress || 'N/A',
          )}
        </div>
      </div>

      <div
        style="
          margin-top:24px;
          font-size:17px;
          font-weight:700;
          color:#7D0C72;
        "
      >
        Service Details
      </div>

      <div
        style="
          margin-top:12px;
          padding:18px;
          background:#FAF5F9;
          border-radius:12px;
        "
      >
        <div>
          <strong>Category:</strong>
          ${this.escapeHtml(
              data.categoryName || 'N/A',
          )}
        </div>

        ${data.packages ? data.packages.map(pkg => `
          <div style="margin-top:12px;">
            <strong>${this.escapeHtml(pkg.name)}</strong>
            <div>Package total: ${currencySymbol(data.currency)} ${money(pkg.total)}</div>
            <div>Down payment: ${currencySymbol(data.currency)} ${money(pkg.amount)}</div>
            <div>Remaining: ${currencySymbol(data.currency)} ${money(pkg.remaining)}</div>
            ${pkg.pricing ? `<div>Pricing: ${this.escapeHtml(pkg.pricing.replace(/_/g, ' '))}</div>` : ''}
            ${pkg.quantity != null ? `<div>Quantity: ${this.escapeHtml(pkg.quantity)}</div>` : ''}
            ${pkg.people != null ? `<div>People: ${this.escapeHtml(pkg.people)}</div>` : ''}
            ${pkg.start ? `<div>Service start: ${this.escapeHtml(formatDateTime(pkg.start))}</div>` : ''}
            ${pkg.end ? `<div>Service end: ${this.escapeHtml(formatDateTime(pkg.end))}</div>` : ''}
          </div>`).join('') : `
        <div style="margin-top:8px;">
          <strong>Package:</strong>
          ${this.escapeHtml(
              data.packageName || 'N/A',
          )}
        </div>

        ${data.pricingMethod ? `<div style="margin-top:8px;"><strong>Pricing:</strong> ${this.escapeHtml(({ FIXED: 'Fixed Package', PER_PERSON: 'Per Person', GROUP: 'Group Package' } as Record<string, string>)[data.pricingMethod] || data.pricingMethod)}</div>` : ''}
        ${data.quantity != null ? `<div style="margin-top:8px;"><strong>Quantity:</strong> ${this.escapeHtml(data.quantity)}</div>` : ''}
        ${data.pricingMethod === 'PER_PERSON' && data.personCount != null ? `<div style="margin-top:8px;"><strong>People:</strong> ${this.escapeHtml(data.personCount)}</div>` : ''}
        ${data.pricingMethod === 'GROUP' && data.groupSize != null ? `<div style="margin-top:8px;"><strong>People per group:</strong> ${this.escapeHtml(data.groupSize)}</div><div style="margin-top:8px;"><strong>People included:</strong> ${this.escapeHtml(data.groupSize * (data.quantity || 1))}</div>` : ''}
        ${data.delivery ? `<div style="margin-top:8px;">Delivery: ${data.delivery.deliveryFeeType === 'FREE' ? 'Free' : `${currencySymbol(data.currency)} ${money(data.delivery.baseFee)} + extra weight ${currencySymbol(data.currency)} ${money(data.delivery.extraFee)}`}</div>` : ''}
        ${data.delivery?.deliveryFeeType === 'PAID' && data.delivery.deliveryExtraWeightEnabled ? `<div style="margin-top:8px;">Delivery weight: ${displayDeliveryWeight(data.delivery.weightKg, data.delivery.deliveryWeightUnit)} ${data.delivery.deliveryWeightUnit || 'kg'}</div>` : ''}
        ${serviceTimes.map(row => `<div style="margin-top:8px;">
          <strong>${row.label}:</strong> ${this.escapeHtml(formatDateTime(row.value))}
        </div>`).join('')}

        `}

        <div style="margin-top:8px;">
          <strong>Booking Total:</strong>
          ${currencySymbol(data.currency)} ${money(
              data.bookingTotal,
          )}
        </div>
      </div>

      <div
        style="
          margin-top:24px;
          font-size:17px;
          font-weight:700;
          color:#7D0C72;
        "
      >
        Payment Details
      </div>

      <div
        style="
          margin-top:12px;
          padding:18px;
          background:#F8E9F6;
          border-radius:12px;
        "
      >
        <div>
          <strong>Payment Type:</strong>
          ${this.escapeHtml(
              paymentType,
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Amount Paid:</strong>
          ${currencySymbol(data.currency)} ${money(data.amount)}
        </div>

        <div style="margin-top:8px;">
          <strong>Previously Paid:</strong>
          ${currencySymbol(data.currency)} ${money(
              data.previouslyPaid,
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Total Paid:</strong>
          ${currencySymbol(data.currency)} ${money(
              data.totalPaid,
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Remaining Balance:</strong>
          ${currencySymbol(data.currency)} ${money(
              data.remainingBalance,
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Payment Method:</strong>
          ${this.escapeHtml(method)}
        </div>

        <div style="margin-top:8px;">
          <strong>Transaction Reference:</strong>
          ${this.escapeHtml(
              data.transactionRef,
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Paid At:</strong>
          ${this.escapeHtml(
              formatDateTime(
                  data.paidAt,
              ),
          )}
        </div>

        <div style="margin-top:8px;">
          <strong>Payment Status:</strong>
          ${this.escapeHtml(
              data.paymentStatus,
          )}
        </div>
      </div>

      <p
        style="
          margin-top:24px;
          color:#766B73;
        "
      >
        You can also view this receipt inside
        the Eventify Hub app.
      </p>

    `);
}

    private async confirmPaymentLocked(paymentId: string, transactionRef: string | undefined, session: ClientSession) {
        const payment =
            await this.paymentModel.findById(paymentId).session(session);

        if (!payment) {
            throw new NotFoundException('Payment not found');
        }

        if (payment.status !== 'PENDING') {
            throw new ConflictException(
                'Payment already resolved.',
            );
        }

        const vendorOrder =
            await this.vendorOrderModel.findById(
                payment.vendorOrderId,
            ).session(session);

        if (!vendorOrder) {
            throw new NotFoundException(
                'Vendor order not found',
            );
        }

        if (['cancelled','cancelled_by_vendor','expired'].includes(vendorOrder.status)) throw new ConflictException('This vendor booking is closed. Payment cannot be confirmed.');
        if (payment.type === 'DOWN_PAYMENT') {
            await this.normalizeLegacyPaymentWindow(vendorOrder);
            const deadline = effectiveDownPaymentDeadline(vendorOrder);
            const submittedAt = new Date((payment as any).createdAt).getTime();
            const cutoff = servicePaymentCutoff(vendorOrder)?.getTime() ?? NaN;
            if (!deadline || !Number.isFinite(submittedAt) || submittedAt >= deadline.getTime() || !Number.isFinite(cutoff) || Date.now() >= cutoff) {
                throw new ConflictException('Payment verification is overdue and this service is not secured. Review and reject this pending test payment; do not mark the booking confirmed.');
            }
        }

        const previousPayments = await this.paymentModel.find({
            vendorOrderId: payment.type === 'REMAINING' && payment.checkoutGroupId
                ? { $in: [vendorOrder._id, String(vendorOrder._id)] } : vendorOrder._id,
            status: 'SUCCESS',
            _id: { $ne: payment._id },
        }).session(session).lean();
        const amount = Number(payment.amount);
        if (!Number.isFinite(amount) || amount < 0 || (payment.checkoutGroupId && amount === 0)) {
            throw new ConflictException('The payment amount is invalid.');
        }
        if (payment.type === 'REMAINING' && payment.checkoutGroupId) {
            const outstanding = roundMoney(Number(vendorOrder.finalAmount ?? vendorOrder.price) -
                previousPayments.reduce((sum, row) => sum + Number(row.amount), 0));
            if (vendorOrder.status !== 'completed' || vendorOrder.paymentStatus !== 'PARTIALLY_PAID' || outstanding !== amount) {
                throw new ConflictException('A combined balance changed. Review this payment before confirming.');
            }
        }
        const paidSoFar = roundMoney(previousPayments.reduce((sum, row) => sum + Number(row.amount || 0), amount));
        payment.status = 'SUCCESS';
        payment.transactionRef = transactionRef || null;
        payment.paidAt = new Date();
        await payment.save({ session });

        const bookingAmount =
    vendorOrder.finalAmount ??
    vendorOrder.price;

if (paidSoFar >= bookingAmount) {
    vendorOrder.paymentStatus = 'PAID';
} else if (paidSoFar > 0) {
    vendorOrder.paymentStatus =
        'PARTIALLY_PAID';
} else {
    vendorOrder.paymentStatus =
        'PAYMENT_REQUIRED';
}

const remainingAmount = Math.max(roundMoney(bookingAmount - paidSoFar), 0);
vendorOrder.remainingAmount = remainingAmount;
if (['PARTIALLY_PAID', 'PAID'].includes(vendorOrder.paymentStatus)) {
    if (payment.type === 'DOWN_PAYMENT') vendorOrder.confirmationTime = vendorOrder.confirmationTime || payment.paidAt;
    vendorOrder.paymentDeadline = null;
    vendorOrder.holdExpiresAt = null;
}
if (vendorOrder.paymentStatus === 'PAID') vendorOrder.remainingPaymentDeadline = null;

       if (payment.type === 'DOWN_PAYMENT' && paymentVerificationOverdue(vendorOrder,payment)) throw new ConflictException('Payment verification is overdue. Service is not secured; Admin review is required.');
       await vendorOrder.save({session});

        return { payment, vendorOrder, paidSoFar, bookingAmount, remainingAmount };
    }

    private async resolvePaymentGroup(initial: Payment, reference: string | undefined, success: boolean) {
        const group = await this.paymentModel.find({ checkoutGroupId: initial.checkoutGroupId }).sort({ _id: 1 }).lean();
        const results = await this.withCheckoutLocks(group.map(row => row.vendorOrderId), async session => {
            const confirmed: Awaited<ReturnType<PaymentService['confirmPaymentLocked']>>[] = [];
            for (const row of group) {
                if (success) confirmed.push(await this.confirmPaymentLocked(String(row._id), reference, session));
                else await this.failPaymentLocked(String(row._id), reference, session);
            }
            return confirmed;
        });
        if (!success) return this.paymentModel.findById(initial._id);

        const total = roundMoney(results.reduce((sum, row) => sum + row.payment.amount, 0));
        const { payment } = results[0];
        try {
            const order = await this.orderModel.findById(payment.orderId).lean();
            if (order && payment.type === 'DOWN_PAYMENT') {
                for (const row of results) {
                    await this.chatGateway?.sendBookingNotice(order, row.vendorOrder, 'confirmed', true, {
                        amount: row.payment.amount, remainingAmount: row.remainingAmount,
                    }).catch(error => console.warn('Booking confirmation notice failed', error));
                }
            }
        } catch (error) {
            console.warn('Combined payment notification failed', error);
        }
        if (payment.type === 'REMAINING') {
            for (const row of results) {
                if (row.vendorOrder.status === 'completed' && row.vendorOrder.paymentStatus === 'PAID') {
                    try { await this.payoutService.createPayoutIfEligible(String(row.vendorOrder._id)); }
                    catch (error) { console.warn('Could not create payout for confirmed payment', error); }
                }
            }
        }
        await this.sendBookingPaymentReceipt(results);
        return { id: payment._id, checkoutGroupId: payment.checkoutGroupId, amount: total, status: 'SUCCESS' };
    }

    // ===== Called by gateway webhook (or manually for now) on success =====
    async confirmPayment(
        paymentId: string,
        transactionRef?: string,
    ) {
        const initialPayment = await this.paymentModel.findById(paymentId);
        if (!initialPayment) throw new NotFoundException('Payment not found');
        if (initialPayment.checkoutGroupId) return this.resolvePaymentGroup(initialPayment, transactionRef, true);
        const { payment, vendorOrder, paidSoFar, bookingAmount, remainingAmount } = await withBookingPaymentLock(
            this.vendorOrderModel.db, this.vendorOrderModel, initialPayment.vendorOrderId,
            session => this.confirmPaymentLocked(paymentId, transactionRef, session));
        if (payment.type === 'DOWN_PAYMENT' && vendorOrder.confirmationTime) {
            try {
                const bookingOrder = await this.orderModel.findById(vendorOrder.orderId).lean();
                if (bookingOrder) await this.chatGateway?.sendBookingNotice(bookingOrder, vendorOrder, 'confirmed', true, {
                    amount: payment.amount,
                    remainingAmount,
                });
            } catch (error) {
                console.warn('Could not load the order for its booking chat confirmation', error);
            }
        }


if (
    vendorOrder.status === 'completed' &&
    vendorOrder.paymentStatus === 'PAID'
) {
    try {
        await this.payoutService.createPayoutIfEligible(
            vendorOrder._id.toString(),
        );
    } catch (error) {
        console.log(
            'Payout not created yet:',
            error instanceof Error
                ? error.message
                : error,
        );
    }
}

        await this.sendBookingPaymentReceipt([{ payment, vendorOrder, paidSoFar, bookingAmount, remainingAmount }]);
        return payment;
    }

    private async sendBookingPaymentReceipt(results: Awaited<ReturnType<PaymentService['confirmPaymentLocked']>>[]) {
        const { payment, vendorOrder } = results[0];
        const combined = !!payment.checkoutGroupId;
        const multiVendor = combined && payment.type === 'REMAINING';
        const combinedVendors = multiVendor
            ? await this.paymentVendorNames(results.map(row => row.vendorOrder.vendorId)).catch(() => undefined) : undefined;
try {
    const [
        client,
        order,
        vendor,
    ] = await Promise.all([
        this.userModel
            .findById(
                payment.organizerId,
            )
            .select(
                'email name',
            )
            .lean(),

        this.orderModel
            .findById(
                vendorOrder.orderId,
            )
            .populate({ path: 'eventCityId', select: 'timeZone' })
            .lean(),

        this.userModel
            .findById(
                vendorOrder.vendorId,
            )
            .select(
                `
                name
                phone_number
                contactDetails
                packages
                businessAddress
                buisnessCategory
                `,
            )
            .populate({ path: 'buisnessCategory', select: 'name' })
            .lean(),
    ]);

    if (
        payment.sendReceipt !== false &&
        client?.email &&
        order &&
        vendor
    ) {
        const packageData =
            Array.isArray(vendor.packages)
                ? vendor.packages.find(
                      (pkg: any) =>
                          pkg?._id?.toString() ===
                          vendorOrder.packageId?.toString(),
                  )
                : null;

        const bookingAmount = roundMoney(results.reduce((sum, row) => sum + Number(row.vendorOrder.finalAmount ?? row.vendorOrder.price ?? 0), 0));
        const paymentAmount = roundMoney(results.reduce((sum, row) => sum + row.payment.amount, 0));
        const totalPaid = roundMoney(results.reduce((sum, row) => sum + row.paidSoFar, 0));
        const previouslyPaid =
            Math.max(
                roundMoney(totalPaid -
                    paymentAmount),
                0,
            );

        const remainingBalance =
            Math.max(
                roundMoney(bookingAmount -
                    totalPaid),
                0,
            );

        const receiptHtml =
            this.buildPaymentReceiptEmail({
                currency: currencyOf(vendorOrder),
                amount:
                    paymentAmount,

                paymentType:
                    String(
                        payment.type || '',
                    ),

                method:
                    String(
                        payment.method || '',
                    ),

                transactionRef:
                    String(
                        payment.transactionRef ||
                            payment._id,
                    ),

                paidAt:
                    payment.paidAt ||
                    new Date(),

                eventName:
                    order.eventName,

                eventType:
                    order.eventType ??
                    null,

                eventDate:
                    order.eventDate ??
                    null,

                eventTime:
                    order.eventTime ??
                    null,

                eventDurationMinutes:
                    order.eventDurationMinutes ??
                    null,

                guests:
                    order.guests ??
                    null,

                eventAddress:
                    order.eventAddress ??
                    null,

                vendorName:
                    multiVendor ? 'Multiple vendors' : vendor.name ||
                    vendorOrder.serviceName ||
                    'Vendor',

                brandName:
                    multiVendor ? null : vendor.contactDetails
                        ?.brandName ??
                    null,

                vendorPhone:
                    multiVendor ? null : vendor.contactDetails
                        ?.contactNumber ||
                    vendor.phone_number ||
                    null,

                vendorEmail:
                    multiVendor ? null : vendor.contactDetails
                        ?.bookingEmail ??
                    null,

                vendorAddress:
                    multiVendor ? null : vendor.contactDetails
                        ?.officialAddress ||
                    vendor.businessAddress ||
                    null,

                categoryName: (vendor.buisnessCategory as any)?.name || null,
                packages: combined ? results.map(row => ({
                    name: combinedVendors ? `${combinedVendors.get(String(row.vendorOrder.vendorId)) || 'Vendor'} · ${row.vendorOrder.serviceName}` : row.vendorOrder.serviceName,
                    amount: row.payment.amount,
                    total: Number(row.vendorOrder.finalAmount ?? row.vendorOrder.price),
                    remaining: row.remainingAmount,
                    quantity: row.vendorOrder.quantity,
                    people: row.vendorOrder.personCount,
                    pricing: row.vendorOrder.pricingMethod,
                    start: row.vendorOrder.eventStartDateTime,
                    end: row.vendorOrder.eventEndDateTime,
                })) : undefined,
                delivery: (vendorOrder as any).delivery,
                pricingMethod: vendorOrder.pricingMethod,
                quantity: vendorOrder.quantity,
                personCount: vendorOrder.personCount,
                groupSize: vendorOrder.groupSize,
                bookingType: (vendorOrder as any).bookingType || packageData?.bookingType || null,
                eventTimeZone: (order.eventCityId as any)?.timeZone || null,

                packageName:
                    packageData
                        ?.packageName ??
                    null,

                serviceStart:
                    vendorOrder
                        .eventStartDateTime ??
                    null,

                serviceEnd:
                    vendorOrder
                        .eventEndDateTime ??
                    null,

                bookingTotal:
                    bookingAmount,

                previouslyPaid,

                totalPaid,

                remainingBalance,

                paymentStatus:
                    String(
                        vendorOrder
                            .paymentStatus ||
                            '',
                    ),
            });

        const brandName =
            vendor.contactDetails
                ?.brandName ||
            vendor.name ||
            'Vendor';

        await this.emailService
            .sendTransactionalEmail({
                to:
                    client.email,

                subject:
                    multiVendor ? `Combined payment receipt — ${order.eventName}` : `Payment Receipt — ${order.eventName} | ${brandName}`,

                html:
                    receiptHtml,

                senderName:
                    'Eventify Hub',
            });
    }
} catch (error) {
    console.error(
        '[Payment Receipt Email Failed]',
        error instanceof Error
            ? error.message
            : error,
    );
}

    }

    // ===== Called by gateway webhook (or manually for now) on failure =====
    async failPayment(paymentId: string, reason?: string) {
        const payment = await this.paymentModel.findById(paymentId);
        if (!payment) throw new NotFoundException('Payment not found');
        if (payment.checkoutGroupId) return this.resolvePaymentGroup(payment, reason, false);
        return withBookingPaymentLock(this.vendorOrderModel.db, this.vendorOrderModel, payment.vendorOrderId,
            session => this.failPaymentLocked(paymentId, reason, session));
    }

    private async failPaymentLocked(
        paymentId: string,
        reason: string | undefined,
        session: ClientSession,
    ) {
        const payment =
            await this.paymentModel.findById(paymentId).session(session);

        if (!payment) {
            throw new NotFoundException('Payment not found');
        }

        if (payment.status !== 'PENDING') {
            throw new ConflictException(
                'Payment already resolved.',
            );
        }

        payment.status = 'FAILED';
        payment.failedAt = new Date();
        payment.failureReason = reason || null;

        await payment.save({session});

        const vendorOrder =
            await this.vendorOrderModel.findById(
                payment.vendorOrderId,
            ).session(session);

        if (vendorOrder) {
            const successfulPayments =
                await this.paymentModel
                    .find({
                        vendorOrderId:
                            vendorOrder._id,
                        status: 'SUCCESS',
                    }).session(session)
                    .lean();

            const paidSoFar =
                successfulPayments.reduce(
                    (sum, item) =>
                        sum +
                        Number(item.amount || 0),
                    0,
                );

            const bookingAmount =
                vendorOrder.finalAmount ??
                vendorOrder.price;

            if (paidSoFar >= bookingAmount) {
                vendorOrder.paymentStatus = 'PAID';
            } else if (paidSoFar > 0) {
                vendorOrder.paymentStatus =
                    'PARTIALLY_PAID';
            } else {
                vendorOrder.paymentStatus = 'PAYMENT_FAILED';

            }

            vendorOrder.remainingAmount = Math.max(
                roundMoney(bookingAmount - paidSoFar),
                0,
            );

            await vendorOrder.save({session});
        }

        return payment;
    }

    // ===== Pay the remaining balance =====
    async initiateRemainingPayment(vendorOrderId: string, method: string, organizerId: string, sendReceipt = true) {
        const anchor = await this.vendorOrderModel.findById(vendorOrderId);
        if (!anchor) throw new NotFoundException('Vendor order not found');
        if (currencyOf(anchor) === 'USD' && method !== 'card') throw new BadRequestException('USD bookings require card payment.');
        const order = await this.assertOrganizerOwnsVendorOrder(vendorOrderId, organizerId);
        if (anchor.status !== 'completed') throw new ConflictException('Remaining payment becomes due only after the service is completed.');
        return withBookingPaymentLock(this.vendorOrderModel.db, this.vendorOrderModel, vendorOrderId, async session => {
            const booking = await this.vendorOrderModel.findById(vendorOrderId).session(session);
            if (!booking) throw new NotFoundException('Vendor order not found');
            if (currencyOf(booking) === 'USD' && method !== 'card') throw new BadRequestException('USD bookings require card payment.');
            const [line] = await this.remainingPaymentLines([booking], session);
            if (!line) throw new ConflictException('This balance is no longer payable. Refresh My Events to check its status.');
            const [payment] = await this.paymentModel.create([{
                currency: line.currency, vendorOrderId: booking._id, orderId: order._id, organizerId: order.organizerId,
                vendorId: booking.vendorId, amount: line.amount, type: 'REMAINING', status: 'PENDING', sendReceipt, method,
            }], { session });
            return payment;
        });
    }

    // ===== Booking financial summary =====
    async getBookingFinancials(
    vendorOrderId: string,
    organizerId: string,
) {
        const vendorOrder =
            await this.vendorOrderModel.findById(
                vendorOrderId,
            );

        if (!vendorOrder) {
            throw new NotFoundException(
                'Vendor order not found',
            );
        }
        await this.assertOrganizerOwnsVendorOrder(
            vendorOrderId,
            organizerId,
        );

        const payments =
            await this.paymentModel
                .find({
                    vendorOrderId:
                        vendorOrder._id,
                    status: 'SUCCESS',
                })
                .lean();

        const paidSoFar =
            payments.reduce(
                (sum, payment) =>
                    sum +
                    Number(payment.amount || 0),
                0,
            );

        const bookingAmount =
    vendorOrder.finalAmount ??
    vendorOrder.price;

        const outstandingAmount = Math.max(
            roundMoney(bookingAmount - paidSoFar),
            0,
        );

        return {
            currency: currencyOf(vendorOrder),
            vendorOrderId,
            totalAmount: bookingAmount,
            downPaymentType:
                vendorOrder.downPaymentType ??
                null,
            downPaymentPercentage:
                vendorOrder.downPaymentPercentage ??
                null,
            downPaymentAmount:
                vendorOrder.downPaymentAmount ?? 0,
            remainingAmount:
                vendorOrder.remainingAmount ?? 0,
            paidSoFar,
            outstandingAmount,
            fullyPaid:
            paidSoFar >= bookingAmount,
            paymentStatus:
                vendorOrder.paymentStatus,
            paymentDeadline:
                vendorOrder.paymentDeadline ?? null,
    remainingPaymentDeadline: vendorOrder.remainingPaymentDeadline ?? null,
        };
    }

    // ===== Retry failed down payment =====
        async retryPayment(
            vendorOrderId: string,
            method: string,
            organizerId: string,
        ) {
            return this.initiatePayment(
                vendorOrderId,
                method,
                organizerId,
            );
        }
}