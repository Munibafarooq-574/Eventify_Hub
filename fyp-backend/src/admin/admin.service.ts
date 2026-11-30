import { City } from '../schemas/city.schema';
import { adminVendorServiceCities } from './vendor-service-cities';
import { adminVendorCity, adminVendorCountriesByCity } from './admin-city-display';
import { currencyOf } from '../common/utils/currency';
// fyp-backend/src/admin/admin.service.ts

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, PipelineStage, Types } from 'mongoose';
import { RescheduleRequest } from '../schemas/reschedule-request.schema';
import { eventLocalToUtc } from '../common/utils/event-timezone';

import { VendorOrder } from 'src/schemas/vendor-order.schema';
import { Order } from 'src/schemas/order.schema';
import { Payment } from 'src/schemas/payment.schema';
import { Payout } from 'src/schemas/payout.schema';
import { Refund } from 'src/schemas/refund.schema';
import {
  User,
  VendorApprovalStatus,
} from 'src/schemas/user.schema';
import {
    AdminDashboardStats,
    AdminBookingRow,
} from './admin.types';

const BOOKING_STATUS_FILTERS: Record<string, any> = {
    Pending: {
        status: 'pending',
    },

    Accepted: {
        status: 'accepted',
    },

    Confirmed: {
        status: 'accepted',
        paymentStatus: 'PAID',
    },

    Completed: {
        status: 'completed',
    },

    Cancelled: {
        status: {
            $in: [
                'cancelled',
                'cancelled_by_vendor',
            ],
        },
    },

    'Payment Pending': {
        paymentStatus: 'PAYMENT_REQUIRED',
    },
};

@Injectable()
export class AdminService {
    constructor(
        @InjectModel(VendorOrder.name)
        private readonly vendorOrderModel: Model<VendorOrder>,

        @InjectModel(Order.name)
        private readonly orderModel: Model<Order>,

        @InjectModel(Payment.name)
        private readonly paymentModel: Model<Payment>,

        @InjectModel(Payout.name)
        private readonly payoutModel: Model<Payout>,

        @InjectModel(Refund.name)
        private readonly refundModel: Model<Refund>,

        @InjectModel(User.name)
        private readonly userModel: Model<User>,

        @InjectModel(RescheduleRequest.name)
        private readonly rescheduleRequestModel: Model<RescheduleRequest>,
    ) {}

    // ============================================================
    // ADMIN DASHBOARD
    // ============================================================

    async getDashboardStats(): Promise<AdminDashboardStats> {
        const totalBookings =
            await this.vendorOrderModel.countDocuments();

        const completedBookings =
            await this.vendorOrderModel.countDocuments({
                status: 'completed',
            });

        const paidPayments =
            await this.paymentModel
                .find({
                    status: 'SUCCESS',
                })
                .lean();

        const grossBookingValue =
            paidPayments.reduce(
                (sum, payment) =>
                    sum +
                    Number(payment.amount || 0),
                0,
            );

        /**
         * Commission comes from the payout ledger.
         *
         * commission =
         * grossAmount - payoutAmount
         */
        const payouts =
            await this.payoutModel
                .find()
                .lean();

        const eventifyCommission =
            payouts.reduce(
                (sum, payout) =>
                    sum +
                    (
                        Number(
                            payout.grossAmount || 0,
                        ) -
                        Number(
                            payout.payoutAmount || 0,
                        )
                    ),
                0,
            );

        const vendorEarnings =
            payouts.reduce(
                (sum, payout) =>
                    sum +
                    Number(
                        payout.payoutAmount || 0,
                    ),
                0,
            );

        const pendingPayoutDocs =
            await this.payoutModel
                .find({
                    status: {
                        $in: [
                            'PENDING',
                            'PROCESSING',
                        ],
                    },
                })
                .lean();

        const pendingPayouts =
            pendingPayoutDocs.reduce(
                (sum, payout) =>
                    sum +
                    Number(
                        payout.payoutAmount || 0,
                    ),
                0,
            );

        const refundDocs =
            await this.refundModel
                .find({
                    status: 'PAID',
                })
                .lean();

        const totalRefunds =
            refundDocs.reduce(
                (sum, refund) =>
                    sum +
                    Number(
                        refund.refundAmount || 0,
                    ),
                0,
            );

        return {
            totalBookings,
            completedBookings,
            grossBookingValue,
            eventifyCommission,
            vendorEarnings,
            pendingPayouts,
            totalRefunds,
        };
    }

    // ============================================================
    // ADMIN BOOKINGS
    // ============================================================

    private async bookingFilter(filter?: string): Promise<Record<string, unknown>> {
        if (filter === 'Refunded') {
            const ids = await this.refundModel.find({ status: 'PAID' }).distinct('vendorOrderId');
            return { _id: { $in: ids } };
        }
        if (filter === 'Payout Pending') {
            const ids = await this.payoutModel.find({ status: { $in: ['PENDING', 'PROCESSING'] } })
                .distinct('vendorOrderId');
            return { _id: { $in: ids } };
        }
        if (typeof filter === 'string' && Object.prototype.hasOwnProperty.call(BOOKING_STATUS_FILTERS, filter)) {
            return BOOKING_STATUS_FILTERS[filter];
        }
        return {};
    }

