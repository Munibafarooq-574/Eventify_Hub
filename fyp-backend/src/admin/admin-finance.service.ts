import { Currency, currencyOf, currencyMatch, currencySymbol } from '../common/utils/currency';
import { NotificationService } from '../notifications/notifications.service';
// fyp-backend/src/admin/admin-finance.service.ts

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
} from '@nestjs/common';

import {
  InjectModel,
} from '@nestjs/mongoose';

import {
  Model,
  Types,
} from 'mongoose';

import {
  Payment,
} from 'src/schemas/payment.schema';

import {
  Refund,
} from 'src/schemas/refund.schema';

import {
  Payout,
} from 'src/schemas/payout.schema';

import {
  SubscriptionService,
} from '../vendor/growth/subscription/subscription.service';

import {
  VendorSubscription,
} from 'src/schemas/vendor-subscription.schema';

import { VendorOrder } from 'src/schemas/vendor-order.schema';

@Injectable()
export class AdminFinanceService {
  constructor(
    @InjectModel(Payment.name)
    private readonly paymentModel:
      Model<Payment>,

    @InjectModel(Refund.name)
    private readonly refundModel:
      Model<Refund>,

    @InjectModel(Payout.name)
    private readonly payoutModel:
      Model<Payout>,

      @InjectModel(VendorSubscription.name)
    private readonly subscriptionModel:
      Model<VendorSubscription>,
          @InjectModel(VendorOrder.name)
    private readonly vendorOrderModel: Model<VendorOrder>,
    // Reuse the existing centralized subscription service.
    // Do NOT duplicate subscription activation logic here.
    private readonly subscriptionService:
      SubscriptionService,
    @Optional() private readonly notifications?: NotificationService,
  ) {}

    private getFinanceDateRange(
    from?: string,
    to?: string,
  ): { start: Date; end: Date } | null {
    if (!from && !to) {
      return null;
    }

    if (!from || !to) {
      throw new BadRequestException(
        'Both from and to dates are required.',
      );
    }

    const datePattern = /^\d{4}-\d{2}-\d{2}$/;

    if (
      !datePattern.test(from) ||
      !datePattern.test(to)
    ) {
      throw new BadRequestException(
        'Dates must use YYYY-MM-DD format.',
      );
    }

    const start = new Date(`${from}T00:00:00.000Z`);
    const end = new Date(`${to}T00:00:00.000Z`);

    if (
      Number.isNaN(start.getTime()) ||
      Number.isNaN(end.getTime()) ||
      start.toISOString().slice(0, 10) !== from ||
      end.toISOString().slice(0, 10) !== to
    ) {
      throw new BadRequestException(
        'Invalid calendar date.',
      );
    }

    if (start > end) {
      throw new BadRequestException(
        'From date cannot be after to date.',
      );
    }

    // Exclusive upper boundary: includes the entire selected final day.
    end.setUTCDate(end.getUTCDate() + 1);

    return { start, end };
  }
  // =========================================================
  // BOOKING PAYMENTS
  // =========================================================

  private async getDailyFinanceChart(
  range: { start: Date; end: Date } | null,
  currency: Currency = 'PKR',
) {
  const dateFilter = (field: string) =>
    range
      ? {
          [field]: {
            $gte: range.start,
            $lt: range.end,
          },
        }
      : {};

  const [bookings, subscriptions, refunds] = await Promise.all([
    this.paymentModel.aggregate([
      { $match: currencyMatch(currency) },
      {
        $match: {
          status: 'SUCCESS',
          paidAt: { $type: 'date', ...dateFilter('paidAt').paidAt },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$paidAt',
              timezone: 'UTC',
            },
          },
          amount: { $sum: '$amount' },
        },
      },
    ]),

    this.subscriptionModel.aggregate([
      { $match: currencyMatch(currency) },
      {
        $match: {
          paymentStatus: 'paid',
          paymentProvider: {
            $in: ['bank_transfer', 'jazzcash', 'easypaisa'],
          },
          verifiedAt: {
            $type: 'date',
            ...dateFilter('verifiedAt').verifiedAt,
          },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$verifiedAt',
              timezone: 'UTC',
            },
          },
          amount: { $sum: '$amountPaid' },
        },
      },
    ]),

    this.refundModel.aggregate([
      { $match: currencyMatch(currency) },
      {
        $match: {
          status: 'REFUNDED',
          refundedAt: {
            $type: 'date',
            ...dateFilter('refundedAt').refundedAt,
          },
        },
      },
      {
        $group: {
          _id: {
            $dateToString: {
              format: '%Y-%m-%d',
              date: '$refundedAt',
              timezone: 'UTC',
            },
          },
          amount: { $sum: '$refundAmount' },
        },
      },
    ]),
  ]);

  const daily = new Map<
    string,
    {
      date: string;
      bookingCollections: number;
      subscriptionRevenue: number;
      completedRefunds: number;
    }
  >();

  const addAmounts = (
    records: Array<{ _id: string; amount: number }>,
    field:
      | 'bookingCollections'
      | 'subscriptionRevenue'
      | 'completedRefunds',
  ) => {
    for (const record of records) {
      const existing = daily.get(record._id) ?? {
        date: record._id,
        bookingCollections: 0,
        subscriptionRevenue: 0,
        completedRefunds: 0,
      };

      existing[field] = Number(record.amount ?? 0);
      daily.set(record._id, existing);
    }
  };

  addAmounts(bookings, 'bookingCollections');
  addAmounts(subscriptions, 'subscriptionRevenue');
  addAmounts(refunds, 'completedRefunds');

  const sortedDates = Array.from(daily.keys()).sort();

