import { checkServiceCapacity } from '../common/utils/service-capacity';
import { countryCurrency, currencyOf, roundForCurrency, roundMoney } from '../common/utils/currency';
import { legacyPricingMethod, quotePackage, resolvePackageUnitPrice } from '../common/utils/package-pricing';
import { BOOKING_DRAFT_COLLECTION, BookingDraft } from '../cart/booking-draft';
import { ChatGateway } from '../chat/chat.gateway';
import { DELIVERY_FIELDS, deliveryDescription, quoteDelivery } from '../common/utils/delivery-booking';
import { getVendorDownPaymentConfig, effectiveDownPaymentDeadline, snapshotDownPaymentWindow, withBookingPaymentLock, applyLegacyPaymentWindow, paymentVerificationOverdue } from '../common/utils/booking-payment-window';
import { Payment } from '../schemas/payment.schema';
//fyp-backend/src/order/order.service.ts
import {
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import axios from 'axios';
import { ClientSession, Connection, Model, Types } from 'mongoose';
import { CancellationActor } from '../cancellation/cancellation.types';
import { CancellationService } from '../cancellation/cancellation.service';
import { BookingPolicySnapshot } from '../schemas/vendor-order.schema';
import { Order } from 'src/schemas/order.schema';
import { VendorOrder } from 'src/schemas/vendor-order.schema';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { PackageBookingType, User } from 'src/schemas/user.schema';
import { Notification } from 'src/schemas/notification.schema';
import { VendorAvailabilityService } from 'src/vendor-availability/vendor-availability.service';
import { PayoutService } from 'src/payout/payout.service';
import { CommissionConfig } from 'src/schemas/commission-config.schema';
import { FeatureAccessService } from 'src/vendor/growth/feature-access.service';
import { DiscountService } from 'src/vendor/growth/discount/discount.service';
import { CityService } from 'src/city/city.service';
import { Category } from 'src/schemas/category.schema';
import { RescheduleRequest } from 'src/schemas/reschedule-request.schema';
import { CreateRescheduleRequestDto, RespondRescheduleRequestDto } from './dto/reschedule-request.dto';
import { eventLocalToUtc } from '../common/utils/event-timezone';
import { ChatService } from '../chat/chat.service';
import { Cron } from '@nestjs/schedule';

// Phase 5 scaffold: how long a vendor's acceptance holds the slot before
// payment is required. Configurable via env, not hardcoded.
const DEFAULT_HOLD_HOURS = Number(process.env.BOOKING_HOLD_HOURS) || 24;


@Injectable()
export class OrderService {
  constructor(
    @InjectModel(User.name)
    private readonly userModel: Model<User>,

    @InjectModel(Order.name)
    private readonly orderModel: Model<Order>,

    @InjectModel(VendorOrder.name)
    private readonly vendorOrderModel: Model<VendorOrder>,

    @InjectModel(Notification.name)
    private readonly notificationModel: Model<Notification>,

    @InjectModel(RescheduleRequest.name)
    private readonly rescheduleRequestModel: Model<RescheduleRequest>,

    @InjectModel(CommissionConfig.name)
    private readonly commissionConfigModel: Model<CommissionConfig>,

    @InjectModel(Category.name)
    private readonly categoryModel: Model<Category>,

    @InjectConnection()
    private readonly connection: Connection,

    private readonly availabilityService: VendorAvailabilityService,
    private readonly payoutService: PayoutService,
    private readonly featureAccessService: FeatureAccessService,
    private readonly cityService: CityService,
    private readonly discountService: DiscountService,
    private readonly chatService: ChatService,
    private readonly cancellationService: CancellationService,
    private readonly chatGateway: ChatGateway,
) { }


  private async assertPackageResourceBudget(args: {
    vendorId: string;
    packageId: string;
    start: Date;
    end: Date;
    requestedUnits: number;
    maxParallelUnits?: number | null;
    session: ClientSession;
    excludeOrderIds?: Types.ObjectId[];
    additionalUnits?: number;
    checkoutService?: { vendorId: string; packageId: string };
  }): Promise<void> {
    if (args.maxParallelUnits == null) return;
    if (!Number.isSafeInteger(args.requestedUnits) || args.requestedUnits < 1) {
      throw new BadRequestException('Invalid service resource quantity.');
    }
    const overlapping = await this.vendorOrderModel.find({
      vendorId: new Types.ObjectId(args.vendorId),
      packageId: args.packageId,
      status: { $in: ['pending', 'accepted', 'completed'] },
      replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' },
      eventStartDateTime: { $lt: args.end },
      eventEndDateTime: { $gt: args.start },
      ...(args.excludeOrderIds?.length ? { _id: { $nin: args.excludeOrderIds } } : {}),
    }).select('resourceUnits quantity').session(args.session).lean();
    const reserved = overlapping.reduce((sum, order) =>
      sum + Math.max(1, Number(order.resourceUnits ?? order.quantity ?? 1)), 0);
    const planned = Number(args.additionalUnits ?? 0);
    if (reserved + planned + args.requestedUnits > args.maxParallelUnits) {
      const message = 'Not enough service teams or resources remain available for the selected time.';
      throw new ConflictException(args.checkoutService
        ? { message, code: 'CHECKOUT_RESOURCE_CAPACITY', ...args.checkoutService }
        : message);
    }
  }

            // Create a new order
    async createOrder(
    organizerId: string,
    eventDate: Date,
    eventTime: string,
    services: {
        vendorId: string;
        serviceName: string;
        price: number;
        packageId: string;
        deliveryStartDateTime?: string;
        expectedDeliveryFee?: number;
        durationMinutes?: number;
        quantity?: number;
        personCount?: number;
        expectedPackageAmount?: number;
        expectedPricingMethod?: string;
        expectedGroupSize?: number | null;
        requiredServiceWindow?: {
            startDateTime: string;
            endDateTime: string;
        } | null;
        promotion?: {
            promotionId: string;
            promotionType: 'COUPON' | 'DISCOUNT_CODE';
            promotionCode: string;
        };
    }[],
    eventName: string,
    guests: number,
    eventType?: string,
    durationMinutes = 60,
    eventCityId?: string,
    eventAddress?: string,
    selectedCategoryIds?: string[],
    eventId?: string,
    replacementRescheduleRequestId?: string,
    replacementVendorOrderId?: string,
    bookingDraftRevision?: number,
): Promise<Order> {
    if (bookingDraftRevision !== undefined && (!Number.isSafeInteger(bookingDraftRevision) || bookingDraftRevision < 1)) {
        throw new BadRequestException('Invalid booking draft revision.');
    }
    if (replacementVendorOrderId && replacementRescheduleRequestId) throw new BadRequestException('Choose one replacement flow.');
    let cancellationReplacement: Awaited<ReturnType<OrderService['cancellationReplacementContext']>> | null = null;
    if (replacementVendorOrderId) {
        cancellationReplacement = await this.cancellationReplacementContext(replacementVendorOrderId, { id: organizerId, role: 'client' });
        if (!Array.isArray(services) || services.length !== 1) throw new BadRequestException('Select exactly one replacement package.');
        const original = cancellationReplacement.order;
        // The original event, never checkout fields, is the scheduling authority.
        eventDate = new Date(original.eventDate); eventTime = original.eventTime;
        eventName = original.eventName; eventType = original.eventType; guests = original.guests;
        durationMinutes = original.eventDurationMinutes!; eventCityId = String(original.eventCityId);
        eventAddress = original.eventAddress; selectedCategoryIds = [cancellationReplacement.categoryId]; eventId = String(original.eventId || original._id);
    }
    let replacementRequest: any = null;
    if (replacementRescheduleRequestId) {
        if (!Types.ObjectId.isValid(replacementRescheduleRequestId)) {
            throw new BadRequestException('Invalid replacement reschedule request');
        }
        replacementRequest = await this.rescheduleRequestModel
            .findById(replacementRescheduleRequestId)
            .lean();
        if (!replacementRequest) {
            throw new NotFoundException('Replacement reschedule request not found');
        }
        if (
            String(replacementRequest.requestedBy) !== String(organizerId) ||
            replacementRequest.resolutionStatus !== 'REPLACEMENT_REQUIRED' ||
            !['REJECTED', 'EXPIRED', 'CANCELLED_BY_VENDOR'].includes(String(replacementRequest.status))
        ) {
            throw new ConflictException('This reschedule request is not awaiting a replacement');
        }
    }

    // ---------------------------------------------------------
    // Phase 12 — FINAL BOOKING AUTHORITY
    // Frontend price, availability and service window are hints only.
    // No booking records are written until every validation passes.
    // ---------------------------------------------------------

    if (!Types.ObjectId.isValid(organizerId)) {
        throw new BadRequestException('Invalid organizer');
    }

    if (!eventId?.trim()) {
        throw new BadRequestException('Event ID is required');
    }

    if (!eventName?.trim()) {
        throw new BadRequestException('Event name is required');
    }

    if (
        !Number.isInteger(Number(guests)) ||
        Number(guests) <= 0
    ) {
        throw new BadRequestException(
            'Guests must be a positive whole number',
        );
    }

    if (
        !Number.isInteger(Number(durationMinutes)) ||
        Number(durationMinutes) <= 0
    ) {
        throw new BadRequestException(
            'Event duration must be a positive whole number',
        );
    }

    if (!eventCityId || !Types.ObjectId.isValid(eventCityId)) {
        throw new BadRequestException('Event city is required');
    }

    if (!eventAddress?.trim()) {
        throw new BadRequestException('Event address is required');
    }

    if (
        !Array.isArray(services) ||
        services.length === 0
    ) {
        throw new BadRequestException(
            'At least one booking service is required',
        );
    }

    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

    if (!timePattern.test(eventTime || '')) {
        throw new BadRequestException(
            'Event time must use HH:mm format',
        );
    }

    const parsedEventDate = new Date(eventDate);

    if (Number.isNaN(parsedEventDate.getTime())) {
        throw new BadRequestException('Invalid event date');
    }

    // Final backend authority for city validity.
    const bookingCity = await this.cityService.requireActiveCity(eventCityId);
    const originalCurrencyOrder = cancellationReplacement?.order || (replacementRequest
        ? await this.orderModel.findById(replacementRequest.orderId).select('currency').lean()
        : null);
    const currency = originalCurrencyOrder ? currencyOf(originalCurrencyOrder) : countryCurrency(bookingCity?.countryCode);

    const normalizedEventAddress =
        eventAddress.trim();

    const uniqueSelectedCategoryIds = [
        ...new Set(
            (selectedCategoryIds ?? []).map(String),
        ),
    ];

    if (uniqueSelectedCategoryIds.length === 0) {
        throw new BadRequestException(
            'At least one selected event category is required',
        );
    }

    const invalidCategoryId =
        uniqueSelectedCategoryIds.find(
            (categoryId) =>
                !Types.ObjectId.isValid(categoryId),
        );

    if (invalidCategoryId) {
        throw new BadRequestException(
            'One or more selected category IDs are invalid',
        );
    }

    const categories = await this.categoryModel
        .find({
            _id: {
                $in: uniqueSelectedCategoryIds.map(
                    (categoryId) =>
                        new Types.ObjectId(categoryId),
                ),
            },
            isActive: { $ne: false },
        })
        .select('_id name normalizedName businessDetailsType')
        .lean();

    if (
        categories.length !==
        uniqueSelectedCategoryIds.length
    ) {
        throw new BadRequestException(
            'One or more selected categories do not exist or are inactive',
        );
    }

    const validatedSelectedCategoryIds =
        categories.map(
            (category) =>
                new Types.ObjectId(
                    category._id.toString(),
                ),
        );

    const selectedCategoryIdSet =
        new Set(
            validatedSelectedCategoryIds.map(
                (categoryId) =>
                    categoryId.toString(),
            ),
        );

    const categoryById = new Map(
        categories.map((category: any) => [
            String(category._id),
            category,
        ]),
    );

    const [h, m] =
        eventTime.split(':').map(Number);

    const eventTimeZone = await this.cityService.requireCityTimeZone(eventCityId);
      const eventStartDateTime = eventLocalToUtc(
        parsedEventDate.toISOString().slice(0, 10),
        eventTime,
        eventTimeZone,
      );

    if (
        Number.isNaN(
            eventStartDateTime.getTime(),
        ) ||
        eventStartDateTime.getTime() <
            Date.now()
    ) {
        throw new BadRequestException(
            'Event date/time must be in the future',
        );
    }

    const eventEndDateTime =
        new Date(
            eventStartDateTime.getTime() +
                Number(durationMinutes) *
                    60000,
        );

    // Reject exact duplicate cart lines. Quantity is the authority
    // for multiple units of the same vendor/package.
    const requestKeys = new Set<string>();

    for (const service of services) {
        if (
            !Types.ObjectId.isValid(
                String(service.vendorId),
            )
        ) {
            throw new BadRequestException(
                'Invalid vendor ID',
            );
        }

        if (
            !Types.ObjectId.isValid(
                String(service.packageId),
            )
        ) {
            throw new BadRequestException(
                'Invalid package ID',
            );
        }

        const key =
            `${service.vendorId}:${service.packageId}`;

        if (requestKeys.has(key)) {
            throw new BadRequestException(
                'Duplicate vendor/package found in booking',
            );
        }

        requestKeys.add(key);
    }

    const uniqueVendorIds = [
        ...new Set(
            services.map((service) =>
                String(service.vendorId),
            ),
        ),
    ].sort();

    const eventCityObjectId =
        new Types.ObjectId(eventCityId);

    // Capture one Admin revision per checkout, outside the booking transaction.
    // Initialize legacy config through the existing service; no backfill of bookings.
    const bookingPolicyConfig = await this.cancellationService.getPolicyConfig();

    const session =
        await this.connection.startSession();

    try {
        let savedOrder: Order | undefined;
        let savedDeliveryServices: any[] = [];
        let savedVendorOrderIds: Types.ObjectId[] = [];

        try {
            await session.withTransaction(
                async () => {
                    // -------------------------------------------------
                    // SERIALIZE FINAL BOOKING BY VENDOR
                    // -------------------------------------------------
                    // All requests touching the same vendor write the
                    // same vendor document first. MongoDB transactions
                    // therefore cannot both pass the final overlap check
                    // from the same stale snapshot.
                    //
                    // Sorted locking also reduces multi-vendor deadlock
                    // risk when carts contain several vendors.
                    // -------------------------------------------------
                    for (
                        const vendorId
                        of uniqueVendorIds
                    ) {
                        const lockResult =
                            await this.userModel
                                .updateOne(
                                    {
                                        _id:
                                            new Types.ObjectId(
                                                vendorId,
                                            ),
                                        role: 'Vendor',
                                    },
                                    {
                                        $inc: {
                                            bookingConcurrencyVersion: 1,
                                        },
                                    },
                                    { session },
                                );

                        if (
                            lockResult.matchedCount !==
                            1
                        ) {
                            throw new NotFoundException(
                                'One or more selected vendors do not exist',
                            );
                        }
                    }

                    if (replacementVendorOrderId) {
                        cancellationReplacement = await this.cancellationReplacementContext(replacementVendorOrderId, { id: organizerId, role: 'client' }, session);
                        if (String(cancellationReplacement.order.eventTime) !== eventTime ||
                            Number(cancellationReplacement.order.eventDurationMinutes) !== Number(durationMinutes) ||
                            String(cancellationReplacement.order.eventCityId) !== String(eventCityId) ||
                            new Date(cancellationReplacement.order.eventDate).getTime() !== eventDate.getTime()) {
                            throw new ConflictException('Event details changed. Reload the replacement search.');
                        }
                        const selectedVendorId = String(services[0].vendorId);
                        if (selectedVendorId === String(cancellationReplacement.vendorOrder.vendorId) ||
                            cancellationReplacement.active.some(booking => String(booking.vendorId) === selectedVendorId)) {
                            throw new ConflictException('Choose a different vendor who is not already active in this event.');
                        }
                    }

                    // Idempotency check after locks are acquired.
                    const existingOrder =
                        await this.orderModel
                            .findOne({
                                organizerId:
                                    new Types.ObjectId(
                                        organizerId,
                                    ),
                                eventId:
                                    eventId.trim(),
                            })
                            .select('_id')
                            .session(session)
                            .lean();

                    if (existingOrder && !cancellationReplacement) {
                        throw new ConflictException({ code: 'EVENT_ALREADY_BOOKED', message: 'This event has already been booked' });
                    }

                    // Claim and consume this cart revision inside the booking transaction.
                    // A failed booking rolls this write back along with the booking.
                    const promotionMatch = bookingDraftRevision === undefined ? {} : Object.fromEntries(services.flatMap<[string, string | null]>(service => {
                        const vendorId = String(service.vendorId);
                        const packageId = String(service.packageId);
                        if (!/^[a-f\d]{24}$/i.test(vendorId) || !/^[a-f\d]{24}$/i.test(packageId)) {
                            throw new BadRequestException('Invalid vendor or package ID.');
                        }
                        const path = `cartData.appliedPromotions.${vendorId}:${packageId}`;
                        const promotion = service.promotion;
                        return promotion ? [
                            [`${path}.promotionId`, promotion.promotionId],
                            [`${path}.promotionType`, promotion.promotionType],
                            [`${path}.promotionCode`, promotion.promotionCode],
                        ] : [[path, null]];
                    }));
                    const clearedDraft = await this.connection.db!.collection<BookingDraft>(BOOKING_DRAFT_COLLECTION).updateOne(
                        {
                            _id: new Types.ObjectId(organizerId),
                            'eventDetails.eventId': eventId!.trim(),
                            ...(bookingDraftRevision !== undefined && {
                                revision: bookingDraftRevision,
                                'cartData.vendors.0': { $exists: true },
                                $or: [
                                    { 'cartData.appliedPromotions': { $exists: false } },
                                    promotionMatch,
                                ],
                            }),
                        },
                        { $set: { cartData: null, eventDetails: null }, $inc: { revision: 1 } },
                        { session },
                    );

                    if (bookingDraftRevision !== undefined && !clearedDraft.matchedCount) {
                        throw new ConflictException({
                            code: 'BOOKING_DRAFT_CHANGED',
                            message: 'Your cart changed on another device. Open My Cart to review it.',
                        });
                    }

                    const vendors =
                        await this.userModel
                            .find({
                                _id: {
                                    $in:
                                        uniqueVendorIds.map(
                                            (vendorId) =>
                                                new Types.ObjectId(
                                                    vendorId,
                                                ),
                                        ),
                                },
                                role: 'Vendor',
                                serviceLocationCityIds:
                                    eventCityObjectId,
                            })
                            .select(
                                '_id buisnessCategory packages availabilitySettings serviceLocationCityIds photographerBusinessDetails cateringBusinessDetails venueBusinessDetails salonBusinessDetails cakeBusinessDetails mehndiBusinessDetails soundBusinessDetails genericBusinessDetails',
                            )
                            .session(session)
                            .lean();

                    if (
                        vendors.length !==
                        uniqueVendorIds.length
                    ) {
                        throw new ConflictException(
                            'One or more selected vendors do not serve the event city',
                        );
                    }

                    const vendorMap =
                        new Map(
                            vendors.map(
                                (vendor: any) => [
                                    String(
                                        vendor._id,
                                    ),
                                    vendor,
                                ],
                            ),
                        );

                    // Keep existing subscription enforcement.
                    const vendorAccessResults =
                        await Promise.all(
                            uniqueVendorIds.map(
                                async (
                                    vendorId,
                                ) => ({
                                    vendorId,
                                    hasAccess:
                                        await this.featureAccessService
                                            .hasActiveSubscription(
                                                vendorId,
                                            ),
                                }),
                            ),
                        );

                    const unavailableVendorIds = vendorAccessResults
                        .filter(result => !result.hasAccess)
                        .map(result => result.vendorId);

                    if (unavailableVendorIds.length) {
                        throw new ConflictException({
                            code: 'CHECKOUT_VENDOR_UNAVAILABLE',
                            message: 'One or more vendors are unavailable for new bookings. Choose another vendor in My Cart.',
                            vendorIds: unavailableVendorIds,
                        });
                    }

                    type ValidatedService = {
                        delivery?: any;
                        bookingType?: string;
                        bookingChatService?: string;
                        policySnapshot: BookingPolicySnapshot;
                        serviceIndex: number;
                        vendorId: string;
                        packageId: string;
                        serviceName: string;
                        quantity: number;
                        resourceUnits?: number;
                        capacityUnit?: VendorOrder['capacityUnit'];
                        pricingMethod: 'FIXED' | 'PER_PERSON' | 'GROUP';
                        groupSize: number | null;
                        personCount: number | null;
                        unitPrice: number;
                        originalAmount: number;
                        finalAmount: number;
                        discountAmount: number;
                        promotionSnapshot?: {
                            promotionId: string;
                            promotionType:
                                | 'COUPON'
                                | 'DISCOUNT_CODE';
                            promotionCode: string;
                        };
                        startDateTime: Date;
                        endDateTime: Date;
                        maxConcurrentBookings: number;
                        existingOverlapCount: number;
                    };

                    const validatedServices:
                        ValidatedService[] = [];

                    // -------------------------------------------------
                    // ALL FINAL VALIDATIONS
                    // -------------------------------------------------
                    for (
                        const [
                            serviceIndex,
                            service,
                        ] of services.entries()
                    ) {
                        const checkoutService = {
                            vendorId: String(service.vendorId),
                            packageId: String(service.packageId),
                        };
                        const vendor =
                            vendorMap.get(
                                String(
                                    service.vendorId,
                                ),
                            );

                        if (!vendor) {
                            throw new NotFoundException(
                                'Vendor not found',
                            );
                        }

                        const vendorCategoryId =
                            vendor.buisnessCategory
                                ?.toString();

                        if (
                            !vendorCategoryId ||
                            !selectedCategoryIdSet.has(
                                vendorCategoryId,
                            )
                        ) {
                            throw new BadRequestException(
                                'Vendor category is not valid for this event',
                            );
                        }

                        const packageDoc =
                            (
                                vendor.packages ??
                                []
                            ).find(
                                (pkg: any) =>
                                    String(
                                        pkg._id,
                                    ) ===
                                    String(
                                        service.packageId,
                                    ),
                            );

                        if (!packageDoc) {
                            throw new BadRequestException(
                                'Package does not belong to the selected vendor',
                            );
                        }

                        if (currencyOf(packageDoc) !== currency) {
                            throw new ConflictException('This package uses a different currency. Ask the vendor to create a package in the event country currency.');
                        }

                        if (
                            packageDoc.isActive ===
                            false
                        ) {
                            throw new ConflictException({
                                code: 'CHECKOUT_PACKAGE_UNAVAILABLE',
                                message: 'This package is no longer available for new bookings.',
                                ...checkoutService,
                            });
                        }

                        if (
                            !Object.values(PackageBookingType).includes(packageDoc.bookingType as PackageBookingType)
                        ) {
                            throw new BadRequestException(
                                'Package booking type is invalid',
                            );
                        }

                        const quantity =
                            service.quantity ==
                            null
                                ? 1
                                : Number(
                                      service.quantity,
                                  );

                        if (
                            !Number.isInteger(
                                quantity,
                            ) ||
                            quantity < 1
                        ) {
                            throw new BadRequestException(
                                'Quantity must be a positive whole number',
                            );
                        }

                        const selectedDurationMinutes =
                            Number(
                                service.durationMinutes,
                            ) > 0
                                ? Number(
                                      service.durationMinutes,
                                  )
                                : Number(
                                      durationMinutes,
                                  );

                        if (
                            !Number.isInteger(
                                selectedDurationMinutes,
                            ) ||
                            selectedDurationMinutes <
                                1
                        ) {
                            throw new BadRequestException(
                                'Service duration must be a positive whole number',
                            );
                        }

                        const isAppointment = packageDoc.bookingType === 'TIME_SLOT_BASED';
                        if (isAppointment && (!service.requiredServiceWindow?.startDateTime || !service.requiredServiceWindow?.endDateTime)) {
                            throw new BadRequestException('Select an appointment time for this package');
                        }

                        if (packageDoc.bookingType === 'DELIVERY_BASED' && packageDoc.deliveryFeeType && !service.deliveryStartDateTime) {
                            throw new BadRequestException('Select a delivery date and time for this package.');
                        }
                        const requestedEndDateTime =
                            new Date(
                                eventStartDateTime.getTime() +
                                    selectedDurationMinutes *
                                        60000,
                            );

                        // Existing availability engine remains the
                        // single source of truth for bookingType window,
                        // working slots, blocked dates, notice and DB
                        // overlap/capacity.
                        const availability =
                            await this.availabilityService
                                .checkVendorAvailability(
                                    String(
                                        service.vendorId,
                                    ),
                                    eventStartDateTime,
                                    isAppointment ? eventEndDateTime : requestedEndDateTime,
                                    String(
                                        service.packageId,
                                    ),
                                    session, undefined, false, eventTimeZone,
                                    service.deliveryStartDateTime ? { startDateTime: service.deliveryStartDateTime } : undefined,
                                    (isAppointment || packageDoc.bookingType === 'SETUP_BASED') && service.requiredServiceWindow
                                      ? { startDateTime: service.requiredServiceWindow.startDateTime, endDateTime: service.requiredServiceWindow.endDateTime }
                                      : undefined,
                                );

                        if (
                            !availability.available ||
                            !availability
                                .requiredServiceWindow
                        ) {
                            throw new ConflictException({
                                code: 'CHECKOUT_SCHEDULE_UNAVAILABLE',
                                message: availability.reason ||
                                    'This vendor is no longer available for the selected time.',
                                ...checkoutService,
                            });
                        }

                        const finalServiceStartDateTime =
                            new Date(
                                availability
                                    .requiredServiceWindow
                                    .startDateTime,
                            );

                        const finalServiceEndDateTime =
                            new Date(
                                availability
                                    .requiredServiceWindow
                                    .endDateTime,
                            );

                        if (
                            Number.isNaN(
                                finalServiceStartDateTime.getTime(),
                            ) ||
                            Number.isNaN(
                                finalServiceEndDateTime.getTime(),
                            ) ||
                            finalServiceStartDateTime >=
                                finalServiceEndDateTime
                        ) {
                            throw new BadRequestException(
                                'Required service window is invalid',
                            );
                        }

                        // Price comes from the current package document,
                        // never from service.price supplied by the client.
                        const unitPrice = resolvePackageUnitPrice(packageDoc, selectedDurationMinutes, currency);

                        if (
                            !Number.isFinite(
                                unitPrice,
                            ) ||
                            Number(unitPrice) < 0
                        ) {
                            throw new BadRequestException(
                                'Package does not have a valid current price',
                            );
                        }

                        const category =
                            categoryById.get(
                                vendorCategoryId,
                            );

                        // Per-service requirements are independent from overall event attendance.
                        // Apply new capacity rules only to packages that explicitly configured them.
                        let resourceUnits = quantity;
                        if (packageDoc.capacityUnit) {
                            const capacityPeople = Number(service.personCount ?? (packageDoc.capacityUnit === 'PERSON' || packageDoc.capacityUnit === 'GROUP' ? NaN : 1));
                            const capacity = checkServiceCapacity(packageDoc, capacityPeople, quantity);
                            resourceUnits = capacity.unitsNeeded;
                            if (packageDoc.capacityUnit === 'GROUP' && quantity !== capacity.unitsNeeded) {
                                throw new BadRequestException('Package group count does not match the selected people. Refresh your cart.');
                            }
                            if (packageDoc.capacityUnit === 'PERSON' && (packageDoc.pricingMethod === 'PER_PERSON') && quantity !== 1) {
                                throw new BadRequestException('Per-person packages must use one package quantity with the required people count.');
                            }
                        }
                        const pricing = quotePackage({
                            pricingMethod: packageDoc.pricingMethod ?? legacyPricingMethod(category),
                            groupSize: packageDoc.groupSize,
                        }, Number(unitPrice), quantity, Number(service.personCount ?? guests));
                        if (service.expectedPricingMethod !== undefined &&
                            (service.expectedPricingMethod !== pricing.pricingMethod ||
                            (pricing.pricingMethod === 'GROUP' && service.expectedGroupSize !== pricing.groupSize))) {
                            throw new ConflictException('Package pricing has changed. Refresh your cart and review the total.');
                        }
                        const packageAmount = pricing.packageAmount;
                        const isCatering = pricing.pricingMethod === 'PER_PERSON';

                        const deliveryQuote = packageDoc.bookingType === 'DELIVERY_BASED' && packageDoc.deliveryFeeType
                            ? quoteDelivery(packageDoc, quantity, Number(guests), isCatering) : undefined;
                        const delivery = deliveryQuote ? {
                            ...Object.fromEntries(DELIVERY_FIELDS.map(field => [field, packageDoc[field]])),
                            ...deliveryQuote, packageAmount, timeZone: eventTimeZone,
                            serviceWindowStartOffsetMinutes: packageDoc.serviceWindowStartOffsetMinutes,
                            serviceWindowEndOffsetMinutes: packageDoc.serviceWindowEndOffsetMinutes,
                        } : undefined;
                        if (deliveryQuote && service.expectedDeliveryFee !== undefined && (
                            !Number.isFinite(service.expectedDeliveryFee) || Math.abs(service.expectedDeliveryFee - deliveryQuote.totalFee) > 0.001
                        )) throw new ConflictException('Delivery charges have changed. Please reopen the package and review the updated total.');
                        const originalAmount = packageAmount + (deliveryQuote?.totalFee || 0);
                        if (service.expectedPackageAmount !== undefined && service.expectedPackageAmount !== packageAmount) {
                            throw new ConflictException('Package pricing has changed. Refresh your cart and review the total.');
                        }

                        if (
                            !Number.isFinite(
                                originalAmount,
                            ) ||
                            originalAmount < 0
                        ) {
                            throw new BadRequestException(
                                'Calculated booking price is invalid',
                            );
                        }

                        const maxConcurrentBookings =
                            Math.max(
                                1,
                                Number(
                                    availability
                                        .maxConcurrentBookings ??
                                        1,
                                ),
                            );

                        const existingOverlapCount =
                            Math.max(
                                0,
                                Number(
                                    availability
                                        .overlapCount ??
                                        0,
                                ),
                            );

                        // The vendor lock above serializes transactions for this vendor.
                        // A configured resource budget is shared by overlapping bookings
                        // of this package; a booking that uses two teams reserves two units.
                        const inThisCart = validatedServices
                            .filter(previous => previous.vendorId === String(service.vendorId) &&
                                previous.packageId === String(service.packageId) &&
                                previous.startDateTime < finalServiceEndDateTime &&
                                previous.endDateTime > finalServiceStartDateTime)
                            .reduce((sum, previous) => sum + Number(previous.resourceUnits ?? 1), 0);
                        await this.assertPackageResourceBudget({
                            vendorId: String(service.vendorId),
                            packageId: String(service.packageId),
                            start: finalServiceStartDateTime,
                            end: finalServiceEndDateTime,
                            requestedUnits: resourceUnits,
                            maxParallelUnits: packageDoc.availableParallelUnits,
                            session,
                            additionalUnits: inThisCart,
                            checkoutService,
                        });

                        // Existing DB overlap is already checked by the
                        // availability service. This extra count covers
                        // multiple items inside THIS same request before
                        // any VendorOrder has been inserted.
                        const overlappingCartServices =
                            validatedServices.filter(
                                (
                                    previous,
                                ) =>
                                    previous.vendorId ===
                                        String(
                                            service.vendorId,
                                        ) &&
                                    previous.startDateTime <
                                        finalServiceEndDateTime &&
                                    previous.endDateTime >
                                        finalServiceStartDateTime,
                            );

                        if (
                            existingOverlapCount +
                                overlappingCartServices.length >=
                            maxConcurrentBookings
                        ) {
                            throw new ConflictException({
                                code: 'CHECKOUT_CART_OVERLAP',
                                message: existingOverlapCount
                                    ? 'These services overlap in your cart, and existing bookings also use this vendor’s capacity.'
                                    : 'These services overlap in your cart and exceed this vendor’s capacity for that time.',
                                ...checkoutService,
                                overlappingPackageIds: overlappingCartServices.map(previous => previous.packageId),
                            });
                        }

                        let finalAmount =
                            originalAmount;

                        let discountAmount = 0;

                        let promotionSnapshot:
                            | ValidatedService['promotionSnapshot']
                            | undefined;

                        if (
                            service.promotion
                        ) {
                            const validation =
                                await this.discountService
                                    .validateCoupon(
                                        String(
                                            service.vendorId,
                                        ),
                                        service
                                            .promotion
                                            .promotionCode,
                                        originalAmount,
                                        organizerId,
                                        String(
                                            service.packageId,
                                        ),
                                    );

                            if (
                                currencyOf(validation) !== currency ||
                                validation.discountEntryId !==
                                service.promotion
                                    .promotionId
                            ) {
                                throw new BadRequestException(
                                    'The applied promotion is no longer valid',
                                );
                            }

                            discountAmount =
                                Number(
                                    validation.discountAmount ??
                                        0,
                                );

                            finalAmount =
                                Number(
                                    validation.finalAmount,
                                );

                            if (
                                !Number.isFinite(
                                    finalAmount,
                                ) ||
                                finalAmount < 0 ||
                                !Number.isFinite(
                                    discountAmount,
                                ) ||
                                discountAmount < 0
                            ) {
                                throw new BadRequestException(
                                    'Promotion calculation is invalid',
                                );
                            }

                            promotionSnapshot =
                                {
                                    promotionId:
                                        validation.discountEntryId,
                                    promotionType:
                                        service
                                            .promotion
                                            .promotionType,
                                    promotionCode:
                                        validation.code,
                                };
                        }

                        if (cancellationReplacement && this.getDownPaymentConfig(vendor)?.value !== 0) {
                            snapshotDownPaymentWindow({ eventStartDateTime: finalServiceStartDateTime }, vendor.availabilitySettings, new Date(), eventTimeZone);
                        }
                        validatedServices.push(
                            {
                                serviceIndex, delivery, bookingType: packageDoc.bookingType === 'DELIVERY_BASED' ? packageDoc.bookingType : undefined,
                                bookingChatService: category?.name,
                                policySnapshot: this.cancellationService.buildBookingPolicySnapshot(vendor, bookingPolicyConfig),
                                vendorId:
                                    String(
                                        service.vendorId,
                                    ),
                                packageId:
                                    String(
                                        service.packageId,
                                    ),
                                serviceName:
                                    String(
                                        packageDoc.packageName ??
                                            service.serviceName,
                                    ),
                                quantity,
                                resourceUnits: packageDoc.availableParallelUnits != null ? resourceUnits : undefined,
                                capacityUnit: packageDoc.capacityUnit,
                                pricingMethod: pricing.pricingMethod,
                                groupSize: pricing.groupSize,
                                personCount: pricing.pricingMethod === 'GROUP' && Number.isSafeInteger(service.personCount) && Number(service.personCount) > 0
                                    ? Number(service.personCount)
                                    : pricing.personCount,
                                unitPrice:
                                    Number(
                                        unitPrice,
                                    ),
                                originalAmount,
                                finalAmount,
                                discountAmount,
                                promotionSnapshot,
                                startDateTime:
                                    finalServiceStartDateTime,
                                endDateTime:
                                    finalServiceEndDateTime,
                                maxConcurrentBookings,
                                existingOverlapCount,
                            },
                        );
                    }

                    // -------------------------------------------------
                    // ALL VALIDATIONS PASSED — WRITES START HERE
                    // -------------------------------------------------
                    if (cancellationReplacement && new Date(cancellationReplacement.order.eventStartDateTime!).getTime() <= Date.now()) {
                        throw new ConflictException('Replacement is available only before the event starts.');
                    }
                    const totalAmount =
                        validatedServices.reduce(
                            (
                                sum,
                                service,
                            ) =>
                                sum +
                                service.originalAmount,
                            0,
                        );

                    const totalDiscount =
                        validatedServices.reduce(
                            (
                                sum,
                                service,
                            ) =>
                                sum +
                                service.discountAmount,
                            0,
                        );

                    const finalAmount =
                        validatedServices.reduce(
                            (
                                sum,
                                service,
                            ) =>
                                sum +
                                service.finalAmount,
                            0,
                        );

                    const [order] = cancellationReplacement ? [cancellationReplacement.order] :
                        await this.orderModel.create(
                            [
                                {
                                    organizerId:
                                        new Types.ObjectId(
                                            organizerId,
                                        ),
                                    eventId:
                                        eventId.trim(),
                                    eventDate:
                                        parsedEventDate,
                                    eventTime,
                                    eventName:
                                        eventName.trim(),
                                    currency,
                                    eventType,
                                    guests:
                                        Number(
                                            guests,
                                        ),
                                    eventCityId:
                                        eventCityObjectId,
                                    eventAddress:
                                        normalizedEventAddress,
                                    selectedCategoryIds:
                                        validatedSelectedCategoryIds,
                                    totalAmount,
                                    discount:
                                        totalDiscount,
                                    finalAmount,
                                    status:
                                        'pending',
                                    eventStartDateTime,
                                    eventEndDateTime,
                                    eventDurationMinutes:
                                        Number(
                                            durationMinutes,
                                        ),
                                },
                            ],
                            { session },
                        );

                    const vendorOrderIds:
                        Types.ObjectId[] = [];

                    for (
                        const validatedService
                        of validatedServices
                    ) {
                        const promotionSnapshot =
                            validatedService
                                .promotionSnapshot;

                        const [vendorOrder] =
                            await this.vendorOrderModel
                                .create(
                                    [
                                        {
                                            currency,
                                            policySnapshot: validatedService.policySnapshot,
                                            orderId:
                                                order._id,
                                            vendorId:
                                                new Types.ObjectId(
                                                    validatedService.vendorId,
                                                ),
                                            serviceName:
                                                validatedService.serviceName,

                                            // Existing field stays as the
                                            // server-calculated original
                                            // line amount for compatibility.
                                            price:
                                                validatedService.originalAmount,

                                            promotionId:
                                                promotionSnapshot
                                                    ? new Types.ObjectId(
                                                          promotionSnapshot
                                                              .promotionId,
                                                      )
                                                    : null,
                                            promotionType:
                                                promotionSnapshot
                                                    ?.promotionType ??
                                                null,
                                            promotionCode:
                                                promotionSnapshot
                                                    ?.promotionCode ??
                                                null,
                                            quantity: validatedService.quantity,
                                            resourceUnits: validatedService.resourceUnits,
                                            capacityUnit: validatedService.capacityUnit,
                                            pricingMethod: validatedService.pricingMethod,
                                            groupSize: validatedService.groupSize,
                                            personCount: validatedService.personCount,
                                            delivery: validatedService.delivery,
                                            bookingType: validatedService.bookingType,
                                            bookingChatService: validatedService.bookingChatService,
                                            bookingChatTimeZone: eventTimeZone,
                                            originalAmount:
                                                validatedService.originalAmount,
                                            discountAmount:
                                                validatedService.discountAmount,
                                            finalAmount:
                                                validatedService.finalAmount,
                                            packageId:
                                                validatedService.packageId,
                                            replacementRescheduleRequestId:
                                                replacementRequest?._id ?? null,
                                            replacesVendorOrderId:
                                                replacementVendorOrderId ?? replacementRequest?.vendorOrderId ?? null,
                                            status:
                                                'pending',
                                            eventStartDateTime:
                                                validatedService.startDateTime,
                                            eventEndDateTime:
                                                validatedService.endDateTime,
                                        },
                                    ],
                                    { session },
                                );

                        vendorOrderIds.push(
                            vendorOrder._id,
                        );
                    }

                    if (cancellationReplacement) {
                        // Preserve cancelled history and all sibling assignments.
                        order.vendorOrders = [...order.vendorOrders, ...vendorOrderIds];
                        order.totalAmount = cancellationReplacement.active.reduce((sum, booking) => sum + Number(booking.originalAmount ?? booking.price ?? 0), 0) + totalAmount;
                        order.discount = cancellationReplacement.active.reduce((sum, booking) => sum + Number(booking.discountAmount ?? 0), 0) + totalDiscount;
                        order.finalAmount = cancellationReplacement.active.reduce((sum, booking) => sum + Number(booking.finalAmount ?? booking.price ?? 0), 0) + finalAmount;
                        if (cancellationReplacement.laterTimePending) {
                            const oldBooking = cancellationReplacement.vendorOrder;
                            oldBooking.status = 'rejected';
                            oldBooking.replacementOutcome = 'NO_LONGER_ASSIGNED';
                            oldBooking.replacementFinalizedAt = new Date();
                            oldBooking.laterTimeRequest!.status = 'REPLACED';
                            oldBooking.laterTimeRequest!.resolvedAt = oldBooking.replacementFinalizedAt;
                        }
                        cancellationReplacement.vendorOrder.cancellationReplacementChoice = null;
                        await cancellationReplacement.vendorOrder.save({ session });
                    } else {
                        order.vendorOrders = vendorOrderIds;
                    }

                    await order.save({
                        session,
                    });

                    // Preserve existing promotion redemption behavior,
                    // but only after every booking validation and all
                    // booking records have been prepared successfully.
                    for (
                        const service
                        of validatedServices
                    ) {
                        if (
                            !service
                                .promotionSnapshot
                        ) {
                            continue;
                        }

                        await this.discountService
                            .redeemCoupon(
                                service.vendorId,
                                service
                                    .promotionSnapshot
                                    .promotionCode,
                                String(
                                    order.organizerId,
                                ),
                                String(
                                    order._id,
                                ),
                            );
                    }

                    savedOrder = order;
                    savedDeliveryServices = validatedServices;
                    savedVendorOrderIds = vendorOrderIds;
                },
            );
        } catch (error: any) {
            // Unique organizerId+eventId index is the final
            // race-proof idempotency backstop.
            if (error?.code === 11000) {
                throw new ConflictException({ code: 'EVENT_ALREADY_BOOKED', message: 'This event has already been booked' });
            }

            throw error;
        }

        if (replacementRequest && savedOrder) {
            await this.attachReplacementOrder(
                savedOrder,
                replacementRequest,
                organizerId,
            );
        }

        if (cancellationReplacement?.laterTimePending && savedOrder) {
            await this.notifyLaterTimeDecision(savedOrder, cancellationReplacement.vendorOrder, 'The client requested a replacement vendor. Your previous pending booking is no longer assigned to you.');
        }
        // Preserve the committed booking even if the chat transport is unavailable.
        if (savedOrder) {
            for (const [index, booking] of savedDeliveryServices.entries()) {
                await this.chatGateway?.sendBookingNotice(savedOrder, {
                    _id: savedVendorOrderIds[index],
                    currency,
                    vendorId: booking.vendorId,
                    serviceName: booking.serviceName,
                    quantity: booking.quantity,
                    capacityUnit: booking.capacityUnit,
                    pricingMethod: booking.pricingMethod,
                    personCount: booking.personCount,
                    groupSize: booking.groupSize,
                    bookingType: booking.bookingType,
                    bookingChatService: booking.bookingChatService,
                    bookingChatTimeZone: eventTimeZone,
                    eventStartDateTime: booking.startDateTime,
                    eventEndDateTime: booking.endDateTime,
                }, 'requested');
            }
        }
        // Notifications only after a successful transaction commit.
        try {
            for (
                const [index, service] of services.entries()
            ) {
                await this.sendPushNotification(
                    'Order',
                    deliveryDescription({...savedDeliveryServices[index], currency}) || 'A new order has been placed',
                    service.vendorId,
                    'CREATE_ORDER',
                );
            }
        } catch (error) {
            console.log(error);
        }

        return savedOrder!;
    } finally {
        await session.endSession();
    }
    }


    async requestLaterServiceTime(id: string, actor: CancellationActor, body: any) {
        // Authenticate before entering the write lock; recheck ownership inside it.
        await this.cancellationService.assertVendorBookingOwner(id, actor);
        const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
        if (!reason || reason.length > 500) throw new BadRequestException('Enter a reason of 1–500 characters.');
        const result = await withBookingPaymentLock(this.connection, this.vendorOrderModel, id, async session => {
            const booking = await this.cancellationService.assertVendorBookingOwner(id, actor, session);
            const order = await this.orderModel.findById(booking.orderId).session(session);
            if (!order || !order.eventStartDateTime || new Date(order.eventStartDateTime).getTime() <= Date.now() || ['completed', 'cancelled'].includes(order.status)) {
                throw new ConflictException('A later time can only be requested before the event starts.');
            }
            if (booking.status !== 'pending' || booking.replacementOutcome || ['PARTIALLY_PAID', 'PAID'].includes(booking.paymentStatus)) {
                throw new ConflictException('Only a pending unpaid booking can request a later service time.');
            }
            if (await this.connection.model(Payment.name).exists({ vendorOrderId: booking._id, status: { $in: ['PENDING', 'SUCCESS'] } }).session(session)) {
                throw new ConflictException('Resolve the existing payment before requesting a later time.');
            }
            if (booking.laterTimeRequest) return { booking, order, created: false };
            if (await this.rescheduleRequestModel.exists({ orderId: order._id, resolutionStatus: { $in: ['PENDING', 'REPLACEMENT_REQUIRED'] } }).session(session)) {
                throw new ConflictException('A schedule change is already awaiting a decision.');
            }
            const vendor = await this.userModel.findById(booking.vendorId).session(session).lean();
            if (this.getDownPaymentConfig(vendor)?.value === 0) throw new ConflictException('No advance payment is required. Please use the normal booking response.');
            const zone = await this.cityService.requireCityTimeZone(String(order.eventCityId));
            let blocked = false;
            try { snapshotDownPaymentWindow({ eventStartDateTime: booking.eventStartDateTime }, vendor?.availabilitySettings, new Date(), zone); }
            catch (error) { if (error instanceof ConflictException) blocked = true; else throw error; }
            if (!blocked) throw new ConflictException('There is still enough time to accept this booking normally.');
            let suggestedEventStart: Date | undefined;
            if (body.suggestedDate || body.suggestedTime) {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(body.suggestedDate || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.suggestedTime || '')) {
                    throw new BadRequestException('Provide both a valid suggested date (YYYY-MM-DD) and time (HH:mm).');
                }
                suggestedEventStart = eventLocalToUtc(body.suggestedDate, body.suggestedTime, zone);
                if (suggestedEventStart.getTime() <= Math.max(Date.now(), new Date(order.eventStartDateTime).getTime())) throw new BadRequestException('Suggest a time later than the current event.');
            }
            const originalEventStart = order.eventStartDateTime;
            const originalEventEnd = order.eventEndDateTime;
            const duration = originalEventStart && originalEventEnd
                ? new Date(originalEventEnd).getTime() - new Date(originalEventStart).getTime()
                : Number(order.eventDurationMinutes) * 60000;
            booking.laterTimeRequest = {
                status: 'PENDING', reason, requestedAt: new Date(), suggestedEventStart,
                originalEventStart, originalEventEnd,
                suggestedEventEnd: suggestedEventStart && duration > 0
                    ? new Date(suggestedEventStart.getTime() + duration) : undefined,
            };
            await booking.save({ session });
            return { booking, order, created: true };
        });
        if (result.created) await this.notifyLaterTimeDecision(result.order, result.booking, 'The vendor requested a later service time. Open your booking to review your available options.', 'Your later-time request was sent to the client. This booking remains pending until the client decides.');
        return result.booking.laterTimeRequest;
    }

    private async notifyLaterTimeDecision(order: any, booking: any, message: string, vendorMessage = message) {
        for (const [recipient, body] of [[String(order.organizerId), message], [String(booking.vendorId), vendorMessage]]) {
            try { await this.sendPushNotification('Booking time update', body, recipient, 'BOOKING_TIME_UPDATE'); }
            catch { try { await this.saveNotification(recipient, 'Booking time update', body, 'BOOKING_TIME_UPDATE'); } catch {} }
        }
    }

    private async cancellationReplacementContext(id: string, actor: CancellationActor, session?: ClientSession) {
        const { vendorOrder, order } = await this.cancellationService.assertClientBookingOwner(id, actor, session);
        const laterTimePending = vendorOrder.status === 'pending' && vendorOrder.laterTimeRequest?.status === 'PENDING' && !vendorOrder.replacementOutcome;
        if (laterTimePending && (['PARTIALLY_PAID', 'PAID'].includes(vendorOrder.paymentStatus) || await this.connection.model(Payment.name).exists({ vendorOrderId: vendorOrder._id, status: { $in: ['PENDING', 'SUCCESS'] } }).session(session ?? null))) throw new ConflictException('This booking has a payment that must be resolved first.');
        if (!laterTimePending && (vendorOrder.status !== 'cancelled_by_vendor' || vendorOrder.cancelledBy !== 'vendor')) {
            throw new ConflictException('Only a vendor-cancelled booking can be replaced this way.');
        }
        const start = new Date(order.eventStartDateTime as any).getTime();
        if (!Number.isFinite(start) || start <= Date.now() || ['completed', 'cancelled'].includes(order.status)) {
            throw new ConflictException('Replacement is available only before the event starts.');
        }
        if (await this.rescheduleRequestModel.exists({ orderId: order._id, resolutionStatus: { $in: ['PENDING', 'REPLACEMENT_REQUIRED'] } }).session(session ?? null)) {
            throw new ConflictException('Resolve the existing schedule change before replacing this vendor.');
        }
        if (await this.vendorOrderModel.exists({ orderId: order._id, replacesVendorOrderId: vendorOrder._id, status: 'cancelled_by_vendor' }).session(session ?? null)) {
            throw new ConflictException('Use the latest cancelled replacement booking to find another vendor.');
        }
        const active = await this.vendorOrderModel.find({ orderId: order._id,
            status: { $in: ['pending', 'accepted', 'completed'] }, paymentStatus: { $nin: ['EXPIRED', 'PAYMENT_EXPIRED'] },
            replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' } }).session(session ?? null);
        if (active.some(booking => String(booking.replacesVendorOrderId || '') === String(vendorOrder._id))) {
            throw new ConflictException('A replacement request already exists for this booking.');
        }
        const vendor = await this.userModel.findById(vendorOrder.vendorId).select('buisnessCategory').session(session ?? null);
        if (!vendor?.buisnessCategory) throw new ConflictException('The cancelled vendor category is unavailable.');
        return { vendorOrder, order, categoryId: String(vendor.buisnessCategory), active: active.filter(booking => String(booking._id) !== String(vendorOrder._id)), laterTimePending };
    }

    async getCancellationReplacementContext(id: string, actor: CancellationActor) {
        const context = await this.cancellationReplacementContext(id, actor);
        const category = await this.categoryModel.findById(context.categoryId).select('name');
        const timeZone = await this.cityService.requireCityTimeZone(String(context.order.eventCityId));
        const eventDate = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(context.order.eventStartDateTime!));
        const excluded = [String(context.vendorOrder.vendorId), ...context.active.map(booking => String(booking.vendorId))];
        const candidates = await this.userModel.find({ role: 'Vendor', buisnessCategory: new Types.ObjectId(context.categoryId), serviceLocationCityIds: context.order.eventCityId, _id: { $nin: excluded.map(id => new Types.ObjectId(id)) } });
        const checks = await Promise.all(candidates.map(async (vendor: any) => {
            if (!await this.featureAccessService.hasActiveSubscription(String(vendor._id))) return false;
            for (const pkg of vendor.packages || []) {
                if (pkg.isActive === false) continue;
                const result = await this.availabilityService.checkVendorAvailability(String(vendor._id), new Date(context.order.eventStartDateTime!), new Date(context.order.eventEndDateTime || new Date(context.order.eventStartDateTime!).getTime() + Number(context.order.eventDurationMinutes || 60) * 60000), String(pkg._id), undefined, undefined, true, timeZone);
                if (result.available) return true;
            }
            return false;
        }));
        return { canReplace: checks.some(Boolean), categoryId: context.categoryId, categoryName: category?.name || 'Vendor',
            excludedVendorIds: [String(context.vendorOrder.vendorId), ...context.active.map(booking => String(booking.vendorId))],
            eventDetails: { eventId: String(context.order.eventId || context.order._id), eventName: context.order.eventName,
                eventType: context.order.eventType, eventDate, startTime: context.order.eventTime,
                durationMinutes: context.order.eventDurationMinutes, guests: context.order.guests,
                eventCityId: String(context.order.eventCityId), eventAddress: context.order.eventAddress,
                selectedCategoryIds: [context.categoryId], selectedServices: [category?.name || 'Vendor'],
                replacementVendorOrderId: String(context.vendorOrder._id) }, orderId: String(context.order._id) };
    }

    async continueWithoutCancelledVendor(id: string, actor: CancellationActor) {
        const initial = await this.cancellationService.assertClientBookingOwner(id, actor);
        if (initial.vendorOrder.laterTimeRequest && initial.vendorOrder.status !== 'cancelled_by_vendor') {
            const result = await withBookingPaymentLock(this.connection, this.vendorOrderModel, id, async session => {
                const owned = await this.cancellationService.assertClientBookingOwner(id, actor, session);
                if (owned.vendorOrder.laterTimeRequest?.status === 'CONTINUE_WITHOUT') return null;
                const context = await this.cancellationReplacementContext(id, actor, session);
                if (!context.laterTimePending) throw new ConflictException('This request has already been resolved.');
                const booking = context.vendorOrder;
                booking.status = 'rejected';
                booking.replacementOutcome = 'NO_LONGER_ASSIGNED';
                booking.replacementFinalizedAt = new Date();
                booking.laterTimeRequest!.status = 'CONTINUE_WITHOUT';
                booking.laterTimeRequest!.resolvedAt = booking.replacementFinalizedAt;
                booking.cancellationReplacementChoice = 'CONTINUE_WITHOUT';
                await booking.save({ session });
                context.order.totalAmount = context.active.reduce((sum, b) => sum + Number(b.originalAmount ?? b.price ?? 0), 0);
                context.order.discount = context.active.reduce((sum, b) => sum + Number(b.discountAmount ?? 0), 0);
                context.order.finalAmount = context.active.reduce((sum, b) => sum + Number(b.finalAmount ?? b.price ?? 0), 0);
                await context.order.save({ session });
                return context;
            });
            if (result) await this.notifyLaterTimeDecision(result.order, result.vendorOrder, 'The client chose to continue without this vendor. Other vendor bookings remain unchanged.');
            return { ok: true };
        }
        const context = await this.cancellationReplacementContext(id, actor);
        context.vendorOrder.cancellationReplacementChoice = 'CONTINUE_WITHOUT';
        await context.vendorOrder.save();
        return { ok: true };
    }

    private async attachReplacementOrder(
        temporaryOrder: any,
        replacementRequest: any,
        organizerId: string,
    ) {
        const replacementVendorOrders: any[] = await this.vendorOrderModel.find({
            orderId: temporaryOrder._id,
            replacementRescheduleRequestId: replacementRequest._id,
        });

        if (replacementVendorOrders.length !== 1) {
            throw new ConflictException('Replacement checkout must contain exactly one vendor booking');
        }

        const replacementVendorOrder = replacementVendorOrders[0];
        const session = await this.connection.startSession();
        try {
            await session.withTransaction(async () => {
                const originalOrder: any = await this.orderModel
                    .findById(replacementRequest.orderId)
                    .session(session);
                if (!originalOrder || String(originalOrder.organizerId) !== String(organizerId)) {
                    throw new NotFoundException('Original booking not found');
                }

                const currentRequest: any = await this.rescheduleRequestModel
                    .findById(replacementRequest._id)
                    .session(session);
                if (
                    !currentRequest ||
                    currentRequest.resolutionStatus !== 'REPLACEMENT_REQUIRED' ||
                    !['REJECTED', 'EXPIRED', 'CANCELLED_BY_VENDOR'].includes(String(currentRequest.status))
                ) {
                    throw new ConflictException('This replacement is no longer required');
                }

                const oldVendorOrder: any = await this.vendorOrderModel
                    .findById(currentRequest.vendorOrderId)
                    .session(session);

                replacementVendorOrder.orderId = originalOrder._id;
                await replacementVendorOrder.save({ session });

                originalOrder.vendorOrders = (originalOrder.vendorOrders || [])
                    .filter((id: any) => String(id) !== String(currentRequest.vendorOrderId));
                originalOrder.vendorOrders.push(replacementVendorOrder._id);

                const oldAmount = Number(oldVendorOrder?.finalAmount ?? oldVendorOrder?.price ?? 0);
                const oldOriginalAmount = Number(oldVendorOrder?.originalAmount ?? oldVendorOrder?.price ?? 0);
                const oldDiscount = Number(oldVendorOrder?.discountAmount ?? 0);
                originalOrder.totalAmount =
                    Number(originalOrder.totalAmount || 0) - oldOriginalAmount + Number(replacementVendorOrder.originalAmount ?? replacementVendorOrder.price ?? 0);
                originalOrder.discount =
                    Number(originalOrder.discount || 0) - oldDiscount + Number(replacementVendorOrder.discountAmount ?? 0);
                originalOrder.finalAmount =
                    Number(originalOrder.finalAmount || 0) - oldAmount + Number(replacementVendorOrder.finalAmount ?? replacementVendorOrder.price ?? 0);
                await originalOrder.save({ session });

                currentRequest.vendorOrderId = replacementVendorOrder._id;
                currentRequest.vendorId = replacementVendorOrder.vendorId;
                currentRequest.bookingType = currentRequest.bookingType || null;
                currentRequest.status = 'CHANGE_REQUESTED';
                currentRequest.respondedAt = null;
                currentRequest.responseMessage = null;
                currentRequest.availabilityPrecheckPassed = true;
                currentRequest.availabilityPrecheckReason = null;
                await currentRequest.save({ session });

                if (oldVendorOrder) {
                    // Keep the old vendor's booking record for history/audit.
                    // A vendor who already cancelled remains cancelled; only a
                    // vendor replaced for schedule unavailability becomes
                    // "No Longer Assigned".
                    if (String(oldVendorOrder.status) !== 'cancelled_by_vendor') {
                        oldVendorOrder.status = 'rejected';
                        oldVendorOrder.replacementOutcome = 'NO_LONGER_ASSIGNED';
                        oldVendorOrder.replacementFinalizedAt = new Date();
                    }
                    await oldVendorOrder.save({ session });
                }

                await this.orderModel.deleteOne({ _id: temporaryOrder._id }, { session });
            });
        } finally {
            await session.endSession();
        }
    }


    private async getFullyPaidVendorOrderIds(vendorId: Types.ObjectId): Promise<Types.ObjectId[]> {
        const orders = await this.vendorOrderModel.aggregate<{ _id: Types.ObjectId }>([
            { $match: { vendorId, replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' } } },
            { $group: {
                _id: '$orderId',
                fullyPaid: { $min: { $cond: [{ $and: [
                    { $eq: ['$status', 'completed'] },
                    { $eq: ['$paymentStatus', 'PAID'] },
                    { $eq: ['$remainingAmount', 0] },
                ] }, 1, 0] } },
            } },
            { $match: { _id: { $ne: null }, fullyPaid: 1 } },
        ]);
        return orders.map(order => order._id);
    }

   async getOrders(
    type: string,
    userId: string,
    status?: string,
    limit = 10,
    skip = 0,
): Promise<any[]> {
    const userIdObj = new Types.ObjectId(userId);

    const query: any = {
        ...(status && { status }),
    };

    if (type === 'Vendor' && status === 'fully_paid') {
        delete query.status;
        query._id = { $in: await this.getFullyPaidVendorOrderIds(userIdObj) };
    } else if (type === 'Vendor') {
        const vendorOrders = await this.vendorOrderModel.find({
            vendorId: userIdObj,
        });

        const vendorOrderIds = vendorOrders.map(order => order._id);
        const vendorOrderParentIds = vendorOrders
            .map((order: any) => order.orderId)
            .filter(Boolean);

        // Include historical vendor assignments even after a replacement
        // removes that VendorOrder from the active order.vendorOrders array.
        query.$or = [
            { vendorOrders: { $in: vendorOrderIds } },
            { _id: { $in: vendorOrderParentIds } },
        ];
    } else if (type === 'Organizer') {
        query.organizerId = userIdObj;
    }

    console.log('Final query:', query);

    const orders = await this.orderModel
        .find(query)
        .sort({ createdAt: -1 })
        .skip(Number(skip))
        .limit(Number(limit))
        .populate({
    path: 'organizerId',
    select: 'name email phone_number contactDetails profileImage',
})
.populate({
    path: 'eventCityId',
    select: 'name timeZone',
})
.populate({
    path: 'selectedCategoryIds',
    select: 'name normalizedName',
})
.populate({
    path: 'vendorOrders',
    populate: {
        path: 'vendorId',
        model: 'User',
        select: `
            name
            email
            phone_number
            businessAddress
            contactDetails
            buisnessCategory
            serviceLocationCityIds
            businessCityId
            packages
            availabilitySettings
            photographerBusinessDetails.downPayment
            photographerBusinessDetails.downPaymentType
            cateringBusinessDetails.downPayment
            cateringBusinessDetails.downPaymentType
            venueBusinessDetails.downPayment
            venueBusinessDetails.downPaymentType
            salonBusinessDetails.downPayment
            salonBusinessDetails.downPaymentType
            cakeBusinessDetails.downPayment
            cakeBusinessDetails.downPaymentType
            mehndiBusinessDetails.downPayment
            mehndiBusinessDetails.downPaymentType
            soundBusinessDetails.downPayment
            soundBusinessDetails.downPaymentType
            genericBusinessDetails.downPayment
            genericBusinessDetails.downPaymentType
            genericBusinessDetails.currency
        `,
        populate: [
            {
                path: 'buisnessCategory',
                model: 'Category',
                select: 'name normalizedName',
            },
            {
                path: 'serviceLocationCityIds',
                model: 'City',
                select: 'name',
            },
            {
                path: 'businessCityId',
                model: 'City',
                select: 'name',
            },
        ],
    },
})
.lean()
.exec();

    const visibleBookings = orders.flatMap((order:any) => order.vendorOrders || []);
    if (visibleBookings.length) {
        const pending = await this.connection.model(Payment.name).find({vendorOrderId:{$in:visibleBookings.map((v:any)=>v._id)},type:'DOWN_PAYMENT',status:'PENDING'}).lean();
        const pendingIds = new Set(pending.map((p:any)=>String(p.vendorOrderId)));
        for (const order of orders as any[]) for (const booking of order.vendorOrders || []) {
            booking.laterTimeRequestAvailable = this.canRequestLaterTime(booking, order, pendingIds.has(String(booking._id)));
            if (!['PAYMENT_REQUIRED','PAYMENT_FAILED'].includes(booking.paymentStatus)) continue;
            applyLegacyPaymentWindow(booking,booking.vendorId?.availabilitySettings,order.eventCityId?.timeZone || 'UTC');
            booking.paymentDeadline=effectiveDownPaymentDeadline(booking);
            booking.paymentVerificationOverdue=paymentVerificationOverdue(booking,pendingIds.has(String(booking._id))?{type:'DOWN_PAYMENT'}:null);
        }
    }

       if (type === 'Vendor') {
    const historicalVendorOrders: any[] = await this.vendorOrderModel
        .find({
            vendorId: userIdObj,
            replacementOutcome: 'NO_LONGER_ASSIGNED',
            orderId: { $in: orders.map((order: any) => order._id) },
        })
        .populate({
            path: 'vendorId',
            model: 'User',
            select: 'name email phone_number contactDetails',
        })
        .lean();

    const historicalByOrder = new Map<string, any[]>();
    for (const vendorOrder of historicalVendorOrders) {
        const key = String(vendorOrder.orderId);
        historicalByOrder.set(key, [
            ...(historicalByOrder.get(key) || []),
            vendorOrder,
        ]);
    }

    return orders.map((order: any) => {
        const visibleVendorOrders = [
            ...(order.vendorOrders || []),
            ...(historicalByOrder.get(String(order._id)) || []),
        ];

        order.vendorOrders = visibleVendorOrders
            .filter((vo: any, index: number, all: any[]) => {
                const vendorIdOnItem =
                    vo.vendorId?._id ?? vo.vendorId;

                return (
                    vendorIdOnItem?.toString() === userId &&
                    all.findIndex((candidate: any) => String(candidate._id) === String(vo._id)) === index
                );
            })
            .map((vo: any) => {
                const bookingAmount =
                    vo.finalAmount ?? vo.price;

                return {
                    ...vo,

                    // IMPORTANT:
                    // Use frozen booking snapshot only.
                    // Do not recalculate from vendor's current settings.
                    downPaymentType:
                        vo.downPaymentType ?? null,

                    downPaymentPercentage:
                        vo.downPaymentPercentage ?? null,

                    downPaymentAmount:
                        vo.downPaymentAmount ?? null,

                    remainingAmount:
                        vo.remainingAmount ??
                        Math.max(
                            bookingAmount -
                                Number(
                                    vo.downPaymentAmount ?? 0,
                                ),
                            0,
                        ),
                };
            });

        return order;
    });
}

    return orders;
}


async getOrderStats(type: string, userId: string) {
  console.log('📊 getOrderStats request:', { type, userId });

  if (!userId || !Types.ObjectId.isValid(userId)) {
    throw new BadRequestException(`Invalid userId: ${userId}`);
  }

  if (type !== 'Vendor' && type !== 'Organizer') {
    throw new BadRequestException(`Invalid type: ${type}`);
  }

  const userIdObj = new Types.ObjectId(userId);

  if (type === 'Vendor') {
    const [bookings, fullyPaidOrderIds] = await Promise.all([
      this.vendorOrderModel.find({ vendorId: userIdObj })
        .select('_id orderId status paymentStatus replacementOutcome').lean(),
      this.getFullyPaidVendorOrderIds(userIdObj),
    ]);
    const bookingIds = bookings.map(booking => booking._id);
    const parentIds = bookings.flatMap(booking => booking.orderId ? [booking.orderId] : []);
    const orders = await this.orderModel.find({
      $or: [{ vendorOrders: { $in: bookingIds } }, { _id: { $in: parentIds } }],
    }).select('_id status vendorOrders').lean();

    const byBookingId = new Map(bookings.map(booking => [String(booking._id), booking]));
    const historicalByOrder = new Map<string, typeof bookings>();
    for (const booking of bookings) {
      if (!booking.orderId || booking.replacementOutcome !== 'NO_LONGER_ASSIGNED') continue;
      const key = String(booking.orderId);
      const historical = historicalByOrder.get(key) ?? [];
      historical.push(booking);
      historicalByOrder.set(key, historical);
    }

    const counts = {
      totalOrders: orders.length, pending: 0, processing: 0, confirmed: 0, completed: 0,
      cancelled: 0, paymentExpired: 0, noLongerAssigned: 0, requestExpired: 0,
      fullyPaid: fullyPaidOrderIds.length,
    };

    // Match Order Summary: classify each parent order from this vendor's visible packages.
    for (const order of orders) {
      const current = (order.vendorOrders ?? []).flatMap(id => {
        const booking = byBookingId.get(String(id));
        return booking ? [booking] : [];
      });
      const visible = [...current, ...(historicalByOrder.get(String(order._id)) ?? [])];
      const payment = (booking: (typeof bookings)[number]) => String(booking.paymentStatus ?? '').toUpperCase();
      if (visible.length && visible.every(booking => payment(booking) === 'PAYMENT_EXPIRED')) {
        counts.paymentExpired++;
      } else if (visible.length && visible.every(booking => booking.status === 'expired' || ['EXPIRED', 'PAYMENT_EXPIRED'].includes(payment(booking)))) {
        counts.requestExpired++;
      } else if (visible.length && visible.every(booking => booking.replacementOutcome === 'NO_LONGER_ASSIGNED')) {
        counts.noLongerAssigned++;
      } else if (visible.length && visible.every(booking => booking.status === 'completed' && booking.replacementOutcome !== 'NO_LONGER_ASSIGNED')) {
        counts.completed++;
      } else if (visible.length && visible.every(booking => ['cancelled', 'cancelled_by_vendor'].includes(booking.status) && booking.replacementOutcome !== 'NO_LONGER_ASSIGNED')) {
        counts.cancelled++;
      } else if (visible.length) {
        const accepted = visible.filter(booking => booking.status === 'accepted' && booking.replacementOutcome !== 'NO_LONGER_ASSIGNED');
        if (accepted.some(booking => ['PARTIALLY_PAID', 'PAID'].includes(payment(booking)))) counts.confirmed++;
        else if (accepted.length) counts.processing++;
        else counts.pending++;
      } else {
        switch (order.status) {
          case 'pending': counts.pending++; break;
          case 'confirmed': counts.confirmed++; break;
          case 'completed': counts.completed++; break;
          case 'cancelled': counts.cancelled++; break;
        }
      }
    }
    return counts;
  }

  const query = {
    organizerId: userIdObj,
  };

  const [
    totalOrders,
    pending,
    processing,
    completed,
    cancelled,
  ] = await Promise.all([
    this.orderModel.countDocuments(query),
    this.orderModel.countDocuments({
      ...query,
      status: 'pending',
    }),
    this.orderModel.countDocuments({
      ...query,
      status: 'confirmed',
    }),
    this.orderModel.countDocuments({
      ...query,
      status: 'completed',
    }),
    this.orderModel.countDocuments({
      ...query,
      status: 'cancelled',
    }),
  ]);

  console.log('📊 Organizer order stats:', {
    totalOrders,
    pending,
    processing,
    completed,
    cancelled,
  });

  return {
    totalOrders,
    pending,
    processing,
    completed,
    cancelled,
  };
}


    // Update the status of an order to "completed"
    async completeOrder(orderId: string): Promise<Order> {
        const order = await this.orderModel.findById(orderId);

        if (!order) {
            throw new NotFoundException(`Order with ID ${orderId} not found`);
        }

        order.status = 'completed';
        return order.save();
    }

    // Legacy event-wide mutations must never overwrite independent vendor bookings.
    // Parent status is maintained by the individual booking workflows.
    async updateStatus(_orderId: string, _dto: UpdateOrderStatusDto) {
        throw new ConflictException(
            'Update an individual vendor booking through its status or cancellation review. Event-wide status updates are unavailable.',
        );
    }

    async assertVendorBookingOwner(vendorOrderId: string, actor: CancellationActor) {
        return this.cancellationService.assertVendorBookingOwner(vendorOrderId, actor);
    }

    async updateVendorOrderStatus(
    vendorOrderId: string,
    status: 'pending' | 'confirmed' | 'completed' | 'cancelled',
) {
    const statusMap: Record<
        'pending' | 'confirmed' | 'completed' | 'cancelled',
        'pending' | 'accepted' | 'completed' | 'cancelled'
    > = {
        pending: 'pending',
        confirmed: 'accepted',
        completed: 'completed',
        cancelled: 'cancelled',
    };

    const mappedStatus = statusMap[status];

    const existingVendorOrder: any = await this.vendorOrderModel.findById(vendorOrderId).lean();
    if (!existingVendorOrder) {
        throw new NotFoundException('Vendor order not found');
    }
    if (existingVendorOrder.replacementOutcome === 'NO_LONGER_ASSIGNED') {
        throw new ConflictException('This booking is no longer assigned to you and can’t be updated.');
    }

    if (
        ['cancelled', 'cancelled_by_vendor'].includes(String(existingVendorOrder.status)) &&
        status !== 'cancelled'
    ) {
        throw new ConflictException('Cancelled bookings can’t be updated.');
    }

    // IMPORTANT: accepting a vendor booking must go through the same
    // acceptance flow that snapshots the down-payment configuration and
    // changes paymentStatus from UNPAID to PAYMENT_REQUIRED.  Previously
    // this generic status endpoint changed only VendorOrder.status, which
    // left newly accepted bookings stuck at UNPAID and hid the Pay button.
    if (status === 'confirmed') {
        return this.updateVendorResponse(
            vendorOrderId,
            'accepted',
        );
    }

    if (status === 'cancelled') {
        throw new ConflictException('Vendor bookings must use the dedicated cancellation review.');
    }

    const vendorOrder = mappedStatus === 'completed'
        ? await this.completeVendorOrder(vendorOrderId)
        : await this.vendorOrderModel.findByIdAndUpdate(
        vendorOrderId,
        { status: mappedStatus },
        { new: true },
    );

    if (!vendorOrder) {
        throw new NotFoundException('Vendor order not found');
    }

        // Phase 8: if vendor order is completed and fully paid,
    // automatically create the payout ledger entry.
    if (mappedStatus === 'completed') {
        try {
            if (vendorOrder.paymentStatus === 'PAID') {
                await this.payoutService.createPayoutIfEligible(
                    vendorOrderId,
                );
            }
        } catch (error) {
            console.log(
                'Payout not created yet:',
                error instanceof Error ? error.message : error,
            );
        }
    }

    // Find the parent Order
    const order = await this.orderModel.findOne({
        vendorOrders: vendorOrder._id,
    });

    if (order) {
        // Get all vendor orders belonging to this parent order
        const siblings = await this.vendorOrderModel.find({
            _id: { $in: order.vendorOrders },
        });

        const allCompleted =
            siblings.length > 0 &&
            siblings.every((vendor) => vendor.status === 'completed');

        const anyActive = siblings.some(
            (vendor) =>
                vendor.status === 'accepted' ||
                vendor.status === 'completed',
        );

        const newOrderStatus = allCompleted
            ? 'completed'
            : anyActive
                ? 'confirmed'
                : order.status;

        // Only update parent Order if its overall status actually changed
        if (newOrderStatus !== order.status) {
            await this.orderModel.findByIdAndUpdate(
                order._id,
                { status: newOrderStatus },
            );
        }
    }

    return vendorOrder;
}

    private async assertVendorPackageSlot(booking: VendorOrder, start: Date, end: Date, zone: string, session: ClientSession, existingBooking = true) {
        const availability = await this.availabilityService.checkVendorAvailability(
            String(booking.vendorId), start, end, undefined, session, String(booking._id),
            false, zone, undefined, undefined, { existingBooking },
        );
        if (!availability.available) throw new ConflictException(availability.reason || 'The service slot is unavailable.');
        const vendor = await this.userModel.findById(booking.vendorId).select('packages').session(session).lean();
        const pkg = vendor?.packages?.find(pkg => String((pkg as any)._id) === String(booking.packageId));
        await this.assertPackageResourceBudget({
            vendorId: String(booking.vendorId), packageId: String(booking.packageId),
            start, end, session, excludeOrderIds: [booking._id],
            requestedUnits: Number(booking.resourceUnits ?? booking.quantity ?? 1),
            maxParallelUnits: pkg?.availableParallelUnits,
        });
    }

    private async withVendorScheduleGroup<T>(anchor: VendorOrder, run: (session: ClientSession) => Promise<T>) {
        const session = await this.connection.startSession();
        try {
            let result!: T;
            await session.withTransaction(async () => {
                await this.userModel.updateOne({ _id: anchor.vendorId }, { $inc: { bookingConcurrencyVersion: 1 } }, { session });
                result = await run(session);
            });
            return result;
        } finally {
            await session.endSession();
        }
    }

    private async pendingProposalBookings(anchor: VendorOrder, session: ClientSession) {
        const bookings = await this.vendorOrderModel.find({
            orderId: anchor.orderId, vendorId: anchor.vendorId, status: 'pending', paymentStatus: 'UNPAID',
            replacementOutcome: { $in: [null, ''] }, replacementRescheduleRequestId: null,
            'laterTimeRequest.status': { $ne: 'PENDING' },
            eventStartDateTime: { $gt: new Date() },
        }).sort({ _id: 1 }).session(session);
        const payments = await this.connection.model(Payment.name).distinct('vendorOrderId', {
            vendorOrderId: { $in: bookings.map(booking => booking._id) }, status: { $in: ['PENDING', 'SUCCESS'] },
        }).session(session);
        const paidIds = new Set(payments.map(String));
        return bookings.filter(booking => !paidIds.has(String(booking._id)));
    }

    private async assertNoEventReschedule(orderId: unknown, session: ClientSession) {
        if (await this.rescheduleRequestModel.exists({
            orderId, resolutionStatus: { $in: ['PENDING', 'REPLACEMENT_REQUIRED'] },
        }).session(session)) {
            throw new ConflictException('Resolve the existing event date/time change first.');
        }
    }

    async proposeVendorSchedule(id: string, actor: CancellationActor, body: any) {
        const anchor = await this.assertVendorBookingOwner(id, actor);
        const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
        if (!reason || reason.length > 500 || !/^\d{4}-\d{2}-\d{2}$/.test(body?.date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body?.time || '')) {
            throw new BadRequestException('Enter a reason and a valid date and time.');
        }
        const result = await this.withVendorScheduleGroup(anchor, async session => {
            const order = await this.orderModel.findById(anchor.orderId).session(session);
            if (!order || ['completed', 'cancelled'].includes(order.status)) throw new ConflictException('This order is closed.');
            await this.assertNoEventReschedule(order._id, session);
            if (await this.vendorOrderModel.exists({ orderId: anchor.orderId, vendorId: anchor.vendorId, 'vendorScheduleProposal.status': 'PENDING' }).session(session)) {
                throw new ConflictException('This vendor already has a date/time request awaiting the client.');
            }
            const zone = await this.cityService.requireCityTimeZone(String(order.eventCityId));
            const bookings = await this.pendingProposalBookings(anchor, session);
            if (!bookings.length) throw new ConflictException('There are no eligible pending packages.');
            const startsAt = Math.min(...bookings.map(booking => new Date(booking.eventStartDateTime as any).getTime()));
            const shift = eventLocalToUtc(body.date, body.time, zone).getTime() - startsAt;
            if (!Number.isFinite(shift) || !shift || startsAt + shift <= Date.now()) throw new BadRequestException('Choose a different future date and time.');
            const slots = bookings.map(booking => {
                const currentStart = new Date(booking.eventStartDateTime as any);
                const currentEnd = new Date(booking.eventEndDateTime as any);
                if (!booking.eventEndDateTime || !(currentEnd > currentStart)) throw new ConflictException(`${booking.serviceName}: the original slot is invalid.`);
                return { bookingId: booking._id, name: booking.serviceName, currentStart, currentEnd,
                    proposedStart: new Date(currentStart.getTime() + shift), proposedEnd: new Date(currentEnd.getTime() + shift) };
            });
            if (!body.slots) return { slots };
            if (!Array.isArray(body.slots) || body.slots.length !== slots.length || slots.some((slot, index) => {
                const preview = body.slots[index];
                return String(slot.bookingId) !== preview?.bookingId ||
                    slot.currentStart.toISOString() !== preview.currentStart || slot.currentEnd.toISOString() !== preview.currentEnd ||
                    slot.proposedStart.toISOString() !== preview.proposedStart || slot.proposedEnd.toISOString() !== preview.proposedEnd;
            })) throw new ConflictException('The packages or their slots changed. Preview the request again.');
            const proposal = { id: String(new Types.ObjectId()), status: 'PENDING', reason, requestedAt: new Date(), slots };
            await this.vendorOrderModel.updateMany(
                { _id: { $in: bookings.map(booking => booking._id) } },
                { $inc: { __v: 1 } },
                { session },
            );
            const previous = bookings[0].vendorScheduleProposal;
            await this.vendorOrderModel.updateOne(
                { _id: bookings[0]._id },
                {
                    $set: { vendorScheduleProposal: proposal },
                    ...(previous ? { $push: { vendorScheduleProposalHistory: previous } } : {}),
                },
                { session },
            );
            return { order, proposal, slots };
        });
        if (result?.proposal) await this.notifyLaterTimeDecision(result.order, anchor, 'Your vendor proposed a new date/time for their packages. Open My Events to review it.', 'Your date/time request was sent to the client.');
        return result?.proposal ?? { slots: result?.slots };
    }

    async respondToVendorSchedule(id: string, actor: CancellationActor, proposalId: string, accept: boolean) {
        if (typeof accept !== 'boolean' || !Types.ObjectId.isValid(proposalId)) throw new BadRequestException('Choose a valid request and response.');
        const { vendorOrder: anchor } = await this.cancellationService.assertClientBookingOwner(id, actor);
        const result = await this.withVendorScheduleGroup(anchor, async session => {
            const { vendorOrder, order } = await this.cancellationService.assertClientBookingOwner(id, actor, session);
            const proposal = vendorOrder.vendorScheduleProposal;
            if (!proposal || proposal.id !== proposalId) throw new NotFoundException('Date/time request not found.');
            if (proposal.status !== 'PENDING') return { status: proposal.status };
            if (accept) {
                if (['completed', 'cancelled'].includes(order.status)) throw new ConflictException('This order is closed.');
                await this.assertNoEventReschedule(order._id, session);
                const bookings = await this.pendingProposalBookings(anchor, session);
                if (bookings.length !== proposal.slots.length) throw new ConflictException('The eligible packages changed. Decline this request and ask for an updated one.');
                const zone = await this.cityService.requireCityTimeZone(String(order.eventCityId));
                for (const slot of proposal.slots) {
                    const booking = bookings.find(item => String(item._id) === String(slot.bookingId));
                    if (!booking || new Date(booking.eventStartDateTime as any).getTime() !== slot.currentStart.getTime() ||
                        new Date(booking.eventEndDateTime as any).getTime() !== slot.currentEnd.getTime()) {
                        throw new ConflictException(`${slot.name}: the booking changed. Decline this request and ask for an updated one.`);
                    }
                    await this.vendorOrderModel.updateOne({ _id: booking._id }, {
                        $set: { eventStartDateTime: slot.proposedStart, eventEndDateTime: slot.proposedEnd },
                        $inc: { __v: 1 },
                    }, { session });
                }
                for (const slot of proposal.slots) {
                    const booking = bookings.find(item => String(item._id) === String(slot.bookingId))!;
                    try {
                        await this.assertVendorPackageSlot(booking, slot.proposedStart, slot.proposedEnd, zone, session, false);
                    } catch (error) {
                        if (error instanceof ConflictException || error instanceof BadRequestException) throw new ConflictException(`${slot.name}: ${error.message}`);
                        throw error;
                    }
                }
            }
            await this.vendorOrderModel.updateOne({ _id: vendorOrder._id }, { $set: {
                'vendorScheduleProposal.status': accept ? 'ACCEPTED' : 'DECLINED',
                'vendorScheduleProposal.resolvedAt': new Date(),
            } }, { session });
            return { order, status: accept ? 'ACCEPTED' : 'DECLINED' };
        });
        if (result.order) await this.notifyLaterTimeDecision(result.order, anchor, accept ? 'The proposed vendor package times were updated.' : 'The client declined the proposed vendor package times.');
        return { status: result.status };
    }

    async acceptPendingVendorPackages(anchorId: string, actor: CancellationActor, bookingIds: string[]) {
        const anchor = await this.assertVendorBookingOwner(anchorId, actor);
        if (!Array.isArray(bookingIds) || !bookingIds.length || bookingIds.some(id => typeof id !== 'string' || !Types.ObjectId.isValid(id))) {
            throw new BadRequestException('Select the pending packages to accept.');
        }
        const expectedIds = [...new Set(bookingIds)].sort();
        const accepted = await this.withVendorScheduleGroup(anchor, async session => {
            const pending = await this.vendorOrderModel.find({
                orderId: anchor.orderId,
                vendorId: anchor.vendorId,
                status: 'pending',
                replacementOutcome: { $ne: 'NO_LONGER_ASSIGNED' },
            }).session(session);
            if (pending.map(booking => String(booking._id)).sort().join(',') !== expectedIds.join(',')) {
                throw new ConflictException('The pending packages changed. Refresh the order before accepting.');
            }
            const order = await this.orderModel.findById(anchor.orderId).session(session);
            if (!order) throw new NotFoundException('Order not found.');
            const zone = order.eventCityId ? await this.cityService.requireCityTimeZone(String(order.eventCityId)) : 'UTC';
            for (const booking of pending) {
                try {
                    if (booking.replacementRescheduleRequestId) throw new ConflictException('Respond to the linked schedule request first.');
                    const start = new Date(booking.eventStartDateTime as any);
                    const end = new Date(booking.eventEndDateTime as any);
                    await this.assertVendorPackageSlot(booking, start, end, zone, session);
                    await this.updateVendorResponse(String(booking._id), 'accepted', undefined, session);
                } catch (error) {
                    if (error instanceof ConflictException || error instanceof BadRequestException) {
                        throw new ConflictException(`${booking.serviceName}: ${error.message}`);
                    }
                    throw error;
                }
            }
            return pending.map(booking => String(booking._id));
        });
        const order = await this.orderModel.findById(anchor.orderId);
        if (order) {
            try {
                await this.sendPushNotification('Booking request accepted', 'The vendor accepted all pending packages in your request.', String(order.organizerId), 'VENDOR_RESPONSE');
                const confirmed = await this.vendorOrderModel.find({ _id: { $in: accepted }, downPaymentAmount: 0 });
                for (const booking of confirmed) {
                    if (booking.bookingChatTimeZone && booking.confirmationTime) await this.chatGateway?.sendBookingNotice(order, booking, 'confirmed');
                }
            } catch (error) {
                console.log(error);
            }
        }
        return { accepted };
    }

    // Update vendor order status (accepted/rejected)
    async updateVendorResponse(vendorOrderId: string, status: 'accepted' | 'rejected', message?: string, session?: ClientSession) {
        const inTransaction = <T>(query: T): T => session ? (query as T & { session(value: ClientSession): T }).session(session) : query;
        const vendorOrder = await inTransaction(this.vendorOrderModel.findById(vendorOrderId));

        if (!vendorOrder) {
            throw new NotFoundException(`Vendor Order with ID ${vendorOrderId} not found`);
        }

        if (['cancelled', 'cancelled_by_vendor'].includes(vendorOrder.status)) {
            throw new ConflictException('Cancelled bookings cannot be accepted or rejected again.');
        }

        if (vendorOrder.replacementOutcome === 'NO_LONGER_ASSIGNED') {
            throw new ConflictException('This booking is no longer assigned to you and can’t be updated.');
        }

        if (status === 'accepted' && vendorOrder.replacesVendorOrderId && !vendorOrder.replacementRescheduleRequestId) {
            const event = await inTransaction(this.orderModel.findById(vendorOrder.orderId));
            const start = event?.eventStartDateTime ? new Date(event.eventStartDateTime).getTime() : NaN;
            if (!Number.isFinite(start) || start <= Date.now()) throw new ConflictException('A replacement cannot be accepted after the event starts.');
        }

        const previousStatus = vendorOrder.status;
        if (status === 'accepted' && vendorOrder.laterTimeRequest?.status === 'PENDING') throw new ConflictException('A later-time request is awaiting the client’s decision.');
        if (status === 'accepted' && vendorOrder.status === 'accepted') return vendorOrder;
        if (vendorOrder.status === 'expired') throw new ConflictException('This booking has expired.');
        // Replacement acceptance is already coordinated by its linked reschedule
        // request below. Original assignments must wait for the whole event.
        if (status === 'accepted' && !vendorOrder.replacementRescheduleRequestId &&
            await inTransaction(this.rescheduleRequestModel.exists({
                orderId: vendorOrder.orderId,
                resolutionStatus: { $in: ['PENDING', 'REPLACEMENT_REQUIRED'] },
            }))) {
            throw new ConflictException('Resolve the date/time change before accepting this booking. Refresh to review the latest schedule.');
        }
        if (status === 'accepted' && await inTransaction(this.vendorOrderModel.exists({
            orderId: vendorOrder.orderId, vendorId: vendorOrder.vendorId, 'vendorScheduleProposal.status': 'PENDING',
        }))) throw new ConflictException('A vendor date/time request is awaiting the client’s decision.');
        const acceptanceVersion = vendorOrder.__v;
        vendorOrder.status = status;
        if (status === 'rejected' && previousStatus !== 'rejected') vendorOrder.rejectedAt = new Date();
        if (message) {
            vendorOrder.message = message;
        }

        if (status === 'accepted') {
    const now = new Date();

    // ===== NEW (Phase 6): compute + snapshot down payment =====
    const vendorUser = await inTransaction(this.userModel.findById(vendorOrder.vendorId))
        .lean();

    const downPaymentConfig =
    this.getDownPaymentConfig(vendorUser);

const bookingAmount =
    Number(
        vendorOrder.finalAmount ??
        vendorOrder.price,
    );

if (
    !Number.isFinite(bookingAmount) ||
    bookingAmount < 0
) {
    throw new BadRequestException(
        'Booking amount is invalid',
    );
}

if (downPaymentConfig) {
    if (downPaymentConfig.type === 'FIXED' && Number(downPaymentConfig.value) > 0 && currencyOf(downPaymentConfig) !== currencyOf(vendorOrder)) {
        throw new ConflictException('Update the fixed down payment in this booking currency before accepting.');
    }

        const configValue =
    Number(downPaymentConfig.value);

if (
    !Number.isFinite(configValue) ||
    configValue < 0
) {
    throw new BadRequestException(
        'Vendor down payment configuration is invalid',
    );
}

if (
    downPaymentConfig.type ===
        'PERCENTAGE' &&
    (
        configValue < 0 ||
        configValue > 100
    )
) {
   throw new BadRequestException(
    'Vendor down payment percentage must be greater than 0 and cannot exceed 100',
);
}

const downPaymentAmount =
    downPaymentConfig.type ===
    'PERCENTAGE'
        ? roundForCurrency(
              (bookingAmount *
                  configValue) /
                  100, vendorOrder,
          )
        : configValue;

if (
    downPaymentAmount < 0 ||
    downPaymentAmount > bookingAmount
) {
    throw new BadRequestException(
        'Calculated down payment is invalid',
    );
}

        vendorOrder.downPaymentType = downPaymentConfig.type;

        vendorOrder.downPaymentPercentage =
            downPaymentConfig.type === 'PERCENTAGE'
                ? downPaymentConfig.value
                : null;
vendorOrder.downPaymentAmount =
    downPaymentAmount;

vendorOrder.remainingAmount =
    Math.max(
        roundMoney(bookingAmount -
            downPaymentAmount),
        0,
    );

if (downPaymentAmount === 0) {
    // Vendor requires no advance.
    // Booking is secured immediately and full amount
    // becomes remaining payment after completion.
    vendorOrder.paymentStatus =
        'PARTIALLY_PAID';

    vendorOrder.paymentDeadline = null;
    vendorOrder.holdExpiresAt = null;
    vendorOrder.acceptedAt = now;
    vendorOrder.confirmationTime = vendorOrder.confirmationTime || now;
    if (!vendorOrder.eventStartDateTime || new Date(vendorOrder.eventStartDateTime).getTime() <= now.getTime()) throw new ConflictException('This service has already started and cannot be accepted.');
}
    } else {
        // No down payment configured:
        // full booking price is treated as the required payment.
        vendorOrder.downPaymentType = 'FIXED';
        vendorOrder.downPaymentPercentage = null;
        vendorOrder.downPaymentAmount = bookingAmount;
        vendorOrder.remainingAmount = 0;
    }

    if (downPaymentConfig?.value !== 0) {
    vendorOrder.paymentStatus =
        'PAYMENT_REQUIRED';

    const parent = await inTransaction(this.orderModel.findById(vendorOrder.orderId)).lean();
    const zone = parent?.eventCityId ? await this.cityService.requireCityTimeZone(String(parent.eventCityId)) : 'UTC';
    snapshotDownPaymentWindow(vendorOrder, (vendorUser as any)?.availabilitySettings, now, zone);
}

    // ===== Phase 13: commission snapshot =====
// Current platform commission is 0%, so vendor receives 100%.
const commissionConfig = await inTransaction(this.commissionConfigModel.findOne());

const commissionPercentage =
    commissionConfig?.platformCommissionPercentage ?? 0;

vendorOrder.commissionPercentageAtBooking = commissionPercentage;

const commissionBase = Number(vendorOrder.finalAmount ?? vendorOrder.price);
vendorOrder.commissionAmount = roundForCurrency(
    (commissionBase * commissionPercentage) / 100, vendorOrder,
);

vendorOrder.vendorNetAmount =
    roundMoney(commissionBase - vendorOrder.commissionAmount);
}

        if (status === 'accepted') vendorOrder.$where = { status: previousStatus, 'laterTimeRequest.status': { $ne: 'PENDING' }, __v: acceptanceVersion == null ? { $exists: false } : acceptanceVersion };
        let saved;
        try { saved = await (session ? vendorOrder.save({ session }) : vendorOrder.save()); }
        catch(error) {
            if (error instanceof Error && error.name === 'DocumentNotFoundError') throw new ConflictException('This booking changed while accepting. Refresh before trying again.');
            throw error;
        }


        if (session) return saved;

        if (vendorOrder.replacementRescheduleRequestId) {
            const replacementRequest: any = await this.rescheduleRequestModel.findById(
                vendorOrder.replacementRescheduleRequestId,
            );
            if (replacementRequest && replacementRequest.status === 'CHANGE_REQUESTED') {
                replacementRequest.status = status === 'accepted' ? 'ACCEPTED' : 'REJECTED';
                replacementRequest.respondedAt = new Date();
                replacementRequest.responseMessage = message?.trim() || null;
                await replacementRequest.save();

                if (status === 'accepted') {
                    const result = await this.applyRescheduleIfAllAccepted(String(replacementRequest.orderId));

                    if (result?.applied) {
                        const oldVendorOrder: any = vendorOrder.replacesVendorOrderId
                            ? await this.vendorOrderModel.findById(vendorOrder.replacesVendorOrderId)
                            : null;
                        const originalOrder: any = await this.orderModel.findById(replacementRequest.orderId).lean();

                        if (oldVendorOrder) {
                            const oldVendorTitle = 'Booking schedule updated';
                            const oldVendorBody =
                                'Thank you for letting us know about your availability. The client has made alternative arrangements for the updated schedule, so no further action is needed from you. We hope to work with you on another event soon.';
                            try {
                                await this.sendPushNotification(
                                    oldVendorTitle,
                                    oldVendorBody,
                                    String(oldVendorOrder.vendorId),
                                    'RESCHEDULE_NO_LONGER_ASSIGNED',
                                );
                            } catch (error) {
                                try {
                                    await this.saveNotification(
                                        String(oldVendorOrder.vendorId),
                                        oldVendorTitle,
                                        oldVendorBody,
                                        'RESCHEDULE_NO_LONGER_ASSIGNED',
                                    );
                                } catch {}
                            }
                        }

                        if (originalOrder) {
                            const clientTitle = 'Your new schedule is all set';
                            const clientBody =
                                'Your replacement vendor has confirmed availability, and your event schedule has been updated successfully. You can now continue with the down payment.';
                            try {
                                await this.sendPushNotification(
                                    clientTitle,
                                    clientBody,
                                    String(originalOrder.organizerId),
                                    'RESCHEDULE_APPLIED',
                                );
                            } catch (error) {
                                try {
                                    await this.saveNotification(
                                        String(originalOrder.organizerId),
                                        clientTitle,
                                        clientBody,
                                        'RESCHEDULE_APPLIED',
                                    );
                                } catch {}
                            }
                        }
                    }
                }
            }
        }

        // Notify organizer (reuses existing notification pipeline)
        try {
            const order = await this.orderModel.findOne({ vendorOrders: vendorOrder._id });
            if (order) {
                if (status === 'accepted' && vendorOrder.bookingChatTimeZone && vendorOrder.confirmationTime && vendorOrder.downPaymentAmount === 0) {
                    await this.chatGateway?.sendBookingNotice(order, vendorOrder, 'confirmed');
                }
                const title = status === 'accepted' ? 'Booking request accepted' : 'Booking request rejected';
                const body = status === 'accepted'
                    ? `Your request for ${vendorOrder.serviceName} was accepted.`
                    : `Your request for ${vendorOrder.serviceName} was rejected.`;
                await this.sendPushNotification(title, body, order.organizerId.toString(), 'VENDOR_RESPONSE');
            }
        } catch (error) {
            console.log(error);
        }

        return saved;
    }

    // ===== NEW (Phase 4): organizer cancels a still-REQUESTED (pending) item =====
    async cancelVendorOrderByOrganizer(vendorOrderId: string, reason: string | undefined, actor: CancellationActor) {
        const { vendorOrder } = await this.cancellationService.assertClientBookingOwner(vendorOrderId, actor);
        if (vendorOrder.paymentStatus !== 'UNPAID' || await this.cancellationService.hasSuccessfulPayment(vendorOrderId)) {
            throw new ConflictException('Paid bookings must use the cancellation review.');
        }

        if (vendorOrder.status !== 'pending') {
            throw new ConflictException(
                'Only a requested (pending) booking can be cancelled by the organizer this way.',
            );
        }

        const saved = await this.vendorOrderModel.findOneAndUpdate(
            { _id: vendorOrder._id, status: 'pending', paymentStatus: 'UNPAID' },
            { $set: { status: 'cancelled', cancelledBy: 'organizer', cancelledAt: new Date(), cancellationReason: reason || null } },
            { new: true },
        );
        if (!saved) throw new ConflictException('Booking changed. Refresh before cancelling.');

        try {
            await this.sendPushNotification(
                'Booking request cancelled',
                `The organizer cancelled their request for ${vendorOrder.serviceName}.`,
                vendorOrder.vendorId.toString(),
                'ORGANIZER_CANCELLED_REQUEST',
            );
        } catch (error) {
            console.log(error);
        }

        return saved;
    }

    // Expire accepted-but-unpaid holds on the backend. The frontend is
    // presentation only; the server remains authoritative for payment expiry.
    // Runs every minute so an expired slot is released promptly.
    @Cron('0 * * * * *')
    async expireStaleHolds() {
        const stale = await this.vendorOrderModel.find({ $or: [
            { status: 'accepted', paymentStatus: { $in: ['PAYMENT_REQUIRED', 'PAYMENT_FAILED'] } },
            { status: 'pending', eventStartDateTime: { $lte: new Date() } },
        ] });
        const payments = this.connection.model(Payment.name);
        let expiredCount = 0;
        for (const candidate of stale) {
            const unaccepted = candidate.status === 'pending';
            const changed = await withBookingPaymentLock(this.connection, this.vendorOrderModel, candidate._id, async session => {
                const booking = await this.vendorOrderModel.findById(candidate._id).session(session);
                if (!booking) return false;
                if (booking.status === 'pending') {
                    const start = new Date(booking.eventStartDateTime as any).getTime();
                    if (!booking.eventStartDateTime || !Number.isFinite(start) || start > Date.now()) return false;
                    if (['PARTIALLY_PAID', 'PAID'].includes(booking.paymentStatus)) return false;
                    if (await payments.exists({ vendorOrderId: booking._id, status: { $in: ['PENDING', 'SUCCESS'] } }).session(session)) return false;
                    booking.status = 'expired';
                    booking.expiredAt = new Date();
                    await booking.save({ session });
                    return true;
                }
                if (booking.status !== 'accepted' || !['PAYMENT_REQUIRED', 'PAYMENT_FAILED'].includes(booking.paymentStatus)) return false;
                if (booking.paymentPreparationMinutes == null) {
                    const vendor = await this.userModel.findById(booking.vendorId).select('availabilitySettings').lean();
                    const parent = await this.orderModel.findById(booking.orderId).lean();
                    const zone = parent?.eventCityId ? await this.cityService.requireCityTimeZone(String(parent.eventCityId)) : 'UTC';
                    applyLegacyPaymentWindow(booking,(vendor as any)?.availabilitySettings,zone);
                }
                const deadline = effectiveDownPaymentDeadline(booking);
                if (!deadline || deadline.getTime() > Date.now()) return false;
                if (await payments.exists({ vendorOrderId: booking._id, status: { $in: ['PENDING', 'SUCCESS'] } }).session(session)) return false;
                booking.status = 'expired';booking.expiredAt = new Date();booking.paymentStatus = 'PAYMENT_EXPIRED';booking.paymentDeadline = deadline;booking.holdExpiresAt = deadline;
                await booking.save({session});return true;
            });
            if (!changed) continue;
            expiredCount++;
            try {
                const order = await this.orderModel.findById(candidate.orderId);
                for (const recipient of [order?.organizerId, candidate.vendorId].filter(Boolean)) {
                    const title = unaccepted ? 'Booking request expired' : 'Booking payment expired';
                    const body = unaccepted
                        ? `The service start time for ${candidate.serviceName} passed before acceptance. This booking request has expired.`
                        : `The down-payment deadline for ${candidate.serviceName} passed. This unpaid vendor booking has expired.`;
                    try { await this.sendPushNotification(title,body,String(recipient),'HOLD_EXPIRED'); }
                    catch { try { await this.saveNotification(String(recipient),title,body,'HOLD_EXPIRED'); } catch {} }
                }
            } catch(error) { console.log('Payment expiry notification unavailable'); }
        }
        return { expiredCount };
    }

    // ===== NEW (Phase 4): down payment info for vendor request details =====
    // Reuses the EXISTING per-category downPayment field — no duplicate field.
    private canRequestLaterTime(booking: any, order: any, hasPendingPayment: boolean): boolean {
        if (booking.status !== 'pending' || booking.replacementOutcome || hasPendingPayment ||
            ['PARTIALLY_PAID', 'PAID', 'EXPIRED', 'PAYMENT_EXPIRED'].includes(booking.paymentStatus) ||
            ['completed', 'cancelled'].includes(order.status) ||
            !(new Date(order.eventStartDateTime).getTime() > Date.now()) ||
            this.getDownPaymentConfig(booking.vendorId)?.value === 0) return false;
        try {
            snapshotDownPaymentWindow({ eventStartDateTime: booking.eventStartDateTime }, booking.vendorId?.availabilitySettings, new Date(), order.eventCityId?.timeZone || 'UTC');
            return false;
        } catch (error) {
            if (error instanceof ConflictException) return true;
            throw error;
        }
    }

    private getDownPaymentConfig(vendorUser: any): { type: string; value: number; currency?: string } | null {
        return getVendorDownPaymentConfig(vendorUser);
    }

    // Mark a vendor order as completed
async completeVendorOrder(vendorOrderId: string) {
    const vendorOrder = await this.vendorOrderModel.findById(vendorOrderId);

    if (!vendorOrder) {
        throw new NotFoundException(
            `Vendor Order with ID ${vendorOrderId} not found`,
        );
    }

    if (['cancelled', 'cancelled_by_vendor'].includes(vendorOrder.status)) {
        throw new ConflictException('Cancelled bookings cannot be completed.');
    }

    if (vendorOrder.status === 'completed') return vendorOrder;
    if (vendorOrder.status !== 'accepted' || !['PARTIALLY_PAID', 'PAID'].includes(vendorOrder.paymentStatus)) {
        throw new ConflictException('Only confirmed bookings with their required payment secured can be completed.');
    }
    const vendor = await this.userModel.findById(vendorOrder.vendorId).select('packages');
    const bookedPackage = vendor?.packages?.find((pkg: any) => String(pkg._id) === String(vendorOrder.packageId));
    const completionTime = (vendorOrder.bookingType || bookedPackage?.bookingType) === 'DELIVERY_BASED'
        ? vendorOrder.eventStartDateTime : vendorOrder.eventEndDateTime;
    if (!completionTime || !Number.isFinite(new Date(completionTime).getTime()) || new Date(completionTime).getTime() > Date.now()) {
        throw new ConflictException('Service cannot be completed before its scheduled delivery or service end time.');
    }
    // Atomic transition: retries must never extend the final payment window.
    const saved = await this.vendorOrderModel.findOneAndUpdate(
        { _id: vendorOrderId, status: 'accepted', paymentStatus: vendorOrder.paymentStatus },
        { $set: {
            status: 'completed', completedAt: new Date(), paymentDeadline: null,
            remainingPaymentDeadline: vendorOrder.paymentStatus === 'PARTIALLY_PAID'
                ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null,
        } },
        { new: true },
    );
    if (!saved) throw new ConflictException('Booking changed. Refresh before completing it.');

    try {
        if (saved.paymentStatus === 'PAID') {
            await this.payoutService.createPayoutIfEligible(vendorOrderId);
        }
    } catch (error) {
        console.log(
            'Payout not created yet:',
            error instanceof Error ? error.message : error,
        );
    }

    try {
        if (this.chatGateway) {
            const order = await this.orderModel.findOne({ vendorOrders: saved._id });
            if (order) await this.chatGateway.sendBookingNotice(order, saved, 'completed');
        }
    } catch (error) {
        console.warn('Could not publish booking completion notice:', error);
    }

    return saved;
}

    // Delete an order from the database
    async deleteOrder(orderId: string, organizerId: string): Promise<any> {
        const order = await this.orderModel.findOne({ _id: orderId, organizerId });
        if (!order) {
            throw new NotFoundException(`Order with ID ${orderId} not found`);
        }

        // Delete associated vendor orders
        await this.vendorOrderModel.deleteMany({ orderId });

        return this.orderModel.deleteOne({ _id: orderId, organizerId });
    }

    async confirmOrderCompletion(orderId: string, organizerId: string) {
        const order = await this.orderModel.findOneAndUpdate(
            { _id: orderId, organizerId }, { status: 'completed' }, { new: true },
        );
        if (!order) throw new NotFoundException('Order not found');
        return order;
    }

    async getOrderStatsForVendor(vendorId: string) {
        const now = new Date();
        const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1); // start of 6 months ago

        // Step 1: Fetch real data
        const rawStats = await this.orderModel.aggregate([
            {
                $match: {
                    createdAt: { $gte: sixMonthsAgo },
                },
            },
            {
                $lookup: {
                    from: 'vendororders', // <- make sure this matches your MongoDB collection name (plural, lowercase!)
                    localField: 'vendorOrders',
                    foreignField: '_id',
                    as: 'vendorOrderDetails',
                },
            },
            {
                $match: {
                    'vendorOrderDetails.vendorId': new Types.ObjectId(vendorId),
                },
            },
            {
                $group: {
                    _id: {
                        year: { $year: '$createdAt' },
                        month: { $month: '$createdAt' },
                    },
                    totalAmount: { $sum: '$finalAmount' },
                    orderCount: { $sum: 1 },
                },
            },
            {
                $sort: { '_id.year': 1, '_id.month': 1 },
            },
            {
                $project: {
                    year: '$_id.year',
                    month: '$_id.month',
                    totalAmount: 1,
                    orderCount: 1,
                    _id: 0,
                },
            },
        ]);


        // Step 2: Fill in missing months
        const result = [];
        const rawMap = new Map(
            rawStats.map(stat => [`${stat.year}-${stat.month}`, stat])
        );

        for (let i = 0; i < 6; i++) {
            const date = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
            const year = date.getFullYear();
            const month = date.getMonth() + 1;

            const key = `${year}-${month}`;
            const stat = rawMap.get(key);

            result.push({
                year,
                month,
                totalAmount: stat?.totalAmount || 0,
                orderCount: stat?.orderCount || 0,
            });
        }

        // ✅ RETURN THE RESULT
        return result;
    }

    async getUserPushToken(userId: string): Promise<string> {
        const user = await this.userModel.findById(userId).select('pushToken');

        if (!user) {
            throw new NotFoundException(`User with ID ${userId} not found`);
        }

        if (!user.pushToken) {
            throw new NotFoundException(`Push token not found for user ID ${userId}`);
        }

        return user.pushToken;
    }

    async sendPushNotification(title: string, body: string, userId: string, type: string) {
        const token = await this.getUserPushToken(userId);
        const message = {
            to: token,
            sound: 'default',
            title,
            body,
        };

        try {
            const response = await axios.post('https://exp.host/--/api/v2/push/send', message, {
                headers: {
                    'Content-Type': 'application/json',
                },
            });
            await this.saveNotification(userId, title, body, type);
            return response.data;
        } catch (error) {
            console.error('Expo push error:', error);
            throw error;
        }
    }

    async saveNotification(userId: string, title: string, body: string, type: string) {
        const notification = new this.notificationModel({
            userId,
            title,
            body,
            type,
        });
        return await notification.save();
    }

    // =========================================================
    // Phase 13B — Client event date/time rescheduling
    // =========================================================

    async getDeliveryRescheduleContext(orderId: string, requesterId: string) {
        if (!Types.ObjectId.isValid(orderId)) throw new BadRequestException('Invalid booking.');
        const order: any = await this.orderModel.findById(orderId).lean();
        if (!order || String(order.organizerId) !== String(requesterId)) throw new ForbiddenException('You can only view your own booking.');
        const bookings: any[] = await this.vendorOrderModel.find({ _id:{ $in:order.vendorOrders }, status:{ $in:['pending','accepted'] } }).lean();
        return { order, bookings:bookings.filter(b => b.delivery) };
    }

    async getRescheduleDeliveryCandidates(orderId: string, requesterId: string, dto: any) {
        const { order, bookings } = await this.getDeliveryRescheduleContext(orderId, requesterId);
        const booking = bookings.find(b => String(b._id) === String(dto.vendorOrderId));
        if (!booking) throw new BadRequestException('Delivery booking not found.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.eventDate || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(dto.eventStartTime || '') || !Number.isSafeInteger(dto.eventDurationMinutes) || dto.eventDurationMinutes < 1 || (dto.deliveryDate && !/^\d{4}-\d{2}-\d{2}$/.test(dto.deliveryDate))) throw new BadRequestException('Choose a valid event and delivery date.');
        const zone = await this.cityService.requireCityTimeZone(String(order.eventCityId));
        const start = eventLocalToUtc(dto.eventDate,dto.eventStartTime,zone);
        return this.availabilityService.getDeliveryCandidates(String(booking.vendorId),String(booking.packageId),start,new Date(start.getTime() + dto.eventDurationMinutes * 60000),zone,dto.deliveryDate,String(booking._id),booking.delivery);
    }

    async requestEventReschedule(
        orderId: string,
        requesterId: string,
        dto: CreateRescheduleRequestDto,
    ) {
        if (!Types.ObjectId.isValid(orderId) || !Types.ObjectId.isValid(requesterId)) {
            throw new BadRequestException('Invalid booking or client ID');
        }

        const order: any = await this.orderModel.findById(orderId).lean();
        if (!order) throw new NotFoundException('Booking not found');

        if (String(order.organizerId) !== String(requesterId)) {
            throw new BadRequestException('Only the booking client can request rescheduling');
        }

        if (['completed', 'cancelled'].includes(order.status)) {
            throw new ConflictException('This booking can no longer be rescheduled');
        }

        const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
        if (!timePattern.test(dto.eventTime || '')) {
            throw new BadRequestException('Event time must use HH:mm format');
        }
        if (!Number.isInteger(Number(dto.durationMinutes)) || Number(dto.durationMinutes) <= 0) {
                throw new BadRequestException('Event duration must be a positive whole number');
            }

            if (!dto.reason || !dto.reason.trim()) {
                throw new BadRequestException(
                    'Reason is required for rescheduling',
                );
            }

            const newDate = new Date(dto.eventDate);
        if (Number.isNaN(newDate.getTime())) throw new BadRequestException('Invalid event date');

        const rescheduleTimeZone = await this.cityService.requireCityTimeZone(String(order.eventCityId));
        const newEventStart = eventLocalToUtc(
            newDate.toISOString().slice(0, 10), dto.eventTime, rescheduleTimeZone,
        );
        const newEventEnd = new Date(newEventStart.getTime() + Number(dto.durationMinutes) * 60000);

        if (newEventStart.getTime() < Date.now()) {
            throw new BadRequestException('Requested event date/time must be in the future');
        }

        const oldEventStart = order.eventStartDateTime
            ? new Date(order.eventStartDateTime)
            : new Date(order.eventDate);
        if (!Number.isFinite(oldEventStart.getTime()) || oldEventStart.getTime() <= Date.now()) {
            throw new ConflictException('This event has already started and cannot be rescheduled.');
        }
        const scheduleFormat = new Intl.DateTimeFormat('en-GB', {
            day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit',
            hour12: true, timeZone: rescheduleTimeZone,
        });
        const currentSchedule = order.eventStartDateTime
            ? scheduleFormat.format(oldEventStart)
            : [new Intl.DateTimeFormat('en-GB', {
                day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
            }).format(oldEventStart), order.eventTime].filter(Boolean).join(', ');
        const requestedSchedule = scheduleFormat.format(newEventStart);
        const oldEventEnd = order.eventEndDateTime
            ? new Date(order.eventEndDateTime)
            : new Date(oldEventStart.getTime() + Number(order.eventDurationMinutes || 60) * 60000);

        if (
            oldEventStart.getTime() === newEventStart.getTime() &&
            oldEventEnd.getTime() === newEventEnd.getTime()
        ) {
            throw new BadRequestException('Requested date/time is unchanged');
        }

        const vendorOrders: any[] = await this.vendorOrderModel.find({
            _id: { $in: order.vendorOrders || [] },
            status: { $in: ['pending', 'accepted'] },
        }).lean();

        if (!vendorOrders.length) {
            throw new ConflictException('No active vendor bookings can be rescheduled');
        }

        if (vendorOrders.some((vendorOrder: any) => ['PARTIALLY_PAID', 'PAID'].includes(String(vendorOrder?.paymentStatus || 'UNPAID').toUpperCase()))) {
            throw new ConflictException('Date/time changes are only allowed before any down payment has been paid');
        }

        // One rescheduling request per event, regardless of vendor response.
        // A single request creates one record per affected vendor; any record
        // means this event has already used its one request.
        const existing = await this.rescheduleRequestModel.findOne({
            orderId: order._id,
        }).lean();

        if (existing) {
            throw new ConflictException('A date/time change request has already been sent for this event');
        }

        // Validate every explicit delivery selection before creating any schedule request.
        const deliveryPrechecks = new Map<string, any>();
        for (const booking of vendorOrders.filter(b => b.delivery)) {
            const selected = dto.deliveryTimes?.[String(booking._id)];
            if (!selected) throw new BadRequestException('Choose a delivery time for each delivery package.');
            const result = await this.availabilityService.checkVendorAvailability(String(booking.vendorId), newEventStart, newEventEnd, booking.packageId, undefined, String(booking._id), false, rescheduleTimeZone, {startDateTime:selected,configuration:booking.delivery});
            if (!result.available) throw new ConflictException(result.reason || 'Choose another delivery time.');
            deliveryPrechecks.set(String(booking._id),result);
        }
        const expiresAt = new Date(Date.now() + DEFAULT_HOLD_HOURS * 60 * 60 * 1000);
        const created: any[] = [];
        const requestGroupId = new Types.ObjectId();

        // Handle pending later-time decisions first, so concurrent replacement
        // cannot close an assignment while its schedule request is created.
        vendorOrders.sort((a, b) => Number(b.laterTimeRequest?.status === 'PENDING') - Number(a.laterTimeRequest?.status === 'PENDING'));
        for (const vendorOrder of vendorOrders) {
            const availability = deliveryPrechecks.get(String(vendorOrder._id)) || await this.availabilityService.checkVendorAvailability(
                String(vendorOrder.vendorId),
                newEventStart,
                newEventEnd,
                vendorOrder.packageId || undefined,
                undefined,
                String(vendorOrder._id), false, rescheduleTimeZone,
                vendorOrder.delivery ? { startDateTime: dto.deliveryTimes![String(vendorOrder._id)], configuration: vendorOrder.delivery } : undefined,
            );

            const vendor: any = await this.userModel
                .findById(vendorOrder.vendorId)
                .select('packages')
                .lean();

            const pkg = (vendor?.packages || []).find(
                (p: any) => String(p._id) === String(vendorOrder.packageId),
            );

            const acceptsSuggestion = vendorOrder.laterTimeRequest?.status === 'PENDING' &&
                !!vendorOrder.laterTimeRequest.suggestedEventStart &&
                new Date(vendorOrder.laterTimeRequest.suggestedEventStart).getTime() === newEventStart.getTime() &&
                Number(dto.durationMinutes) === Number(order.eventDurationMinutes);
            if (acceptsSuggestion && !availability.available) throw new ConflictException(availability.reason || 'The suggested time is no longer available. Please choose another time.');
            const requestData = {
                requestGroupId,
                bookingId: order._id,
                orderId: order._id,
                eventId: order.eventId || String(order._id),
                vendorOrderId: vendorOrder._id,
                vendorId: vendorOrder.vendorId,
                requestedBy: new Types.ObjectId(requesterId),
                bookingType: vendorOrder.bookingType || pkg?.bookingType || null,
                oldEventDate: order.eventDate,
                oldStartTime: order.eventTime,
                oldEndTime: oldEventEnd,
                newEventDate: newDate,
                newStartTime: dto.eventTime,
                requestedDurationMinutes: Number(dto.durationMinutes),
                newEndTime: newEventEnd,
                oldServiceStartDateTime: vendorOrder.eventStartDateTime || null,
                oldServiceEndDateTime: vendorOrder.eventEndDateTime || null,
                newServiceStartDateTime: availability.requiredServiceWindow?.startDateTime || null,
                newServiceEndDateTime: availability.requiredServiceWindow?.endDateTime || null,
                reason: dto.reason.trim(),
                availabilityPrecheckPassed: availability.available,
                availabilityPrecheckReason: availability.reason || null,
                status: acceptsSuggestion ? 'ACCEPTED' : 'CHANGE_REQUESTED',
                respondedAt: acceptsSuggestion ? new Date() : undefined,
                responseMessage: acceptsSuggestion ? 'The client agreed to the vendor’s suggested time.' : undefined,
                resolutionStatus: 'PENDING',
                expiresAt,
            };
            // Share the existing lock with acceptance/payment to reject stale writes.
            const request = await withBookingPaymentLock(this.connection, this.vendorOrderModel, vendorOrder._id, async session => {
                    const current = await this.vendorOrderModel.findById(vendorOrder._id).session(session);
                    if (!current || !['pending', 'accepted'].includes(current.status) || current.replacementOutcome ||
                        (vendorOrder.laterTimeRequest?.status === 'PENDING' && (current.status !== 'pending' || current.laterTimeRequest?.status !== 'PENDING'))) {
                        throw new ConflictException('This vendor request has changed. Please refresh the event.');
                    }
                    if (oldEventStart.getTime() <= Date.now()) throw new ConflictException('This event has already started and cannot be rescheduled.');
                    if (await this.rescheduleRequestModel.exists({ vendorOrderId: current._id }).session(session)) {
                        throw new ConflictException('A schedule request already exists for this booking.');
                    }
                    if (await this.connection.model(Payment.name).exists({ vendorOrderId: current._id, status: { $in: ['PENDING', 'SUCCESS'] } }).session(session)) {
                        throw new ConflictException('Resolve the existing payment before rescheduling.');
                    }
                    if (acceptsSuggestion && new Date(current.laterTimeRequest?.suggestedEventStart as any).getTime() !== newEventStart.getTime()) {
                        throw new ConflictException('The suggestion has changed. Please refresh before confirming.');
                    }
                    const [saved] = await this.rescheduleRequestModel.create([requestData], { session });
                    if (current.laterTimeRequest?.status === 'PENDING') {
                        current.laterTimeRequest.status = 'RESCHEDULE_REQUESTED';
                        current.laterTimeRequest.clientAcceptedSuggestion = acceptsSuggestion;
                        current.laterTimeRequest.resolvedAt = new Date();
                        await current.save({ session });
                    }
                    return saved;
                });
            created.push(request);
            if (acceptsSuggestion) continue;

            try {
                const chatId = await this.chatService.createOrGetConversation(
                    requesterId,
                    String(vendorOrder.vendorId),
                );
                await this.chatService.createMessage(
                    chatId,
                    requesterId,
                    String(vendorOrder.vendorId),
                    [
                        'The client has requested to reschedule this booking.',
                        `Current: ${currentSchedule}`,
                        `Requested: ${requestedSchedule}`,
                        'Please review and respond.',
                    ].join('\n'),
                );
            } catch (error) {
                console.log('Reschedule chat message failed:', error instanceof Error ? error.message : error);
            }

            try {
                await this.sendPushNotification(
                    'Schedule update request',
                    vendorOrder.delivery ? `Your client would like to update the event schedule. ${deliveryDescription({currency:vendorOrder.currency,delivery:vendorOrder.delivery,startDateTime:availability.requiredServiceWindow?.startDateTime})} Please review the request.` : 'Your client would like to update the event schedule. Please review the new date and time and let them know if it works for you.',
                    String(vendorOrder.vendorId),
                    'RESCHEDULE_REQUESTED',
                );
            } catch (error) {
                // Notification delivery must never roll back the request.
                console.log('Reschedule push notification failed:', error instanceof Error ? error.message : error);
                try {
                    await this.saveNotification(
                        String(vendorOrder.vendorId),
                        'Schedule update request',
                        'Your client would like to update the event schedule. Please review the new date and time and let them know if it works for you.',
                        'RESCHEDULE_REQUESTED',
                    );
                } catch {}
            }
        }

        const agreed = created.filter(request => request.status === 'ACCEPTED');
        if (agreed.length) {
            const outcome = await this.applyRescheduleIfAllAccepted(String(order._id));
            for (const request of agreed) {
                await this.notifyLaterTimeDecision(order, { vendorId: request.vendorId }, outcome.applied
                    ? 'The suggested time is agreed and your event schedule has been updated. Check the booking for the new service details.'
                    : 'The suggested time is agreed. We are waiting for the other vendors before updating the event schedule.',
                    outcome.applied
                    ? 'Your client is happy with your suggested time. The schedule is updated; you can now review and mark the booking Processing when allowed.'
                    : 'Your client is happy with your suggested time. We are waiting for the other vendors before updating the event schedule.');
            }
        }
        return {
            orderId: order._id,
            eventId: order.eventId,
            requests: created,
        };
    }

    async getRescheduleRequests(userId: string, role: string, orderId?: string) {
        const normalizedRole = String(role || '').trim().toLowerCase();
        const filter: any = {};

        if (orderId) {
            if (!Types.ObjectId.isValid(orderId)) throw new BadRequestException('Invalid booking ID');
            filter.orderId = new Types.ObjectId(orderId);
        }

        if (normalizedRole === 'vendor') {
            filter.vendorId = new Types.ObjectId(userId);
        } else if (normalizedRole === 'client' || normalizedRole === 'organizer') {
            filter.requestedBy = new Types.ObjectId(userId);
        } else {
            throw new BadRequestException('Unsupported account role');
        }

        await this.expireRescheduleRequests();
        return this.rescheduleRequestModel.find(filter).sort({ createdAt: -1 }).lean();
    }

    async respondToRescheduleRequest(
        requestId: string,
        vendorId: string,
        dto: RespondRescheduleRequestDto,
    ) {
        if (!Types.ObjectId.isValid(requestId) || !Types.ObjectId.isValid(vendorId)) {
            throw new BadRequestException('Invalid request or vendor ID');
        }

        if (!['ACCEPTED', 'REJECTED'].includes(dto?.status)) throw new BadRequestException('Unsupported schedule response');

        await this.expireRescheduleRequests();

        const request: any = await this.rescheduleRequestModel.findById(requestId);
        if (!request) throw new NotFoundException('Rescheduling request not found');

        if (String(request.vendorId) !== String(vendorId)) {
            throw new BadRequestException('This rescheduling request belongs to another vendor');
        }

        const session = await this.connection.startSession();
        try {
            await session.withTransaction(async () => {
                // Serialize responses across vendors so the last response can apply the event in this transaction.
                const lock = await this.orderModel.updateOne({ _id: request.orderId }, { $inc: { __v: 1 } }, { session });
                if (!lock.matchedCount) throw new NotFoundException('Original booking not found');
                const group = await this.rescheduleRequestModel.find(request.requestGroupId
                    ? { orderId: request.orderId, vendorId: request.vendorId, requestGroupId: request.requestGroupId }
                    : { _id: request._id }).session(session);
                const pending = group.filter(row => row.status === 'CHANGE_REQUESTED' && (!row.resolutionStatus || row.resolutionStatus === 'PENDING'));
                if (!pending.length || pending.some(row => new Date(row.expiresAt).getTime() <= Date.now())) {
                    throw new ConflictException('This rescheduling request has already been resolved or expired');
                }
                if (dto.status === 'ACCEPTED') {
                    await this.userModel.updateOne({ _id: request.vendorId }, { $inc: { bookingConcurrencyVersion: 1 } }, { session });
                    const order = await this.orderModel.findById(request.orderId).session(session);
                    const zone = await this.cityService.requireCityTimeZone(String(order!.eventCityId));
                    await this.validateRescheduleSlots(group.filter(row => ['ACCEPTED', 'CHANGE_REQUESTED'].includes(row.status)), zone, session);
                }
                const respondedAt = new Date();
                for (const row of pending) {
                    row.status = dto.status;
                    row.respondedAt = respondedAt;
                    row.responseMessage = dto.message?.trim() || null;
                    await row.save({ session });
                }
                if (dto.status === 'ACCEPTED') await this.applyRescheduleIfAllAccepted(String(request.orderId), session, request.requestGroupId);
            });
        } finally {
            await session.endSession();
        }

        const order: any = await this.orderModel.findById(request.orderId).lean();

        if (order) {
            try {
                const chatId = await this.chatService.createOrGetConversation(
                    String(order.organizerId),
                    String(request.vendorId),
                );
                await this.chatService.createMessage(
                    chatId,
                    String(request.vendorId),
                    String(order.organizerId),
                    dto.status === 'ACCEPTED'
                        ? 'Rescheduling request accepted.'
                        : 'Rescheduling request rejected. The original booking remains unchanged.',
                );
            } catch (error) {
                console.log('Reschedule response chat message failed:', error instanceof Error ? error.message : error);
            }

            try {
                await this.sendPushNotification(
                    dto.status === 'ACCEPTED' ? 'Schedule update accepted' : 'Vendor availability updated',
                    dto.status === 'ACCEPTED'
                        ? 'A vendor confirmed availability for your preferred schedule.'
                        : 'A vendor isn’t available for the preferred schedule. No worries — your current booking remains unchanged while you decide how to continue.',
                    String(order.organizerId),
                    dto.status === 'ACCEPTED' ? 'RESCHEDULE_ACCEPTED' : 'RESCHEDULE_REJECTED',
                );
            } catch (error) {
                try {
                    await this.saveNotification(
                        String(order.organizerId),
                        dto.status === 'ACCEPTED' ? 'Schedule update accepted' : 'Vendor availability updated',
                        dto.status === 'ACCEPTED'
                            ? 'A vendor confirmed availability for your preferred schedule.'
                            : 'A vendor isn’t available for the preferred schedule. No worries — your current booking remains unchanged while you decide how to continue.',
                        dto.status === 'ACCEPTED' ? 'RESCHEDULE_ACCEPTED' : 'RESCHEDULE_REJECTED',
                    );
                } catch {}
            }
        }

        return this.rescheduleRequestModel.findById(requestId);
    }

    private async validateRescheduleSlots(requests: any[], zone: string, session: ClientSession) {
        const excludedIds = requests.map(request => new Types.ObjectId(request.vendorOrderId));
        const slots: { request: any; booking: any; start: Date; end: Date; existing: number; limit: number }[] = [];
        for (const request of requests) {
            const booking = await this.vendorOrderModel.findById(request.vendorOrderId).session(session);
            const name = booking?.serviceName || 'Package';
            if (!booking || !['pending', 'accepted'].includes(booking.status)) {
                throw new ConflictException(`${name}: the booking is no longer active.`);
            }
            const eventStart = eventLocalToUtc(new Date(request.newEventDate).toISOString().slice(0, 10), request.newStartTime, zone);
            const proposed = request.newServiceStartDateTime && request.newServiceEndDateTime
                ? { startDateTime: request.newServiceStartDateTime, endDateTime: request.newServiceEndDateTime } : undefined;
            const availability = await this.availabilityService.checkVendorAvailability(
                String(request.vendorId), eventStart, new Date(request.newEndTime), booking.packageId || undefined,
                session, String(booking._id), false, zone,
                booking.delivery ? { startDateTime: request.newServiceStartDateTime, configuration: booking.delivery } : undefined,
                ['TIME_SLOT_BASED', 'SETUP_BASED'].includes(booking.bookingType || request.bookingType) ? proposed : undefined,
                { excludeBookingIds: excludedIds },
            );
            if (!availability.available) throw new ConflictException(`${name}: ${availability.reason || 'the proposed slot is unavailable.'}`);
            const start = new Date(availability.requiredServiceWindow?.startDateTime || request.newServiceStartDateTime);
            const end = new Date(availability.requiredServiceWindow?.endDateTime || request.newServiceEndDateTime);
            if (!Number.isFinite(start.getTime()) || !(end > start)) throw new ConflictException(`${name}: the proposed slot is unavailable.`);
            request.newServiceStartDateTime = start;
            request.newServiceEndDateTime = end;
            slots.push({ request, booking, start, end, existing: availability.overlapCount ?? 0, limit: availability.maxConcurrentBookings ?? 1 });
        }
        for (const slot of slots) {
            const { booking, start, end } = slot;
            const overlapping = slots.filter(other => other !== slot && String(other.booking.vendorId) === String(booking.vendorId) && other.start < end && other.end > start);
            if (slot.existing + overlapping.length >= slot.limit) {
                throw new ConflictException(`${booking.serviceName}: the proposed slots exceed vendor capacity.`);
            }
            const vendor = await this.userModel.findById(booking.vendorId).select('packages').session(session).lean();
            const pkg = vendor?.packages?.find(pkg => String((pkg as any)._id) === String(booking.packageId));
            try {
                await this.assertPackageResourceBudget({
                    vendorId: String(booking.vendorId), packageId: String(booking.packageId), start, end, session,
                    requestedUnits: Number(booking.resourceUnits ?? booking.quantity ?? 1), maxParallelUnits: pkg?.availableParallelUnits,
                    excludeOrderIds: excludedIds,
                    additionalUnits: overlapping.filter(other => String(other.booking.packageId) === String(booking.packageId))
                        .reduce((sum, other) => sum + Number(other.booking.resourceUnits ?? other.booking.quantity ?? 1), 0),
                });
            } catch (error) {
                if (error instanceof ConflictException || error instanceof BadRequestException) throw new ConflictException(`${booking.serviceName}: ${error.message}`);
                throw error;
            }
        }
        return slots;
    }

    private async applyRescheduleIfAllAccepted(orderId: string, activeSession?: ClientSession, requestGroupId?: Types.ObjectId) {
        const apply = async (session: ClientSession) => {
            const orderKey = new Types.ObjectId(orderId);
            const groupId = requestGroupId ?? (await this.rescheduleRequestModel
                .findOne({ orderId: orderKey }).sort({ createdAt: -1 }).session(session).lean())?.requestGroupId;
            if (!groupId) return { applied: false };

            const batch = await this.rescheduleRequestModel
                .find({ orderId: orderKey, requestGroupId: groupId }).session(session)
                .lean();

            if (batch.length && batch.every(row => row.resolutionStatus === 'APPLIED')) return { applied: true };
            if (!batch.length || batch.some(row => row.status !== 'ACCEPTED' || !['PENDING', 'REPLACEMENT_REQUIRED'].includes(row.resolutionStatus || 'PENDING'))) {
                return { applied: false };
            }

            const order = await this.orderModel.findById(orderId).session(session);
            if (!order) throw new NotFoundException('Booking not found');
            const rescheduleTimeZone = await this.cityService.requireCityTimeZone(String(order.eventCityId));

            const vendorIds = [...new Set(batch.map((r: any) => String(r.vendorId)))].sort();
            for (const id of vendorIds) {
                await this.userModel.updateOne(
                    { _id: new Types.ObjectId(id), role: 'Vendor' },
                    { $inc: { bookingConcurrencyVersion: 1 } },
                    { session },
                );
            }

            const slots = await this.validateRescheduleSlots(batch, rescheduleTimeZone, session);
            for (const { request: req, booking: vo, start, end } of slots) {
                vo.eventStartDateTime = start;
                vo.eventEndDateTime = end;
                await vo.save({ session });

                await this.rescheduleRequestModel.updateOne(
                    { _id: req._id },
                    {
                        $set: {
                            newServiceStartDateTime: vo.eventStartDateTime,
                            newServiceEndDateTime: vo.eventEndDateTime,
                            appliedAt: new Date(),
                        },
                    },
                    { session },
                );
            }

            const first: any = batch[0];
            const newStart = eventLocalToUtc(
                new Date(first.newEventDate).toISOString().slice(0, 10),
                String(first.newStartTime), rescheduleTimeZone,
            );

            order.eventDate = new Date(first.newEventDate);
            order.eventTime = first.newStartTime;
            order.eventStartDateTime = newStart;
            order.eventEndDateTime = new Date(first.newEndTime);
            order.eventDurationMinutes =
                Math.round((new Date(first.newEndTime).getTime() - newStart.getTime()) / 60000);
            await order.save({ session });

            await this.rescheduleRequestModel.updateMany(
                { orderId: orderKey, requestGroupId: groupId },
                { $set: { resolutionStatus: 'APPLIED', resolvedAt: new Date() } },
                { session },
            );
            return { applied: true };
        };
        if (activeSession) return apply(activeSession);
        const session = await this.connection.startSession();
        try {
            let result = { applied: false };
            await session.withTransaction(async () => { result = await apply(session); });
            return result;
        } finally {
            await session.endSession();
        }
    }

    async resolvePartialReschedule(orderId: string, requesterId: string, action: 'KEEP_ORIGINAL' | 'CONTINUE_WITH_NEW_DATE' | 'FINALIZE_ACCEPTED') {
        if (!Types.ObjectId.isValid(orderId) || !Types.ObjectId.isValid(requesterId)) throw new BadRequestException('Invalid booking or client ID');
        const order: any = await this.orderModel.findById(orderId).lean();
        if (!order) throw new NotFoundException('Booking not found');
        if (String(order.organizerId) !== String(requesterId)) throw new BadRequestException('Only the booking client can resolve rescheduling');
        await this.expireRescheduleRequests();
        const latest: any = await this.rescheduleRequestModel.findOne({ orderId: order._id }).sort({ createdAt: -1 }).lean();
        if (!latest) throw new NotFoundException('Rescheduling request not found');
        const batch: any[] = await this.rescheduleRequestModel.find({ orderId: order._id, requestGroupId: latest.requestGroupId }).lean();
        if (!batch.length) throw new NotFoundException('Rescheduling request group not found');
        const currentResolution = batch[0]?.resolutionStatus || 'PENDING';
        if (action === 'FINALIZE_ACCEPTED' && batch.every((row: any) => row.resolutionStatus === 'APPLIED')) {
            return { resolutionStatus: 'APPLIED' };
        }
        if (currentResolution !== 'PENDING' && !(action === 'FINALIZE_ACCEPTED' && currentResolution === 'REPLACEMENT_REQUIRED')) {
            throw new ConflictException('This rescheduling request has already been resolved');
        }
        const allAccepted = batch.every((row: any) => row.status === 'ACCEPTED');
        if (action === 'FINALIZE_ACCEPTED') {
            if (!allAccepted) throw new ConflictException('Every affected package must accept the new schedule first.');
            const result = await this.applyRescheduleIfAllAccepted(orderId, undefined, latest.requestGroupId);
            if (!result.applied) {
                const unresolved = await this.rescheduleRequestModel.exists({
                    orderId: order._id, requestGroupId: latest.requestGroupId, resolutionStatus: { $ne: 'APPLIED' },
                });
                const applied = !unresolved && await this.rescheduleRequestModel.exists({
                    orderId: order._id, requestGroupId: latest.requestGroupId, resolutionStatus: 'APPLIED',
                });
                if (!applied) throw new ConflictException('The approved request could not be applied. Refresh to check its latest status.');
            }
            return { resolutionStatus: 'APPLIED' };
        }
        if (batch.some((r: any) => r.status === 'CHANGE_REQUESTED')) throw new ConflictException('Wait for all vendors to respond or for pending requests to expire');
        if (!batch.some((r: any) => ['REJECTED', 'EXPIRED'].includes(r.status))) throw new ConflictException('Client resolution is only required when a vendor rejects or a request expires');
        const resolutionStatus = action === 'KEEP_ORIGINAL' ? 'KEEP_ORIGINAL' : 'REPLACEMENT_REQUIRED';
        const resolvedAt = new Date();
        const session = await this.connection.startSession();
        try {
            await session.withTransaction(async () => {
                const update = await this.rescheduleRequestModel.updateMany(
                    { orderId: order._id, requestGroupId: latest.requestGroupId, resolutionStatus: { $in: ['PENDING', null] } },
                    { $set: { resolutionStatus, resolvedAt } },
                    { session },
                );
                if (update.matchedCount !== batch.length) throw new ConflictException('The schedule request changed. Refresh the event to see its current status.');
            });
        } finally {
            await session.endSession();
        }

        if (action === 'KEEP_ORIGINAL') {
            const reason = String(latest.reason || '').trim();
            const vendorIds = Array.from(
                new Set(batch.map((request: any) => String(request.vendorId || '')).filter(Boolean)),
            );

            for (const vendorId of vendorIds) {
                const title = 'Original schedule kept';
                const body = reason
                    ? `The client chose to keep the original event schedule. Reschedule reason: ${reason}`
                    : 'The client chose to keep the original event schedule. Your existing booking remains unchanged.';

                try {
                    await this.sendPushNotification(
                        title,
                        body,
                        vendorId,
                        'RESCHEDULE_KEEP_ORIGINAL',
                    );
                } catch (error) {
                    console.log('Keep-original push notification failed:', error instanceof Error ? error.message : error);
                    try {
                        await this.saveNotification(
                            vendorId,
                            title,
                            body,
                            'RESCHEDULE_KEEP_ORIGINAL',
                        );
                    } catch {}
                }
            }
        }

        return { orderId: order._id, requestGroupId: latest.requestGroupId, resolutionStatus, originalSchedulePreserved: true };
    }

    async expireRescheduleRequests() {
        const now = new Date();
        const result = await this.rescheduleRequestModel.updateMany(
            { status: 'CHANGE_REQUESTED', expiresAt: { $lt: now } },
            { $set: { status: 'EXPIRED', respondedAt: now } },
        );
        return { expiredCount: result.modifiedCount };
    }

}