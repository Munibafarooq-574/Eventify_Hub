import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ReviewMediaDto } from './dto/create-review.dto';
import { MarketplaceGuard } from '../city/marketplace.guard';
import { FileUploadService } from 'src/file-upload/file-upload.service';
import { Test, TestingModule } from '@nestjs/testing';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

const mockReviewsService = {
    createReview: jest.fn(),
    getVendorReviews: jest.fn(),
    getMyModeratedReviews: jest.fn(),
    getTopVendorsByRating: jest.fn(),
};

describe('ReviewsController', () => {
    let controller: ReviewsController;
    const upload = jest.fn().mockResolvedValue(['https://example.test/photo.jpg']);

    beforeEach(async () => {
        upload.mockClear();
        const module: TestingModule = await Test.createTestingModule({
            controllers: [ReviewsController],
            providers: [
                { provide: ReviewsService, useValue: mockReviewsService },
                { provide: FileUploadService, useValue: { uploadMultipleFiles: upload } },
            ],
        }).overrideGuard(MarketplaceGuard).useValue({ canActivate: () => true }).compile();

        controller = module.get<ReviewsController>(ReviewsController);
    });

    it('should be defined', () => {
        expect(controller).toBeDefined();
    });

    it('accepts photo uploads and rejects a video disguised as a JPEG', async () => {
        const request = { user: { role: 'Client' } };
        const photo = { mimetype: 'image/jpeg', buffer: Buffer.from([255, 216, 255]) } as Express.Multer.File;
        const mislabeled = { mimetype: 'image/jpeg', buffer: Buffer.from('0000ftypmp42') } as Express.Multer.File;
        await expect(controller.uploadReviewMedia(request, [photo])).resolves.toMatchObject({ urls: ['https://example.test/photo.jpg'] });
        await expect(controller.uploadReviewMedia(request, [mislabeled])).rejects.toThrow('Only JPG, PNG and WEBP photos');
        expect(upload).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['image', 'https://example.test/photo.jpg', true],
        ['video', 'https://example.test/clip.mp4', false],
        ['image', 'https://example.test/clip.MOV?source=test', false],
    ])('validates a submitted %s attachment (%s)', async (type, url, accepted) => {
        const errors = await validate(plainToInstance(ReviewMediaDto, { type, url }));
        expect(errors.length === 0).toBe(accepted);
    });

    it('should create review (POST)', async () => {
        const dto = { vendorId: 'v1', rating: 5, reviewText: 'Great' };
        mockReviewsService.createReview.mockResolvedValue({ ...dto });

        const result = await controller.create({ user: { id: 'u1', role: 'client' }, query: { userId: 'u2' } }, dto);
        expect(mockReviewsService.createReview).toHaveBeenCalledWith('u1', dto);
        expect(result.rating).toBe(5);
    });

    it('rejects submissions made by a vendor', async () => {
        const dto = { vendorId: 'v1', rating: 5, reviewText: 'Great' };
        await expect(controller.create({ user: { id: 'u1', role: 'vendor' } }, dto))
            .rejects.toThrow('Only clients can submit reviews.');
    });

    it('requests private statuses for the authenticated user', () => {
        controller.getMyModeratedReviews({ user: { id: 'u1' } }, 'v1');
        expect(mockReviewsService.getMyModeratedReviews).toHaveBeenCalledWith('u1', 'v1');
    });

    it('should get vendor reviews (GET /reviews)', async () => {
        const data = [{ message: 'Awesome' }];
        mockReviewsService.getVendorReviews.mockResolvedValue(data);

        const result = await controller.getReviews({
  vendorId: 'vendor123',
});
        expect(result).toEqual(data);
    });

    it('should get top vendors (GET /top-vendors)', async () => {
        const top = [{ vendorId: 'v1', averageRating: 4.8 }];
        mockReviewsService.getTopVendorsByRating.mockResolvedValue(top);

        const result = await controller.getTopVendors();
        expect(result).toEqual(top);
    });
});