if (!range && sortedDates.length === 0) {
  return [];
}

const start = range
  ? new Date(range.start)
  : new Date(`${sortedDates[0]}T00:00:00.000Z`);

const end = range
  ? new Date(range.end.getTime() - 1)
  : new Date(`${sortedDates[sortedDates.length - 1]}T00:00:00.000Z`);

const result = [];

for (
  const current = new Date(start);
  current <= end;
  current.setUTCDate(current.getUTCDate() + 1)
) {
  const date = current.toISOString().slice(0, 10);

  result.push(
    daily.get(date) ?? {
      date,
      bookingCollections: 0,
      subscriptionRevenue: 0,
      completedRefunds: 0,
    },
  );
}

return result;
}

  private async getCollectedCommission(
    range: { start: Date; end: Date } | null,
  currency: Currency = 'PKR',
  ): Promise<number> {
    const results = await this.paymentModel.aggregate([
      { $match: currencyMatch(currency) },
      {
        $match: {
          status: 'SUCCESS',
          ...(range
            ? {
                paidAt: {
                  $gte: range.start,
                  $lt: range.end,
                },
              }
            : {}),
        },
      },
      {
        $group: {
          _id: '$vendorOrderId',
          collectedAmount: {
            $sum: '$amount',
          },
        },
      },
      {
        $lookup: {
          from: this.vendorOrderModel.collection.name,
          localField: '_id',
          foreignField: '_id',
          as: 'vendorOrder',
        },
      },
      {
        $unwind: '$vendorOrder',
      },
      {
        $project: {
          commission: {
            $cond: [
              {
                $gt: ['$vendorOrder.price', 0],
              },
              {
                $multiply: [
                  {
                    $min: [
                      {
                        $divide: [
                          '$collectedAmount',
                          '$vendorOrder.price',
                        ],
                      },
                      1,
                    ],
                  },
                  {
                    $ifNull: [
                      '$vendorOrder.commissionAmount',
                      0,
                    ],
                  },
                ],
              },
              0,
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          total: {
            $sum: '$commission',
          },
        },
      },
    ]);

    return Number(results[0]?.total ?? 0);
  }

    async getFinanceOverview(from?: string, to?: string, selectedCurrency?: string) {
    const currency = currencyOf(selectedCurrency);
    const range = this.getFinanceDateRange(from, to);

  const bookingDateMatch = range
  ? {
      $or: [
        {
          status: 'SUCCESS',
          paidAt: {
            $gte: range.start,
            $lt: range.end,
          },
        },
        {
          status: { $ne: 'SUCCESS' },
          createdAt: {
            $gte: range.start,
            $lt: range.end,
          },
        },
      ],
    }
  : {};
      const [
  bookingPayments,
  subscriptionPayments,
  refunds,
  collectedCommission,
  dailyChart,
  subscriptionRevenueByPlan,
] = await Promise.all([
        this.paymentModel.aggregate([
      { $match: currencyMatch(currency) },
      {
        $match: bookingDateMatch,
      },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          amount: { $sum: '$amount' },
        },
      },
    ]),

        this.subscriptionModel.aggregate([
      { $match: currencyMatch(currency) },
            {
        $match: range
          ? {
              $or: [
                {
                  paymentStatus: 'paid',
                  verifiedAt: {
                    $gte: range.start,
                    $lt: range.end,
                  },
                },
                {
                  paymentStatus: { $ne: 'paid' },
                  createdAt: {
                    $gte: range.start,
                    $lt: range.end,
                  },
                },
              ],
            }
          : {},
      },
  {
    $group: {
      _id: '$paymentStatus',
      count: {
        $sum: {
          $cond: [
            {
              $or: [
                { $ne: ['$paymentStatus', 'paid'] },
                {
                  $and: [
                    { $eq: [{ $type: '$verifiedAt' }, 'date'] },
                    {
                      $in: [
                        '$paymentProvider',
                        ['bank_transfer', 'jazzcash', 'easypaisa'],
                      ],
                    },
                  ],
                },
              ],
            },
            1,
            0,
          ],
        },
      },
      amount: {
        $sum: {
          $cond: [
            {
              $and: [
                { $eq: ['$paymentStatus', 'paid'] },
                { $ne: ['$verifiedAt', null] },
                {
                  $in: [
                    '$paymentProvider',
                    ['bank_transfer', 'jazzcash', 'easypaisa'],
                  ],
                },
              ],
            },
            '$amountPaid',
            {
              $cond: [
                { $eq: ['$paymentStatus', 'paid'] },
                0,
                '$amountDue',
              ],
            },
          ],
        },
      },
    },
  },
]),

          this.refundModel.aggregate([
      { $match: currencyMatch(currency) },
  {
    $match: range
      ? {
          $or: [
            {
              status: 'REFUNDED',
              refundedAt: {
                $gte: range.start,
                $lt: range.end,
              },
            },
            {
              status: { $ne: 'REFUNDED' },
              createdAt: {
                $gte: range.start,
                $lt: range.end,
              },
            },
          ],
        }
      : {},
  },
  {
    $group: {
      _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$refundAmount' },
          },
        },
      ]),

   this.getCollectedCommission(range, currency),
this.getDailyFinanceChart(range, currency),

this.subscriptionModel.aggregate([
      { $match: currencyMatch(currency) },
  {
    $match: {
      paymentStatus: 'paid',
      paymentProvider: {
        $in: ['bank_transfer', 'jazzcash', 'easypaisa'],
      },
      verifiedAt: {
        $type: 'date',
        ...(range
          ? {
              $gte: range.start,
              $lt: range.end,
            }
          : {}),
      },
      plan: {
        $in: ['basic', 'growth', 'premium'],
      },
    },
  },
  {
    $group: {
      _id: '$plan',
      paidTransactions: { $sum: 1 },
      revenue: { $sum: '$amountPaid' },
    },
  },
]),
]);

  const getStats = (
    records: Array<{
      _id: string;
      count: number;
      amount: number;
    }>,
    status: string,
  ) => {
    const record = records.find(
      (item) => item._id === status,
    );

    return {
      count: record?.count ?? 0,
      amount: record?.amount ?? 0,
    };
  };

  const bookingSuccessful = getStats(
    bookingPayments,
    'SUCCESS',
  );

  const bookingPending = getStats(
    bookingPayments,
    'PENDING',
  );

  const bookingFailed = getStats(
    bookingPayments,
    'FAILED',
  );

  const subscriptionPaid = getStats(
    subscriptionPayments,
    'paid',
  );

  const subscriptionPending = getStats(
    subscriptionPayments,
    'pending',
  );

  const subscriptionFailed = getStats(
    subscriptionPayments,
    'failed',
  );

  const completedRefunds = getStats(
    refunds,
    'REFUNDED',
  );

  const pendingRefunds = getStats(
    refunds,
    'PENDING',
  );

  const processingRefunds = getStats(
    refunds,
    'PROCESSING',
  );

  const grossTransactions =
    bookingSuccessful.amount +
    subscriptionPaid.amount;

  const netTransactions =
    grossTransactions -
    completedRefunds.amount;

  const getPlanRevenue = (plan: string) => {
  const record = subscriptionRevenueByPlan.find(
    (item) => item._id === plan,
  );

  return {
    paidTransactions: record?.paidTransactions ?? 0,
    revenue: record?.revenue ?? 0,
  };
};

return {
  currency,

  dailyChart,

  subscriptionRevenueByPlan: {
    basic: getPlanRevenue('basic'),
    growth: getPlanRevenue('growth'),
    premium: getPlanRevenue('premium'),
  },

  bookingPayments: {
      successful: bookingSuccessful,
      pending: bookingPending,
      failed: bookingFailed,
    },

    subscriptionPayments: {
      paid: subscriptionPaid,
      pending: subscriptionPending,
      failed: subscriptionFailed,
    },

    refunds: {
      completed: completedRefunds,
      pending: pendingRefunds,
      processing: processingRefunds,
    },

    summary: {
      bookingPaymentsCollected:
        bookingSuccessful.amount,

      subscriptionRevenue:
        subscriptionPaid.amount,

      grossTransactions,

      completedRefunds:
        completedRefunds.amount,

      netTransactions,

      platformRevenue:
      subscriptionPaid.amount,
      collectedCommission,
    },
  };
}
async getRecentTransactions(filters: {
  from?: string;
  to?: string;
  status?: string;
  type?: string;
  search?: string;
  page?: string;
  limit?: string;
}) {
  const range = this.getFinanceDateRange(
    filters.from,
    filters.to,
  );

  const page = Number(filters.page ?? 1);
  const limit = Number(filters.limit ?? 20);

  if (
    !Number.isInteger(page) ||
    page < 1 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new BadRequestException(
      'Page must be >= 1 and limit must be between 1 and 100.',
    );
  }

  const type = (filters.type || 'ALL').toUpperCase();
  const status = (filters.status || 'ALL').toUpperCase();
  const search = (filters.search || '').trim();

  if (
    !['ALL', 'BOOKING_PAYMENT', 'SUBSCRIPTION_PAYMENT'].includes(type)
  ) {
    throw new BadRequestException('Invalid transaction type.');
  }

  if (
    !['ALL', 'PENDING', 'SUCCESS', 'PAID', 'FAILED'].includes(status)
  ) {
    throw new BadRequestException('Invalid payment status.');
  }

  if (search.length > 100) {
    throw new BadRequestException('Search is too long.');
  }

  const { Types } = await import('mongoose');

  const searchId = /^[a-fA-F0-9]{24}$/.test(search)
  ? new Types.ObjectId(search)
  : null;

  const bookingMatch: Record<string, any> = {};
  const subscriptionMatch: Record<string, any> = {
    paymentStatus: {
      $in: ['pending', 'paid', 'failed'],
    },
    paymentProvider: {
      $in: ['bank_transfer', 'jazzcash', 'easypaisa'],
    },
  };

  if (range) {
  const dateCondition = {
    $gte: range.start,
    $lt: range.end,
  };

  bookingMatch.$expr = {
    $and: [
      {
        $gte: [
          { $ifNull: ['$paidAt', '$createdAt'] },
          range.start,
        ],
      },
      {
        $lt: [
          { $ifNull: ['$paidAt', '$createdAt'] },
          range.end,
        ],
      },
    ],
  };

  subscriptionMatch.$expr = {
    $and: [
      {
        $gte: [
          { $ifNull: ['$verifiedAt', '$createdAt'] },
          range.start,
        ],
      },
      {
        $lt: [
          { $ifNull: ['$verifiedAt', '$createdAt'] },
          range.end,
        ],
      },
    ],
  };
}
if (status !== 'ALL') {
  bookingMatch.status =
    status === 'PAID' || status === 'SUCCESS'
      ? 'SUCCESS'
      : status;

  subscriptionMatch.paymentStatus =
    status === 'PAID' || status === 'SUCCESS'
      ? 'paid'
      : status.toLowerCase();
}

  if (search) {
    bookingMatch.$or = [
      ...(searchId
        ? [
            { _id: searchId },
            { orderId: searchId },
            { vendorOrderId: searchId },
            { vendorId: searchId },
            { organizerId: searchId },
          ]
        : []),
      { transactionRef: search },
    ];

    subscriptionMatch.$or = [
      ...(searchId
        ? [
            { _id: searchId },
            { vendorId: searchId },
          ]
        : []),
      { paymentReference: search },
    ];
  }

  const bookingPipeline: any[] = [
    { $match: bookingMatch },
    {
      $project: {
        _id: 1,
        currency: { $ifNull: ['$currency', 'PKR'] },
        transactionId: { $toString: '$_id' },
        transactionDate: {
          $ifNull: ['$paidAt', '$createdAt'],
        },
        vendorId: 1,
        clientId: '$organizerId',
        transactionType: {
          $literal: 'BOOKING_PAYMENT',
        },
        paymentMethod: '$method',
        amount: '$amount',
        status: 1,
        reference: '$transactionRef',
        orderId: 1,
      },
    },
  ];

  const subscriptionPipeline: any[] = [
    { $match: subscriptionMatch },
    {
      $project: {
        _id: 1,
        currency: { $ifNull: ['$currency', 'PKR'] },
        transactionId: { $toString: '$_id' },
        transactionDate: {
          $ifNull: ['$verifiedAt', '$createdAt'],
        },
        vendorId: 1,
        clientId: { $literal: null },
        transactionType: {
          $literal: 'SUBSCRIPTION_PAYMENT',
        },
        paymentMethod: '$paymentProvider',
        amount: {
          $cond: [
            { $eq: ['$paymentStatus', 'paid'] },
            '$amountPaid',
            '$amountDue',
          ],
        },
        status: {
          $toUpper: '$paymentStatus',
        },
        reference: '$paymentReference',
        orderId: { $literal: null },
      },
    },
  ];

  const includeBookings = type !== 'SUBSCRIPTION_PAYMENT';
  const includeSubscriptions = type !== 'BOOKING_PAYMENT';

  const pipeline: any[] = includeBookings
  ? [...bookingPipeline]
  : [
      { $match: { _id: { $exists: false } } },
      {
        $unionWith: {
          coll: this.subscriptionModel.collection.name,
          pipeline: subscriptionPipeline,
        },
      },
    ];

  if (includeBookings && includeSubscriptions) {
    pipeline.push({
      $unionWith: {
        coll: this.subscriptionModel.collection.name,
        pipeline: subscriptionPipeline,
      },
    });
  }

  pipeline.push(
    {
      $sort: {
        transactionDate: -1,
        _id: -1,
      },
    },
    {
      $facet: {
        metadata: [{ $count: 'total' }],
        data: [
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $lookup: {
              from: 'users',
              localField: 'vendorId',
              foreignField: '_id',
              as: 'vendor',
              pipeline: [
                {
                  $project: {
                    name: 1,
                  },
                },
              ],
            },
          },
          {
            $lookup: {
              from: 'users',
              localField: 'clientId',
              foreignField: '_id',
              as: 'client',
              pipeline: [
                {
                  $project: {
                    name: 1,
                  },
                },
              ],
            },
          },
          {
            $project: {
              _id: 0,
              currency: 1,
              transactionId: 1,
              transactionDate: 1,
              transactionType: 1,
              paymentMethod: 1,
              amount: 1,
              status: 1,
              reference: 1,
              orderId: 1,
              vendorId: {
                $toString: '$vendorId',
              },
              clientId: {
                $cond: [
                  { $ne: ['$clientId', null] },
                  { $toString: '$clientId' },
                  null,
                ],
              },
              vendorName: {
                $arrayElemAt: ['$vendor.name', 0],
              },
              clientName: {
                $arrayElemAt: ['$client.name', 0],
              },
            },
          },
        ],
      },
    },
  );

  const [result] = await this.paymentModel.aggregate(pipeline);

  const total = result?.metadata?.[0]?.total ?? 0;

  return {
    data: result?.data ?? [],
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}
  async getPayments(
    status?: string,
    limit = 20,
    skip = 0,
  ) {
    const normalizedStatus =
      status &&
      status !== 'ALL'
        ? status.toUpperCase()
        : undefined;

    const query:
      Record<string, unknown> =
      normalizedStatus
        ? {
            status:
              normalizedStatus,
          }
        : {};

    const payments =
      await this.paymentModel
        .find(query)
        .populate(
  'vendorOrderId',
  'serviceName price finalAmount downPaymentType downPaymentPercentage downPaymentAmount remainingAmount paymentStatus status',
)
        .populate(
          'organizerId',
          'name email phone_number',
        )
        .populate(
          'vendorId',
          'name email phone_number',
        )
        .sort({
          createdAt: -1,
        })
        .skip(
          Number(skip),
        )
        .limit(
          Number(limit),
        )
        .lean();

    const remainingGroupIds = payments.filter(payment => payment.type === 'REMAINING' && payment.checkoutGroupId)
      .map(payment => payment.checkoutGroupId);
    const groupAllocations = remainingGroupIds.length ? await this.paymentModel.find({
      checkoutGroupId: { $in: remainingGroupIds }, type: 'REMAINING',
    }).select('checkoutGroupId amount').sort({ _id: 1 }).lean() : [];
    const paymentGroups = new Map<string, { firstId: string; cents: number; count: number }>();
    for (const allocation of groupAllocations) {
      const id = String(allocation.checkoutGroupId);
      const group = paymentGroups.get(id) ?? { firstId: String(allocation._id), cents: 0, count: 0 };
      group.cents += Math.round(allocation.amount * 100);
      group.count++;
      paymentGroups.set(id, group);
    }

    const vendorOrderIds =
      payments
        .map(
          (payment: any) =>
            payment.vendorOrderId
              ?._id,
        )
        .filter(Boolean);

    const successfulPayments = vendorOrderIds.length
      ? await this.paymentModel.find({ vendorOrderId: { $in: vendorOrderIds }, status: 'SUCCESS' })
        .select('vendorOrderId amount').lean()
      : [];
    // Count a successful allocation visible in either read once, by its own payment ID.
    const successfulById = new Map(successfulPayments.map(payment => [String(payment._id), payment]));
    for (const payment of payments) {
      if (payment.status === 'SUCCESS' && payment.vendorOrderId?._id) {
        successfulById.set(String(payment._id), { ...payment, vendorOrderId: payment.vendorOrderId._id } as any);
      }
    }
    const paidMap = new Map<string, number>();
    for (const payment of successfulById.values()) {
      const key = String(payment.vendorOrderId);
      paidMap.set(key, (paidMap.get(key) ?? 0) + Number(payment.amount || 0));
    }

    return payments.map(
      (payment: any) => {
        const vendorOrder =
          payment.vendorOrderId;

        const vendorOrderId =
          String(
            vendorOrder?._id ??
              payment.vendorOrderId ??
              '',
          );

        const totalBookingAmount =
  Number(
    vendorOrder?.finalAmount ??
      vendorOrder?.price ??
      0,
  );

        const paidSoFar =
          paidMap.get(
            vendorOrderId,
          ) ?? 0;

        const outstandingAmount =
          Math.max(
            totalBookingAmount -
              paidSoFar,
            0,
          );

        const group = paymentGroups.get(String(payment.checkoutGroupId));
        return {
          ...(group ? { combinedPayment: { amount: group.cents / 100, count: group.count,
            canResolve: group.firstId === String(payment._id) } } : {}),
          currency: currencyOf(payment),
          paymentId:
            String(
              payment._id,
            ),

          vendorOrderId,

          orderId:
            String(
              payment.orderId ??
                '',
            ),

          client:
            payment.organizerId
              ? {
                  id: String(
                    payment
                      .organizerId
                      ._id,
                  ),

                  name:
                    payment
                      .organizerId
                      .name ??
                    'Unknown Client',

                  email:
                    payment
                      .organizerId
                      .email ??
                    null,

                  phone:
                    payment
                      .organizerId
                      .phone_number ??
                    null,
                }
              : null,

          vendor:
            payment.vendorId
              ? {
                  id: String(
                    payment
                      .vendorId
                      ._id,
                  ),

                  name:
                    payment
                      .vendorId
                      .name ??
                    'Unknown Vendor',

                  email:
                    payment
                      .vendorId
                      .email ??
                    null,

                  phone:
                    payment
                      .vendorId
                      .phone_number ??
                    null,
                }
              : null,

          booking:
            vendorOrder
              ? {
                  serviceName:
                    vendorOrder
                      .serviceName ??
                    'N/A',

                  bookingStatus:
                    vendorOrder
                      .status ??
                    null,

                  totalAmount:
                    totalBookingAmount,

                  downPaymentType:
                    vendorOrder
                      .downPaymentType ??
                    null,

                  downPaymentPercentage:
                    vendorOrder
                      .downPaymentPercentage ??
                    null,

                  downPaymentAmount:
                    Number(
                      vendorOrder
                        .downPaymentAmount ??
                        0,
                    ),

                  configuredRemainingAmount:
                    Number(
                      vendorOrder
                        .remainingAmount ??
                        0,
                    ),

                  paymentStatus:
                    paidSoFar > 0 && ['PAYMENT_REQUIRED', 'PAYMENT_FAILED'].includes(vendorOrder.paymentStatus)
                      ? (outstandingAmount === 0 ? 'PAID' : 'PARTIALLY_PAID')
                      : vendorOrder.paymentStatus ?? null,
                }
              : null,

          type:
            payment.type,

          amount:
            Number(
              payment.amount ??
                0,
            ),

          paidSoFar,

          outstandingAmount,

          status:
            payment.status,

          method:
            payment.method ??
            null,

          transactionRef:
            payment.transactionRef ??
            null,

          paidAt:
            payment.paidAt ??
            null,

          failureReason:
            payment.failureReason ??
            null,

          createdAt:
            payment.createdAt ??
            null,

          updatedAt:
            payment.updatedAt ??
            null,
        };
      },
    );
  }

  // =========================================================
  // REFUNDS
  // =========================================================

  async getRefunds(
    status?: string,
    limit = 20,
    skip = 0,
  ) {
    const normalizedStatus =
      status &&
      status !== 'ALL'
        ? status.toUpperCase()
        : undefined;

    const query:
      Record<string, unknown> =
      normalizedStatus
        ? {
            status:
              normalizedStatus,
          }
        : {};

    const refunds =
      await this.refundModel
        .find(query)
        .populate(
          'vendorOrderId',
          'serviceName price status cancellationReason cancelledBy cancelledAt',
        )
        .populate(
          'organizerId',
          'name email phone_number',
        )
        .populate(
          'vendorId',
          'name email phone_number',
        )
        .sort({
          createdAt: -1,
        })
        .skip(
          Number(skip),
        )
        .limit(
          Number(limit),
        )
        .lean();

    return refunds.map(
      (refund: any) => ({
        currency: currencyOf(refund),
        refundId:
          String(
            refund._id,
          ),

        vendorOrderId:
          String(
            refund.vendorOrderId
              ?._id ??
              refund.vendorOrderId ??
              '',
          ),

        orderId:
          String(
            refund.orderId ??
              '',
          ),

        client:
          refund.organizerId
            ? {
                id: String(
                  refund
                    .organizerId
                    ._id,
                ),

                name:
                  refund
                    .organizerId
                    .name ??
                  'Unknown Client',

                email:
                  refund
                    .organizerId
                    .email ??
                  null,

                phone:
                  refund
                    .organizerId
                    .phone_number ??
                  null,
              }
            : null,

        vendor:
          refund.vendorId
            ? {
                id: String(
                  refund
                    .vendorId
                    ._id,
                ),

                name:
                  refund
                    .vendorId
                    .name ??
                  'Unknown Vendor',

                email:
                  refund
                    .vendorId
                    .email ??
                  null,

                phone:
                  refund
                    .vendorId
                    .phone_number ??
                  null,
              }
            : null,

        booking:
          refund.vendorOrderId
            ? {
                serviceName:
                  refund
                    .vendorOrderId
                    .serviceName ??
                  'N/A',

                totalAmount:
                  Number(
                    refund
                      .vendorOrderId
                      .price ??
                      0,
                  ),

                status:
                  refund
                    .vendorOrderId
                    .status ??
                  null,

                cancelledBy:
                  refund
                    .vendorOrderId
                    .cancelledBy ??
                  null,

                cancelledAt:
                  refund
                    .vendorOrderId
                    .cancelledAt ??
                  null,

                cancellationReason:
                  refund
                    .vendorOrderId
                    .cancellationReason ??
                  null,
              }
            : null,

        amountPaid:
          Number(
            refund.amountPaid ??
              0,
          ),

        refundAmount:
          Number(
            refund.refundAmount ??
              0,
          ),

        withheldAmount:
          Number(
            refund.withheldAmount ??
              0,
          ),

        initiatedBy:
          refund.initiatedBy,

        daysBeforeEvent:
          Number(
            refund.daysBeforeEvent ??
              0,
          ),

        cancellationPolicyApplied:
          refund
            .cancellationPolicyApplied,

        status:
          refund.status,

        closedAt: refund.closedAt ?? null,
        closedBy: refund.closedBy ? String(refund.closedBy) : null,

        processedAt:
          refund.processedAt ??
          null,

        refundedAt:
          refund.refundedAt ??
          refund.paidAt ??
          null,

        rejectedAt:
          refund.rejectedAt ??
          null,

        notes:
          refund.notes ??
          null,

        createdAt:
          refund.createdAt ??
          null,

        updatedAt:
          refund.updatedAt ??
          null,
      }),
    );
  }

  async updateRefundStatus(
    refundId: string,
    status: 'PENDING' | 'PROCESSING' | 'REFUNDED' | 'REJECTED' | 'NO_REFUND_DUE',
    adminId?: string,
    rejectionReason?: string,
  ) {
    if (!Types.ObjectId.isValid(refundId)) throw new BadRequestException('Invalid refund ID.');
    if (!['PENDING', 'PROCESSING', 'REFUNDED', 'REJECTED', 'NO_REFUND_DUE'].includes(status)) {
      throw new BadRequestException('Invalid refund status.');
    }
    const refund = await this.refundModel.findById(refundId);
    if (!refund) return null;
    const amount = refund.refundAmount;
    if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
      throw new ConflictException('Invalid refund amount. Review the financial record before updating.');
    }
    if (status === 'NO_REFUND_DUE' && amount !== 0) {
      throw new ConflictException('A positive refund cannot be closed as no refund due.');
    }
    if (amount === 0 && ['PROCESSING', 'REFUNDED', 'REJECTED'].includes(status)) {
      throw new ConflictException('No refund is due. Use Close case instead of processing, refunding or rejecting it.');
    }
    if (refund.status === status) return refund;
    if (['REFUNDED', 'NO_REFUND_DUE'].includes(refund.status)) {
      throw new ConflictException('This refund case is already closed.');
    }
    if (status === 'REFUNDED' && refund.status !== 'PROCESSING') {
      throw new ConflictException('Process and verify repayment before confirming the refund.');
    }
    const reason = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';
    if (status === 'REJECTED' && (!reason || reason.length > 500)) {
      throw new BadRequestException('A client-facing rejection reason between 1 and 500 characters is required.');
    }
    const now = new Date();
    const changes: Record<string, unknown> = { status, rejectionReason: status === 'REJECTED' ? reason : null };
    if (status === 'NO_REFUND_DUE') {
      if (!adminId || !Types.ObjectId.isValid(adminId)) throw new BadRequestException('Authenticated Admin identity is required to close the case.');
      Object.assign(changes, { closedAt: now, closedBy: new Types.ObjectId(adminId), refundedAt: null, rejectedAt: null, paidAt: null });
    } else if (status === 'PENDING') {
      Object.assign(changes, { processedAt: null, refundedAt: null, rejectedAt: null });
    } else if (status === 'PROCESSING') {
      Object.assign(changes, { processedAt: now, refundedAt: null, rejectedAt: null });
    } else if (status === 'REFUNDED') {
      Object.assign(changes, { refundedAt: now, rejectedAt: null });
    } else if (status === 'REJECTED') {
      Object.assign(changes, { rejectedAt: now, refundedAt: null });
    }
    const updated = await this.refundModel.findOneAndUpdate(
      { _id: refund._id, status: refund.status, refundAmount: amount },
      { $set: changes }, { new: true, runValidators: true },
    );
    if (!updated) throw new ConflictException('Refund changed. Refresh before updating it.');
    const messages: Record<string, string> = {
      PENDING: 'Your refund request is pending review.',
      PROCESSING: 'Your refund is being processed. Repayment has not yet been confirmed.',
      REFUNDED: 'Your refund settlement has been confirmed.',
      REJECTED: `Your refund request was rejected. Reason: ${reason}`,
      NO_REFUND_DUE: 'Your case is closed. No refund is due under the recorded cancellation policy.',
    };
    const recipients = [...new Set([updated.organizerId, updated.vendorId].filter(Boolean).map(String))];
    for (const recipient of recipients) {
      if (!this.notifications) break;
      const vendorRecipient = recipient === String(updated.vendorId);
      const reference = `Booking ${String(updated.vendorOrderId).slice(-8).toUpperCase()}`;
      const amountLabel = status === 'REJECTED' ? 'Requested refund' : 'Refund amount';
      const message = vendorRecipient
        ? `Admin refund update: ${status === 'REJECTED' ? `Rejected. Reason: ${reason}` : status}.`
        : messages[status];
      try {
        await this.notifications.notifyUser(recipient, 'Refund update',
          `${reference}: ${message} ${amountLabel}: ${currencySymbol(updated.currency)} ${amount.toLocaleString('en-PK')}. Open booking history for details.`, 'REFUND_UPDATE',
          { orderId: updated.orderId ? String(updated.orderId) : undefined, vendorOrderId: String(updated.vendorOrderId) });
      } catch { /* A notification failure cannot undo the decision or block the other recipient. */ }
    }
    return updated;
  }

  // =========================================================
  // SUBSCRIPTION PAYMENTS
  // =========================================================

  async getSubscriptionPayments(
    status?: string,
    plan?: string,
    limit = 20,
    skip = 0,
  ) {
    return this.subscriptionService
      .getAdminSubscriptionPayments(
        status,
        plan,
        limit,
        skip,
      );
  }

  async reviewSubscriptionPayment(
    subscriptionId: string,

    decision:
      | 'PAID'
      | 'FAILED',

    adminId: string,

    reason?: string,
  ) {
    return this.subscriptionService
      .reviewSubscriptionPayment(
        subscriptionId,
        decision,
        adminId,
        reason,
      );
  }

  // =========================================================
  // LEGACY PAYOUTS
  // =========================================================
  // Preserved for now.
  // Current subscription-only platform revenue model
  // does not require platform booking payouts.

  async getPayouts(
    status?: string,
    limit = 20,
    skip = 0,
  ) {
    const query:
      Record<string, unknown> =
      status &&
      status !== 'ALL'
        ? {
            status:
              status.toUpperCase(),
          }
        : {};

    return this.payoutModel
      .find(query)
      .populate(
        'vendorId',
        'name contactDetails',
      )
      .populate(
        'vendorOrderId',
        'serviceName',
      )
      .sort({
        createdAt: -1,
      })
      .skip(
        Number(skip),
      )
      .limit(
        Number(limit),
      )
      .lean();
  }
}