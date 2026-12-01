import { FeatureAccessService } from 'src/vendor/growth/feature-access.service';

import { Test, TestingModule } from '@nestjs/testing';
import { ReviewsService } from './reviews.service';
import { getModelToken } from '@nestjs/mongoose';
import { Order } from 'src/schemas/order.schema';
import { VendorOrder } from 'src/schemas/vendor-order.schema';
import { Review, ReviewMediaType } from 'src/schemas/review.schema';
import { Types } from 'mongoose';

const mockReviewModel = {
    create: jest.fn(),
    find: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn(),
    select: jest.fn().mockReturnThis(),
    countDocuments: jest.fn().mockResolvedValue(0),
    aggregate: jest.fn().mockReturnThis(),
    exec: jest.fn(),
};

const bookingId = new Types.ObjectId();
const orderModel = { distinct: jest.fn() };
const vendorOrderModel = { exists: jest.fn() };

describe('ReviewsService', () => {
    let service: ReviewsService;

    beforeEach(async () => {
        jest.clearAllMocks();
        orderModel.distinct.mockResolvedValue([bookingId]);
        vendorOrderModel.exists.mockResolvedValue({ _id: bookingId });
        mockReviewModel.countDocuments.mockResolvedValue(0);
        const module: TestingModule = await Test.createTestingModule({
            providers: [
                ReviewsService,
                { provide: FeatureAccessService, useValue: {} },
                { provide: getModelToken(Review.name), useValue: mockReviewModel },
                { provide: getModelToken(Order.name), useValue: orderModel },
                { provide: getModelToken(VendorOrder.name), useValue: vendorOrderModel },
            ],
        }).compile();

        service = module.get<ReviewsService>(ReviewsService);
    });

    it('should be defined', () => {
        expect(service).toBeDefined();
    });

    it.each([
        ['Late.', 1, []],
        ['Nice!', 5, []],
        ['I will kill you.', 1, ['ABUSE_OR_THREATS']],
        ['Call 0300-1234567', 5, ['PRIVATE_INFORMATION']],
        ['Use my promo code at https://example.com', 5, ['SPAM_OR_PROMOTION']],
        ['Unrelated to this booking', 3, ['UNRELATED_CONTENT']],
        ['CNIC: 12345-1234567-1', 3, ['PRIVATE_INFORMATION']],
    ])('sets the correct flags for "%s"', async (reviewText, rating, flagReasons) => {
        const userId = new Types.ObjectId();
        const vendorId = new Types.ObjectId();
        await service.createReview(userId.toHexString(), { vendorId: vendorId.toHexString(), rating, reviewText });

        expect(vendorOrderModel.exists).toHaveBeenCalledWith({
            vendorId, orderId: { $in: [bookingId] }, status: 'completed',
        });
        expect(mockReviewModel.create).toHaveBeenCalledWith(expect.objectContaining({
            status: flagReasons.length ? 'pending' : 'visible',
            flagReasons,
        }));
    });

    it('holds media, unverified bookings and rapid submissions for review', async () => {
        vendorOrderModel.exists.mockResolvedValue(null);
        mockReviewModel.countDocuments.mockResolvedValue(3);
        await service.createReview(new Types.ObjectId().toHexString(), {
            vendorId: new Types.ObjectId().toHexString(),
            rating: 5,
            reviewText: 'Good service',
            media: [{ type: ReviewMediaType.IMAGE, url: 'https://example.com/photo.jpg' }],
        });

        expect(mockReviewModel.create).toHaveBeenCalledWith(expect.objectContaining({
            status: 'pending',
            flagReasons: ['MULTIPLE_REVIEWS_SHORT_TIME', 'BOOKING_NOT_VERIFIED', 'MEDIA_REQUIRES_REVIEW'],
        }));
    });

    it('only reads private moderation statuses belonging to the authenticated reviewer', async () => {
        const userId = new Types.ObjectId();
        const vendorId = new Types.ObjectId();
        await service.getMyModeratedReviews(userId.toHexString(), vendorId.toHexString());
        expect(mockReviewModel.find).toHaveBeenCalledWith({
            userId, vendorId, status: { $in: ['pending', 'hidden', 'rejected'] },
        });
    });

    it('should get vendor reviews', async () => {
        const mockData = [{ message: 'Great', rating: 5 }];
        mockReviewModel.lean.mockResolvedValue(mockData);
        mockReviewModel.countDocuments.mockResolvedValueOnce(1);

        const vendorId = new Types.ObjectId().toHexString();
        const reviews = await service.getVendorReviews({
  vendorId,
});
        expect(mockReviewModel.find).toHaveBeenCalledWith({
            vendorId: new Types.ObjectId(vendorId),
            $or: [{ status: 'visible' }, { status: { $exists: false } }],
        });
        expect(reviews).toEqual({ reviews: mockData, page: 1, limit: 20, total: 1, hasMore: false });
    });

    it('should return top vendors', async () => {
        const topVendors = [{ vendorId: 'v1', averageRating: 4.5 }];
        mockReviewModel.exec.mockResolvedValue(topVendors);

        const result = await service.getTopVendorsByRating();
        expect(result).toEqual(topVendors);
    });
});