    async getBookingOrders(filter?: string, limit = 20, skip = 0) {
        const safeLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 20, 1), 100);
        const safeSkip = Number(skip);
        if (!Number.isSafeInteger(safeSkip) || safeSkip < 0) {
            throw new BadRequestException('Invalid booking offset.');
        }
        const query = await this.bookingFilter(filter);
        const from = this.vendorOrderModel.collection.name;
        const pipeline: PipelineStage[] = [
            { $sort: { createdAt: -1, _id: -1 } },
            { $lookup: {
                from, localField: 'vendorOrders', foreignField: '_id', as: 'referencedPackages',
                pipeline: [{ $project: { _id: 1 } }],
            } },
            { $lookup: {
                from, localField: '_id', foreignField: 'orderId', as: 'linkedPackages',
                pipeline: [{ $project: { _id: 1 } }],
            } },
            { $set: { packageIds: {
                $setUnion: ['$referencedPackages._id', '$linkedPackages._id'],
            } } },
            { $lookup: {
                from, localField: 'packageIds', foreignField: '_id', as: 'matches',
                pipeline: [{ $match: query }, { $limit: 1 }, { $project: { _id: 1 } }],
            } },
            { $match: { 'matches.0': { $exists: true } } },
            { $skip: safeSkip },
            { $limit: safeLimit },
            { $lookup: {
                from, localField: 'packageIds', foreignField: '_id', as: 'packages',
                pipeline: [{ $project: { status: 1, replacementOutcome: 1, bookingChatTimeZone: 1 } }],
            } },
            { $project: {
                eventName: 1, organizerId: 1, eventCityId: 1, createdAt: 1, eventDate: 1,
                eventTime: 1, eventStartDateTime: 1, eventEndDateTime: 1,
                eventDurationMinutes: 1, eventDuration: 1, packages: 1,
            } },
        ];

        const rows = await this.orderModel.aggregate<Order & {
            createdAt?: Date;
            eventDuration?: string | number;
            packages: Pick<VendorOrder, 'status' | 'replacementOutcome' | 'bookingChatTimeZone'>[];
        }>(pipeline);
        await this.orderModel.populate(rows, [
            { path: 'organizerId', select: 'name' },
            { path: 'eventCityId', select: 'timeZone' },
        ]);

        return rows.map(({ packages, organizerId, eventCityId, _id, ...event }) => {
            const completed = packages.filter(item => item.status === 'completed').length;
            const cancelled = packages.filter(item =>
                item.status === 'cancelled' || item.status === 'cancelled_by_vendor').length;
            const closed = packages.filter(item =>
                item.status === 'rejected' || item.status === 'expired' ||
                (item.status === 'pending' && item.replacementOutcome === 'NO_LONGER_ASSIGNED')).length;

            return {
                ...event,
                orderId: String(_id),
                organizerName: (organizerId as unknown as { name?: string } | null)?.name,
                timeZone: (eventCityId as unknown as { timeZone?: string } | null)?.timeZone ||
                    packages.find(item => item.bookingChatTimeZone)?.bookingChatTimeZone,
                packageCount: packages.length,
                completed,
                remaining: packages.length - completed - cancelled - closed,
                cancelled,
                closed,
            };
        });
    }

    async getBookingOrder(orderId: string) {
        const order = await this.orderModel.findById(orderId)
            .select('eventName organizerId eventCityId vendorOrders')
            .populate<{ organizerId: { name?: string } | null }>('organizerId', 'name')
            .populate<{ eventCityId: { timeZone?: string } | null }>('eventCityId', 'timeZone')
            .lean();
        if (!order) throw new NotFoundException('Booking order not found.');

        const bookings = await this.vendorOrderModel.find({
            $or: [{ orderId: order._id }, { _id: { $in: order.vendorOrders ?? [] } }],
        }).select('vendorId serviceName status paymentStatus bookingType bookingChatTimeZone delivery.timeZone eventStartDateTime eventEndDateTime vendorScheduleProposal')
            .populate<{ vendorId: { name?: string; contactDetails?: { brandName?: string } } | null }>(
                'vendorId', 'name contactDetails.brandName',
            ).sort({ createdAt: 1, _id: 1 }).lean();

        const payouts = await this.payoutModel.find({
            vendorOrderId: { $in: bookings.map(booking => booking._id) },
        }).select('vendorOrderId status').sort({ createdAt: -1, _id: -1 }).lean();
        const payoutByBooking = new Map<string, string>();
        for (const payout of payouts) {
            const id = String(payout.vendorOrderId);
            if (!payoutByBooking.has(id)) payoutByBooking.set(id, payout.status);
        }

        // A vendor proposal is stored on one package, with slots for every affected package.
        const proposedSlots = new Map(bookings.flatMap(({ vendorScheduleProposal }) =>
            vendorScheduleProposal?.status === 'PENDING'
                ? (vendorScheduleProposal.slots ?? []).map(slot => [String(slot.bookingId), slot] as const)
                : [],
        ));

        return {
            orderId: String(order._id),
            eventName: order.eventName,
            organizerName: order.organizerId?.name,
            packages: bookings.map(booking => {
                const id = String(booking._id);
                const proposal = booking.status === 'pending' ? proposedSlots.get(id) : undefined;
                return {
                    bookingId: id,
                    packageName: booking.serviceName,
                    vendorName: booking.vendorId?.contactDetails?.brandName || booking.vendorId?.name,
                    bookingStatus: booking.status,
                    paymentStatus: booking.paymentStatus,
                    payoutStatus: payoutByBooking.get(id),
                    bookingType: booking.bookingType,
                    timeZone: booking.bookingChatTimeZone || booking.delivery?.timeZone || order.eventCityId?.timeZone,
                    serviceStart: booking.eventStartDateTime,
                    serviceEnd: booking.eventEndDateTime,
                    proposedStart: proposal?.proposedStart,
                    proposedEnd: proposal?.proposedEnd,
                };
            }),
        };
    }

    async getBookings(
        filter?: string,
        limit = 20,
        skip = 0,
    ): Promise<AdminBookingRow[]> {
        const query = await this.bookingFilter(filter);

        const safeLimit = Math.min(
            Math.max(
                Number(limit) || 20,
                1,
            ),
            100,
        );

        const safeSkip = Math.max(
            Number(skip) || 0,
            0,
        );

        const vendorOrders =
            await this.vendorOrderModel
                .find(query)
                .populate(
                    'vendorId',
                    'name contactDetails',
                )
                .sort({
                    createdAt: -1,
                })
                .skip(safeSkip)
                .limit(safeLimit)
                .lean();

        const rows: AdminBookingRow[] =
            [];

        for (
            const vendorOrder
            of vendorOrders
        ) {
            const order =
                await this.orderModel
                    .findOne({
                        vendorOrders:
                            vendorOrder._id,
                    })
                    .populate(
                        'organizerId',
                        'name',
                    )
                    .lean();

            const payout =
                await this.payoutModel
                    .findOne({
                        vendorOrderId:
                            vendorOrder._id,
                    })
                    .lean();

            const commission =
                payout
                    ? Number(
                          payout.grossAmount ||
                              0,
                      ) -
                      Number(
                          payout.payoutAmount ||
                              0,
                      )
                    : 0;

            const vendorNet =
                payout
                    ? Number(
                          payout.payoutAmount ||
                              0,
                      )
                    : Number(
                          vendorOrder.price ||
                              0,
                      ) -
                      commission;

            rows.push({
                bookingId:
                    vendorOrder._id.toString(),

                organizerName:
                    (
                        order
                            ?.organizerId as any
                    )?.name ||
                    'N/A',

                vendorName:
                    (
                        vendorOrder
                            .vendorId as any
                    )
                        ?.contactDetails
                        ?.brandName ||
                    (
                        vendorOrder
                            .vendorId as any
                    )?.name ||
                    'N/A',

                eventName:
                    order?.eventName ||
                    'N/A',

                eventDate:
                    order?.eventDate as Date,

                eventTime:
                    order?.eventTime ||
                    '',

                amount:
                    Number(
                        vendorOrder.price ||
                            0,
                    ),

                downPayment:
                    Number(
                        vendorOrder
                            .downPaymentAmount ??
                            0,
                    ),

                remaining:
                    Number(
                        vendorOrder
                            .remainingAmount ??
                            vendorOrder.price ??
                            0,
                    ),

                commission,

                vendorNet,

                bookingStatus:
                    vendorOrder.status,

                paymentStatus:
                    vendorOrder.paymentStatus,

                payoutStatus:
                    payout?.status ??
                    null,
            });
        }

        return rows;
    }

    // ============================================================
    // ADMIN BOOKING DETAIL
    // ============================================================

    async getBookingDetail(
        vendorOrderId: string,
    ) {
        const vendorOrder =
            await this.vendorOrderModel
                .findById(
                    vendorOrderId,
                )
                .populate({
                    path: 'vendorId',
                    select: 'name email phone_number contactDetails buisnessCategory serviceLocationCityIds businessCityId businessAddress packages._id packages.bookingType',
                    populate: [
                        { path: 'buisnessCategory', select: 'name' },
                        { path: 'serviceLocationCityIds', select: 'name stateProvinceName countryName' },
                        { path: 'businessCityId', select: 'name stateProvinceName countryName' },
                    ],
                })
                .lean();

        if (!vendorOrder) {
            return null;
        }

        const findOrder = (filter: { vendorOrders: typeof vendorOrder._id } | { _id: typeof vendorOrder.orderId }) =>
            this.orderModel.findOne(filter)
                .populate('organizerId', 'name email phone_number')
                .populate({ path: 'eventCityId', select: 'name stateProvinceName countryName timeZone' })
                .populate({ path: 'selectedCategoryIds', select: 'name' })
                .lean();
        const order = await findOrder({ vendorOrders: vendorOrder._id }) ??
            (vendorOrder.orderId ? await findOrder({ _id: vendorOrder.orderId }) : null);

        const payments =
            await this.paymentModel
                .find({
                    vendorOrderId: vendorOrder._id,
                })
                .sort({
                    createdAt: -1,
                })
                .lean();

        const payout =
            await this.payoutModel
                .findOne({
                    vendorOrderId: vendorOrder._id,
                })
                .lean();

        const refund =
            await this.refundModel
                .findOne({
                    vendorOrderId: vendorOrder._id,
                })
                .lean();

        const zone = (order?.eventCityId as unknown as { timeZone?: string } | null)?.timeZone;
        const serviceZone = vendorOrder.bookingChatTimeZone || vendorOrder.delivery?.timeZone || zone;
        const packageId = String(vendorOrder._id);
        const [requests, proposalAnchors] = await Promise.all([
            this.rescheduleRequestModel.find({ vendorOrderId: vendorOrder._id })
                .select('createdAt requestedBy reason status respondedAt responseMessage resolutionStatus appliedAt oldEventDate oldStartTime oldEndTime newEventDate newStartTime newEndTime oldServiceStartDateTime oldServiceEndDateTime newServiceStartDateTime newServiceEndDateTime')
                .sort({ createdAt: -1, _id: -1 }).lean(),
            this.vendorOrderModel.find({
                $or: [
                    { 'vendorScheduleProposal.slots.bookingId': vendorOrder._id },
                    { 'vendorScheduleProposalHistory.slots.bookingId': vendorOrder._id },
                ],
                ...(order ? { $and: [{ $or: [{ orderId: order._id }, { _id: { $in: order.vendorOrders ?? [] } }] }] } : { _id: vendorOrder._id }),
            }).select('vendorScheduleProposal vendorScheduleProposalHistory').lean(),
        ]);
        const client = order?.organizerId;
        const clientId = (client as unknown as { _id?: unknown } | null)?._id ?? client;
        const localStart = (date?: Date, time?: string) => {
            if (!date || !time || !zone) return undefined;
            try {
                return eventLocalToUtc(new Date(date).toISOString().slice(0, 10), time, zone);
            } catch {
                return undefined;
            }
        };
        const history = new Map<string, {
            id: string;
            requestedBy: string;
            reason?: string | null;
            status?: string;
            requestedAt?: Date;
            respondedAt?: Date | null;
            respondedBy?: string;
            responseMessage?: string | null;
            resolution?: string;
            appliedAt?: Date | null;
            timeZone?: string;
            schedule: 'Event' | 'Package';
            oldStart?: Date | null;
            oldEnd?: Date | null;
            newStart?: Date | null;
            newEnd?: Date | null;
        }>();
        for (const request of requests) {
            const id = String(request._id);
            const actor = clientId && String(clientId) === String(request.requestedBy) ? 'Client' : 'Unknown';
            const clientAgreed = vendorOrder.laterTimeRequest?.clientAcceptedSuggestion &&
                request.responseMessage === 'The client agreed to the vendor’s suggested time.';
            const packageSlots = Boolean(request.oldServiceStartDateTime || request.newServiceStartDateTime);
            history.set(id, {
                id, requestedBy: actor, reason: request.reason, status: request.status,
                requestedAt: (request as typeof request & { createdAt?: Date }).createdAt,
                respondedAt: request.respondedAt, respondedBy: request.respondedAt ? (clientAgreed ? 'Client' : 'Vendor') : undefined,
                responseMessage: request.responseMessage, resolution: request.resolutionStatus, appliedAt: request.appliedAt,
                schedule: packageSlots ? 'Package' : 'Event', timeZone: packageSlots ? serviceZone : zone,
                oldStart: packageSlots ? request.oldServiceStartDateTime : localStart(request.oldEventDate, request.oldStartTime),
                oldEnd: packageSlots ? request.oldServiceEndDateTime : request.oldEndTime,
                newStart: packageSlots ? request.newServiceStartDateTime : localStart(request.newEventDate, request.newStartTime),
                newEnd: packageSlots ? request.newServiceEndDateTime : request.newEndTime,
            });
        }
        for (const anchor of proposalAnchors) {
            for (const proposal of [...(anchor.vendorScheduleProposalHistory ?? []), anchor.vendorScheduleProposal]) {
                const slot = proposal?.slots?.find(item => String(item.bookingId) === packageId);
                if (!proposal || !slot) continue;
                history.set(proposal.id, {
                    id: proposal.id, requestedBy: 'Vendor', reason: proposal.reason, status: proposal.status,
                    requestedAt: proposal.requestedAt, respondedAt: proposal.resolvedAt,
                    respondedBy: proposal.resolvedAt ? 'Client' : undefined,
                    appliedAt: proposal.status === 'ACCEPTED' ? proposal.resolvedAt : undefined,
                    schedule: 'Package', timeZone: serviceZone,
                    oldStart: slot.currentStart, oldEnd: slot.currentEnd, newStart: slot.proposedStart, newEnd: slot.proposedEnd,
                });
            }
        }
        const later = vendorOrder.laterTimeRequest;
        if (later) {
            const id = `later-time-${packageId}`;
            history.set(id, {
                id, requestedBy: 'Vendor', reason: later.reason, status: later.status,
                requestedAt: later.requestedAt, respondedAt: later.resolvedAt,
                respondedBy: later.resolvedAt ? 'Client' : undefined,
                responseMessage: later.clientAcceptedSuggestion ? 'Client agreed to the suggested time.' : undefined,
                schedule: 'Event', timeZone: zone,
                oldStart: later.originalEventStart, oldEnd: later.originalEventEnd,
                newStart: later.suggestedEventStart, newEnd: later.suggestedEventEnd,
            });
        }
        const rescheduleHistory = [...history.values()].sort((a, b) =>
            Number(b.requestedAt ?? 0) - Number(a.requestedAt ?? 0));

        const vendor = (vendorOrder as any).vendorId;
        const selectedPackage = Array.isArray(vendor?.packages)
            ? vendor.packages.find((pkg: any) => String(pkg._id) === String(vendorOrder.packageId))
            : undefined;

        const selectedCategories = order?.selectedCategoryIds as unknown as
            ({ name?: string } | null)[] | undefined;
        const hasDesiredServices = selectedCategories?.some(category => category?.name?.trim());
        // Older orders may have no saved selections. Resolve categories from their actual bookings.
        const bookedServiceCategories = new Set<string>();
        if (!hasDesiredServices && order?._id) {
            const bookings = await this.vendorOrderModel.find({
                $or: [{ orderId: order._id }, { _id: { $in: order.vendorOrders ?? [] } }],
                replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' },
            }).select('vendorId').populate<{
                vendorId: { buisnessCategory?: { name?: string } | null } | null;
            }>({
                path: 'vendorId',
                select: 'buisnessCategory',
                populate: { path: 'buisnessCategory', select: 'name' },
            }).lean();
            for (const booking of bookings) {
                const name = booking.vendorId?.buisnessCategory?.name?.trim();
                if (name) bookedServiceCategories.add(name);
            }
        }

        return {
            vendorOrder: {
                ...vendorOrder,
                bookingType: (vendorOrder as any).bookingType || selectedPackage?.bookingType || null,
            },
            order,
            payments,
            payout,
            refund,
            rescheduleHistory,
            bookedServiceCategories: [...bookedServiceCategories].sort(),
        };
    }

    // ============================================================
    // ADMIN VENDORS
    // ============================================================

    private async getVendorCountriesByCity(cityNames: string[]) {
        const cityMatches = cityNames.length
            ? await this.userModel.db.model<City>(City.name).find({
                name: { $in: cityNames.map(name =>
                    new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i')) },
            }).select('name countryName').lean()
            : [];
        return adminVendorCountriesByCity(cityMatches);
    }

    async getVendors(
  search?: string,
  categoryId?: string,
  city?: string,
  approvalStatus?: VendorApprovalStatus,
  limit = 20,
  skip = 0,
) {
        const safeLimit = Math.min(
            Math.max(
                Number(limit) || 20,
                1,
            ),
            100,
        );

        const safeSkip = Math.max(
            Number(skip) || 0,
            0,
        );

        const query: Record<
            string,
            any
        > = {
            role: 'Vendor',
        };

        if (approvalStatus) {
        query.vendorApprovalStatus =
            approvalStatus;
        }
        // --------------------------------------------------------
        // SEARCH
        // --------------------------------------------------------

        const searchValue =
            search?.trim();

        if (searchValue) {
            query.$or = [
                {
                    name: {
                        $regex:
                            searchValue,
                        $options: 'i',
                    },
                },

                {
                    email: {
                        $regex:
                            searchValue,
                        $options: 'i',
                    },
                },

                {
                    'contactDetails.brandName':
                        {
                            $regex:
                                searchValue,
                            $options:
                                'i',
                        },
                },

                {
                    'contactDetails.bookingEmail':
                        {
                            $regex:
                                searchValue,
                            $options:
                                'i',
                        },
                },

                {
                    'contactDetails.contactNumber':
                        {
                            $regex:
                                searchValue,
                            $options:
                                'i',
                        },
                },
            ];
        }

        // --------------------------------------------------------
        // CATEGORY FILTER
        // --------------------------------------------------------

        if (
            categoryId?.trim()
        ) {
            const category =
                categoryId.trim();

            query.$and = [
                ...(query.$and ||
                    []),

                {
                    $or: [
                        {
                            categoryId:
                                category,
                        },

                        {
                            buisnessCategory:
                                category,
                        },
                    ],
                },
            ];
        }

        // --------------------------------------------------------
        // CITY FILTER
        // --------------------------------------------------------

        if (city?.trim()) {
            query[
                'contactDetails.city'
            ] = {
                $regex:
                    city.trim(),

                $options:
                    'i',
            };
        }

        // --------------------------------------------------------
        // QUERY
        // --------------------------------------------------------

        const vendors =
            await this.userModel
                .find(query)
                .select(
                    [
                        '_id',

                        'name',

                        'email',

                        'phone_number',

                        'role',

                        'vendorApprovalStatus',
                        'vendorApprovalSubmittedAt',
                        'vendorApprovalReviewedAt',
                        'vendorApprovalRejectionReason',

                        'categoryId',

                        'buisnessCategory',

                        'contactDetails',
                        'businessCityId',

                        'coverImage',

                        'images',

                        'packages',

                        'photographerBusinessDetails',

                        'cateringBusinessDetails',

                        'venueBusinessDetails',

                        'salonBusinessDetails',

                        'cakeBusinessDetails',

                        'mehndiBusinessDetails',

                        'soundBusinessDetails',

                        'genericBusinessDetails',

                        'availabilitySettings',

                        'isOnline',
                        'profileImage',
                        'clientAccessStatus',

                        'lastSeen',

                        'createdAt',

                        'updatedAt',
                    ].join(' '),
                )
                .sort({
                    createdAt: -1,
                })
                .skip(
                    safeSkip,
                )
                .limit(
                    safeLimit,
                )
                .populate<{ businessCityId: Pick<City, 'name' | 'stateProvinceName' | 'countryName'> | null }>({
                    path: 'businessCityId', select: 'name stateProvinceName countryName',
                })
                .lean();

        // --------------------------------------------------------
        // SAFE ADMIN RESPONSE
        // --------------------------------------------------------

        const legacyCityNames = [...new Set(vendors.flatMap(vendor => {
            const city = vendor.businessCityId;
            const name = adminVendorCity(vendor);
            return !city?.countryName?.trim() && name !== 'N/A' ? [name.toLowerCase()] : [];
        }))];
        const countriesByCity = await this.getVendorCountriesByCity(legacyCityNames);

        return vendors.map(
            (vendor: any) => {
                const businessDetails =
                    vendor
                        ?.photographerBusinessDetails ??
                    vendor
                        ?.cateringBusinessDetails ??
                    vendor
                        ?.venueBusinessDetails ??
                    vendor
                        ?.salonBusinessDetails ??
                    vendor
                        ?.cakeBusinessDetails ??
                    vendor
                        ?.mehndiBusinessDetails ??
                    vendor
                        ?.soundBusinessDetails ??
                    vendor
                        ?.genericBusinessDetails ??
                    null;

                return {
                    vendorId:
                        vendor._id.toString(),

                    name:
                        vendor.name
                            ?.trim?.() ||
                        'N/A',

                    brandName:
                        vendor
                            .contactDetails
                            ?.brandName
                            ?.trim?.() ||
                        vendor.name
                            ?.trim?.() ||
                        'N/A',

                    email:
                        vendor
                            .contactDetails
                            ?.bookingEmail
                            ?.trim?.() ||
                        vendor.email
                            ?.trim?.() ||
                        'N/A',

                    accountEmail:
                        vendor.email
                            ?.trim?.() ||
                        'N/A',

                    phoneNumber:
                        vendor
                            .contactDetails
                            ?.contactNumber
                            ?.trim?.() ||
                        vendor
                            .phone_number
                            ?.trim?.() ||
                        'N/A',

                    city: adminVendorCity(vendor),
                    country: vendor.businessCityId?.countryName?.trim() ||
                        countriesByCity.get(adminVendorCity(vendor).toLowerCase()) || null,

                    brandLogo:
                        vendor
                            .contactDetails
                            ?.brandLogo ||
                        null,

                    coverImage:
                        vendor.coverImage ||
                        null,

                    categoryId:
                        vendor.categoryId
                            ?.toString?.() ||
                        vendor
                            .buisnessCategory
                            ?.toString?.() ||
                        null,

                    packageCount:
                        Array.isArray(
                            vendor.packages,
                        )
                            ? vendor
                                  .packages
                                  .length
                            : 0,

                    imageCount:
                        Array.isArray(
                            vendor.images,
                        )
                            ? vendor
                                  .images
                                  .length
                            : 0,

                    profileImage: vendor.profileImage ?? null,
                    accountAccessStatus: vendor.clientAccessStatus ?? 'ACTIVE',
                    isOnline: vendor.clientAccessStatus !== 'BLOCKED' && Boolean(vendor.isOnline),

                    lastSeen:
                        vendor.lastSeen ||
                        null,

                    availabilityConfigured:
                        Boolean(
                            vendor
                                .availabilitySettings,
                        ),

                        approvalStatus:
                    vendor.vendorApprovalStatus ??
                    VendorApprovalStatus.INCOMPLETE,

                    approvalSubmittedAt:
                    vendor.vendorApprovalSubmittedAt ??
                    null,

                    approvalReviewedAt:
                    vendor.vendorApprovalReviewedAt ??
                    null,

                    approvalRejectionReason:
                    vendor.vendorApprovalRejectionReason ??
                    null,
                    profileComplete:
                        Boolean(
                            vendor
                                .contactDetails &&
                                vendor
                                    .coverImage &&
                                Array.isArray(
                                    vendor.images,
                                ) &&
                                vendor
                                    .images
                                    .length >
                                    0 &&
                                Array.isArray(
                                    vendor.packages,
                                ) &&
                                vendor
                                    .packages
                                    .length >
                                    0 &&
                                businessDetails,
                        ),

                    businessDetails,

                    createdAt:
                        vendor.createdAt ||
                        null,

                    updatedAt:
                        vendor.updatedAt ||
                        null,
                };
            },
        );
    }

    async getVendorPackage(vendorId: string, packageId: string) {
        const packageObjectId = new Types.ObjectId(packageId);
        const vendor = await this.userModel.findOne({
            _id: vendorId,
            role: 'Vendor',
            'packages._id': packageObjectId,
        }).select({
            name: 1,
            'contactDetails.brandName': 1,
            packages: { $elemMatch: { _id: packageObjectId } },
        }).lean();
        const pkg = vendor?.packages?.[0];
        if (!vendor || !pkg) throw new NotFoundException('Vendor package not found.');

        return {
            vendorName: vendor.contactDetails?.brandName || vendor.name,
            package: pkg,
        };
    }

    async getVendorDetail(vendorId: string) {
    const vendor = await this.userModel
        .findOne({
            _id: vendorId,
            role: 'Vendor',
        })
        .select(
            [
                '_id',
                'name',
                'email',
                'phone_number',
                'role',
                'vendorApprovalStatus',
                'vendorApprovalSubmittedAt',
                 'vendorApprovalReviewedAt',
                'vendorApprovalReviewedBy',
                'vendorApprovalRejectionReason',
                'categoryId',
                'buisnessCategory',
                'contactDetails',
                'businessCityId',
                'serviceLocationCityIds',
                'coverImage',
                'images',
                'packages',
                'photographerBusinessDetails',
                'cateringBusinessDetails',
                'venueBusinessDetails',
                'salonBusinessDetails',
                'cakeBusinessDetails',
                'mehndiBusinessDetails',
                'soundBusinessDetails',
                'genericBusinessDetails',
                'availabilitySettings',
                'isOnline',
                'profileImage',
                'clientAccessStatus',
                '+clientBlockReason',
                'clientBlockedAt',
                'lastSeen',
                'createdAt',
                'updatedAt',
            ].join(' '),
        )
        .populate({ path: 'businessCityId', select: 'name stateProvinceName countryName' })
        .populate({ path: 'serviceLocationCityIds', select: 'name stateProvinceName countryName' })
        .lean();

    if (!vendor) {
        return null;
    }

    const data = vendor as any;
    const city = adminVendorCity(data);
    const country = data.businessCityId?.countryName?.trim() || (city !== 'N/A'
        ? (await this.getVendorCountriesByCity([city.toLowerCase()])).get(city.toLowerCase())
        : null) || null;

    const businessDetails =
        data.photographerBusinessDetails ??
        data.cateringBusinessDetails ??
        data.venueBusinessDetails ??
        data.salonBusinessDetails ??
        data.cakeBusinessDetails ??
        data.mehndiBusinessDetails ??
        data.soundBusinessDetails ??
        data.genericBusinessDetails ??
        null;

    return {
        vendorId: data._id.toString(),

        name:
            data.name?.trim?.() ||
            'N/A',

        brandName:
            data.contactDetails?.brandName?.trim?.() ||
            data.name?.trim?.() ||
            'N/A',

        accountEmail:
            data.email?.trim?.() ||
            'N/A',

        accountPhoneNumber:
            data.phone_number?.trim?.() ||
            'N/A',

        accountProfileImage:
            data.profileImage ||
             null,

        bookingEmail:
            data.contactDetails?.bookingEmail?.trim?.() ||
            data.email?.trim?.() ||
            'N/A',

        phoneNumber:
            data.contactDetails?.contactNumber?.trim?.() ||
            data.phone_number?.trim?.() ||
            'N/A',

        city,
        country,

        serviceCities: adminVendorServiceCities(data),

        officialAddress:
            data.contactDetails?.officialAddress?.trim?.() ||
            'N/A',

        website:
            data.contactDetails?.website?.trim?.() ||
            null,

        instagramLink:
            data.contactDetails?.instagramLink?.trim?.() ||
            null,

        facebookLink:
            data.contactDetails?.facebookLink?.trim?.() ||
            null,

        officialGoogleLink:
            data.contactDetails?.officialGoogleLink?.trim?.() ||
            null,

        brandLogo:
            data.contactDetails?.brandLogo ||
            null,

        coverImage:
            data.coverImage ||
            null,

        categoryId:
            data.categoryId?.toString?.() ||
            data.buisnessCategory?.toString?.() ||
            null,

        packages:
            Array.isArray(data.packages)
                ? data.packages
                : [],

        images:
            Array.isArray(data.images)
                ? data.images
                : [],

        packageCount:
            Array.isArray(data.packages)
                ? data.packages.length
                : 0,

        imageCount:
            Array.isArray(data.images)
                ? data.images.length
                : 0,

        businessDetails,

        availabilitySettings:
            data.availabilitySettings ||
            null,

        availabilityConfigured:
            Boolean(data.availabilitySettings),

        accountAccessStatus: data.clientAccessStatus ?? 'ACTIVE',
        accountBlockReason: data.clientBlockReason ?? null,
        accountBlockedAt: data.clientBlockedAt ?? null,
        isOnline: data.clientAccessStatus !== 'BLOCKED' && Boolean(data.isOnline),

        lastSeen:
            data.lastSeen ||
            null,

                    approvalStatus:
            data.vendorApprovalStatus ??
            VendorApprovalStatus.INCOMPLETE,

            approvalSubmittedAt:
            data.vendorApprovalSubmittedAt ??
            null,

            approvalReviewedAt:
            data.vendorApprovalReviewedAt ??
            null,

            approvalReviewedBy:
            data.vendorApprovalReviewedBy?.toString?.() ??
            null,

            approvalRejectionReason:
            data.vendorApprovalRejectionReason ??
            null,
            
            profileComplete:
            Boolean(
                data.contactDetails &&
                data.coverImage &&
                Array.isArray(data.images) &&
                data.images.length > 0 &&
                Array.isArray(data.packages) &&
                data.packages.length > 0 &&
                businessDetails,
            ),

        createdAt:
            data.createdAt ||
            null,

        updatedAt:
            data.updatedAt ||
            null,
    };
}

async reviewVendorProfile(
  vendorId: string,
  status: VendorApprovalStatus.APPROVED | VendorApprovalStatus.REJECTED,
  adminId?: string,
  reason?: string,
) {
  if (
    status !== VendorApprovalStatus.APPROVED &&
    status !== VendorApprovalStatus.REJECTED
  ) {
    throw new BadRequestException(
      'Status must be APPROVED or REJECTED.',
    );
  }

  if (
    status === VendorApprovalStatus.REJECTED &&
    !reason?.trim()
  ) {
    throw new BadRequestException(
      'Rejection reason is required.',
    );
  }

  const vendor =
    await this.userModel.findOne({
      _id: vendorId,
      role: 'Vendor',
    });

  if (!vendor) {
    throw new NotFoundException(
      'Vendor not found.',
    );
  }

  if (
    vendor.vendorApprovalStatus !==
    VendorApprovalStatus.PENDING_REVIEW
  ) {
    throw new BadRequestException(
      'Only vendors pending review can be approved or rejected.',
    );
  }

  vendor.vendorApprovalStatus = status;

  vendor.vendorApprovalReviewedAt =
    new Date();

  vendor.vendorApprovalRejectionReason =
    status === VendorApprovalStatus.REJECTED
      ? reason!.trim()
      : null;

  if (adminId) {
    vendor.vendorApprovalReviewedBy =
      adminId as any;
  }

  await vendor.save();

  return {
    message:
      status === VendorApprovalStatus.APPROVED
        ? 'Vendor profile approved successfully.'
        : 'Vendor profile rejected successfully.',

    vendorId:
      vendor._id.toString(),

    status:
      vendor.vendorApprovalStatus,

    reviewedAt:
      vendor.vendorApprovalReviewedAt,

    rejectionReason:
      vendor.vendorApprovalRejectionReason,
  };
}
    // ============================================================
    // ADMIN CLIENTS
    //
    // User-facing terminology = Client
    // Existing database role compatibility = Organizer
    // ============================================================

    setClientAccess(clientId: string, status: unknown, reason: unknown, adminId: string) {
        return this.setAccountAccess(clientId, 'Organizer', status, reason, adminId);
    }

    setVendorAccess(vendorId: string, status: unknown, reason: unknown, adminId: string) {
        return this.setAccountAccess(vendorId, 'Vendor', status, reason, adminId);
    }

    private async setAccountAccess(id: string, role: 'Organizer' | 'Vendor', status: unknown, reason: unknown, adminId: string) {
        // Keep the existing persisted access fields and JWT version compatible with client accounts.
        if (status !== 'BLOCKED' && status !== 'ACTIVE') {
            throw new BadRequestException('Invalid client access status.');
        }
        const note = typeof reason === 'string' ? reason.trim() : '';
        if (status === 'BLOCKED' && (!note || note.length > 500)) {
            throw new BadRequestException('Enter a block reason of 1 to 500 characters.');
        }
        const identity = { _id: id, role };
        const update = status === 'BLOCKED'
            ? {
                $set: { clientAccessStatus: status, clientBlockReason: note, clientBlockedAt: new Date(),
                    clientBlockedBy: adminId, isOnline: false },
                $inc: { clientSessionVersion: 1 },
            }
            : { $set: { clientAccessStatus: status }, $unset: { clientBlockReason: 1, clientBlockedAt: 1, clientBlockedBy: 1 } };
        const client = await this.userModel.findOneAndUpdate(
            { ...identity, clientAccessStatus: status === 'BLOCKED' ? { $ne: 'BLOCKED' } : 'BLOCKED' },
            update,
            { new: true },
        ).select('clientAccessStatus').lean();
        if (client) return { status: client.clientAccessStatus };
        if (!await this.userModel.exists(identity)) throw new NotFoundException('Account not found.');
        throw new BadRequestException('Account access has already changed. Refresh and try again.');
    }

    async getClients(
        search?: string,
        limit = 20,
        skip = 0,
    ) {
        const safeLimit = Math.min(
            Math.max(
                Number(limit) || 20,
                1,
            ),
            100,
        );

        const safeSkip = Math.max(
            Number(skip) || 0,
            0,
        );

        const query: Record<
            string,
            any
        > = {
            role: 'Organizer',
        };

        // --------------------------------------------------------
        // SEARCH
        // --------------------------------------------------------

        const searchValue =
            search?.trim();

        if (searchValue) {
            query.$or = [
                {
                    name: {
                        $regex:
                            searchValue,
                        $options: 'i',
                    },
                },

                {
                    email: {
                        $regex:
                            searchValue,
                        $options: 'i',
                    },
                },

                {
                    phone_number: {
                        $regex:
                            searchValue,
                        $options: 'i',
                    },
                },
            ];
        }

        // --------------------------------------------------------
        // SAFE USER QUERY
        //
        // Never expose password / pushToken / provider credentials.
        // --------------------------------------------------------

        const clients =
            await this.userModel
                .find(query)
                .select(
                    [
                        '_id',
                        'name',
                        'email',
                        'profileImage',
                        'phone_number',
                        'role',
                        'isOnline',
                        'clientAccessStatus',
                        'lastSeen',
                        'createdAt',
                        'updatedAt',
                    ].join(' '),
                )
                .sort({
                    createdAt: -1,
                })
                .skip(
                    safeSkip,
                )
                .limit(
                    safeLimit,
                )
                .lean();

        if (!clients.length) {
            return [];
        }

        // --------------------------------------------------------
        // CLIENT IDS
        // --------------------------------------------------------

        const clientIds =
            clients.map(
                (client: any) =>
                    client._id,
            );

        // --------------------------------------------------------
        // ORDER STATISTICS
        //
        // One Order = one Client event.
        // An Order may contain multiple VendorOrders.
        // --------------------------------------------------------

        const orderStats =
            await this.orderModel.aggregate([
                {
                    $match: {
                        organizerId: {
                            $in: clientIds,
                        },
                    },
                },

                {
                    $group: {
                        _id: '$organizerId',

                        totalEvents: {
                            $sum: 1,
                        },

                        totalSpent: {
                            $sum: { $cond: [{ $eq: [{ $ifNull: ['$currency', 'PKR'] }, 'PKR'] }, { $ifNull: ['$finalAmount', 0] }, 0] },
                        },
                        totalSpentUSD: {
                            $sum: { $cond: [{ $eq: ['$currency', 'USD'] }, { $ifNull: ['$finalAmount', 0] }, 0] },
                        },

                        pendingEvents: {
                            $sum: {
                                $cond: [
                                    {
                                        $eq: [
                                            '$status',
                                            'pending',
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },

                        confirmedEvents: {
                            $sum: {
                                $cond: [
                                    {
                                        $eq: [
                                            '$status',
                                            'confirmed',
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },

                        completedEvents: {
                            $sum: {
                                $cond: [
                                    {
                                        $eq: [
                                            '$status',
                                            'completed',
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },

                        cancelledEvents: {
                            $sum: {
                                $cond: [
                                    {
                                        $eq: [
                                            '$status',
                                            'cancelled',
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },

                        totalVendorBookings: {
                            $sum: {
                                $size: {
                                    $ifNull: [
                                        '$vendorOrders',
                                        [],
                                    ],
                                },
                            },
                        },

                        lastEventAt: {
                            $max:
                                '$eventDate',
                        },
                    },
                },
            ]);

        const statsMap =
            new Map(
                orderStats.map(
                    (stats: any) => [
                        stats._id.toString(),
                        stats,
                    ],
                ),
            );

        // --------------------------------------------------------
        // SAFE ADMIN RESPONSE
        // --------------------------------------------------------

        return clients.map(
            (client: any) => {
                const stats =
                    statsMap.get(
                        client._id.toString(),
                    );

                return {
                    clientId:
                        client._id.toString(),

                    name:
                        client.name
                            ?.trim?.() ||
                        'N/A',

                    email:
                        client.email
                            ?.trim?.() ||
                        'N/A',

                    phoneNumber:
                        client.phone_number
                            ?.trim?.() ||
                        'N/A',

                    profileImage: typeof client.profileImage === 'string' ? client.profileImage : null,
                    clientAccessStatus: client.clientAccessStatus ?? 'ACTIVE',
                    isOnline: client.clientAccessStatus !== 'BLOCKED' && Boolean(client.isOnline),

                    lastSeen:
                        client.lastSeen ||
                        null,

                    totalEvents:
                        Number(
                            stats?.totalEvents ||
                                0,
                        ),

                    totalVendorBookings:
                        Number(
                            stats
                                ?.totalVendorBookings ||
                                0,
                        ),

                    totalSpentUSD: Number(stats?.totalSpentUSD || 0),
                    totalSpent:
                        Number(
                            stats?.totalSpent ||
                                0,
                        ),

                    pendingEvents:
                        Number(
                            stats
                                ?.pendingEvents ||
                                0,
                        ),

                    confirmedEvents:
                        Number(
                            stats
                                ?.confirmedEvents ||
                                0,
                        ),

                    completedEvents:
                        Number(
                            stats
                                ?.completedEvents ||
                                0,
                        ),

                    cancelledEvents:
                        Number(
                            stats
                                ?.cancelledEvents ||
                                0,
                        ),

                    lastEventAt:
                        stats?.lastEventAt ||
                        null,

                    createdAt:
                        client.createdAt ||
                        null,

                    updatedAt:
                        client.updatedAt ||
                        null,
                };
            },
        );
    }

    // ============================================================
    // ADMIN CLIENT DETAIL
    // ============================================================

    async getClientDetail(
        clientId: string,
    ) {
        const client =
            await this.userModel
                .findOne({
                    _id: clientId,

                    // Existing database compatibility.
                    role: 'Organizer',
                })
                .select(
                    [
                        '_id',
                        'name',
                        'email',
                        'phone_number',
                        'profileImage',
                        'city',
                        'clientCityId',
                        'marketplaceCountryCode',
                        'role',
                        'isOnline',
                        'clientAccessStatus',
                        '+clientBlockReason',
                        'clientBlockedAt',
                        'lastSeen',
                        'createdAt',
                        'updatedAt',
                    ].join(' '),
                )
                .populate({ path: 'clientCityId', select: 'name stateProvinceName countryName' })
                .lean();

        if (!client) {
            return null;
        }

        const data =
            client as any;

        // --------------------------------------------------------
        // CLIENT EVENTS
        // --------------------------------------------------------

        const orders =
            await this.orderModel
                .find({
                    organizerId:
                        data._id,
                })
                .select(
                    [
                        '_id',
                        'eventName',
                        'eventType',
                        'guests',
                        'eventDate',
                        'eventTime',
                        'eventStartDateTime',
                        'eventEndDateTime',
                        'eventDurationMinutes',
                        'currency',
                        'totalAmount',
                        'discount',
                        'finalAmount',
                        'status',
                        'vendorOrders',
                        'createdAt',
                        'updatedAt',
                    ].join(' '),
                )
                .sort({
                    createdAt: -1,
                })
                .lean();

        // --------------------------------------------------------
        // ALL VENDOR ORDER IDS USED BY THIS CLIENT
        // --------------------------------------------------------

        const vendorOrderIds =
            orders.flatMap(
                (order: any) =>
                    Array.isArray(
                        order.vendorOrders,
                    )
                        ? order.vendorOrders
                        : [],
            );

        // --------------------------------------------------------
        // VENDOR BOOKING DETAILS
        // --------------------------------------------------------

        const vendorOrders =
            vendorOrderIds.length > 0
                ? await this.vendorOrderModel
                      .find({
                          _id: {
                              $in:
                                  vendorOrderIds,
                          },
                      })
                      .populate(
                          'vendorId',
                          [
                              'name',
                              'contactDetails',
                          ].join(' '),
                      )
                      .sort({
                          createdAt: -1,
                      })
                      .lean()
                : [];

        const vendorOrderMap =
            new Map(
                vendorOrders.map(
                    (
                        vendorOrder: any,
                    ) => [
                        vendorOrder._id.toString(),
                        vendorOrder,
                    ],
                ),
            );

        // --------------------------------------------------------
        // EVENT HISTORY
        // --------------------------------------------------------

        const events =
            orders.map(
                (order: any) => {
                    const bookings =
                        (
                            order.vendorOrders ||
                            []
                        )
                            .map(
                                (
                                    vendorOrderId:
                                        any,
                                ) =>
                                    vendorOrderMap.get(
                                        vendorOrderId.toString(),
                                    ),
                            )
                            .filter(Boolean)
                            .map(
                                (
                                    vendorOrder:
                                        any,
                                ) => {
                                    const vendor =
                                        vendorOrder.vendorId as any;

                                    return {
                                        bookingId:
                                            vendorOrder._id.toString(),

                                        vendorId:
                                            vendor?._id
                                                ?.toString?.() ||
                                            null,

                                        vendorName:
                                            vendor
                                                ?.contactDetails
                                                ?.brandName
                                                ?.trim?.() ||
                                            vendor
                                                ?.name
                                                ?.trim?.() ||
                                            'N/A',

                                        serviceName:
                                            vendorOrder
                                                .serviceName ||
                                            vendorOrder
                                                .packageName ||
                                            'N/A',

                                        amount:
                                            Number(
                                                vendorOrder.price ||
                                                    0,
                                            ),

                                        downPayment:
                                            Number(
                                                vendorOrder
                                                    .downPaymentAmount ??
                                                    0,
                                            ),

                                        remaining:
                                            Number(
                                                vendorOrder
                                                    .remainingAmount ??
                                                    vendorOrder
                                                        .price ??
                                                    0,
                                            ),

                                        bookingStatus:
                                            vendorOrder.status ||
                                            'N/A',

                                        paymentStatus:
                                            vendorOrder
                                                .paymentStatus ||
                                            null,

                                        createdAt:
                                            vendorOrder
                                                .createdAt ||
                                            null,
                                    };
                                },
                            );

                    return {
                        currency: currencyOf(order),
                        orderId:
                            order._id.toString(),

                        eventName:
                            order.eventName ||
                            'N/A',

                        eventType:
                            order.eventType ||
                            'N/A',

                        guests:
                            Number(
                                order.guests ||
                                    0,
                            ),

                        eventDate:
                            order.eventDate ||
                            null,

                        eventTime:
                            order.eventTime ||
                            '',

                        eventStartDateTime:
                            order
                                .eventStartDateTime ||
                            null,

                        eventEndDateTime:
                            order
                                .eventEndDateTime ||
                            null,

                        eventDurationMinutes:
                            Number(
                                order
                                    .eventDurationMinutes ||
                                    0,
                            ),

                        totalAmount:
                            Number(
                                order
                                    .totalAmount ||
                                    0,
                            ),

                        discount:
                            Number(
                                order.discount ||
                                    0,
                            ),

                        finalAmount:
                            Number(
                                order
                                    .finalAmount ||
                                    0,
                            ),

                        status:
                            order.status ||
                            'N/A',

                        vendorBookingCount:
                            bookings.length,

                        bookings,

                        createdAt:
                            order.createdAt ||
                            null,

                        updatedAt:
                            order.updatedAt ||
                            null,
                    };
                },
            );

        // --------------------------------------------------------
        // CLIENT SUMMARY
        // --------------------------------------------------------

        const totalEvents =
            events.length;

        const totalVendorBookings =
            events.reduce(
                (
                    total: number,
                    event: any,
                ) =>
                    total +
                    event.vendorBookingCount,
                0,
            );

        const totalSpentUSD = events.filter((event: any) => currencyOf(event) === 'USD').reduce((total: number, event: any) => total + Number(event.finalAmount || 0), 0);
        const totalSpent =
            events.filter((event: any) => currencyOf(event) === 'PKR').reduce(
                (
                    total: number,
                    event: any,
                ) =>
                    total +
                    Number(
                        event.finalAmount ||
                            0,
                    ),
                0,
            );

        const pendingEvents =
            events.filter(
                (event: any) =>
                    event.status ===
                    'pending',
            ).length;

        const confirmedEvents =
            events.filter(
                (event: any) =>
                    event.status ===
                    'confirmed',
            ).length;

        const completedEvents =
            events.filter(
                (event: any) =>
                    event.status ===
                    'completed',
            ).length;

        const cancelledEvents =
            events.filter(
                (event: any) =>
                    event.status ===
                    'cancelled',
            ).length;

        return {
            clientId:
                data._id.toString(),

            name:
                data.name?.trim?.() ||
                'N/A',

            email:
                data.email?.trim?.() ||
                'N/A',

            phoneNumber:
                data.phone_number
                    ?.trim?.() ||
                'N/A',

            profileImage: data.profileImage ?? null,
            clientCity: data.clientCityId?.name ?? data.city ?? null,
            clientRegion: data.clientCityId?.stateProvinceName ?? null,
            country: data.clientCityId?.countryName ?? null,
            marketplaceCountryCode: data.marketplaceCountryCode ?? null,
            clientAccessStatus: data.clientAccessStatus ?? 'ACTIVE',
            clientBlockReason: data.clientBlockReason ?? null,
            clientBlockedAt: data.clientBlockedAt ?? null,
            isOnline: data.clientAccessStatus !== 'BLOCKED' && Boolean(data.isOnline),

            lastSeen:
                data.lastSeen ||
                null,

            totalEvents,

            totalVendorBookings,

            totalSpent,
            totalSpentUSD,

            pendingEvents,

            confirmedEvents,

            completedEvents,

            cancelledEvents,

            events,

            createdAt:
                data.createdAt ||
                null,

            updatedAt:
                data.updatedAt ||
                null,
        };
    }
}