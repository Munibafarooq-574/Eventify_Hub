import { Types } from "mongoose";
import { ReviewModerationStatus as Status } from "src/schemas/review.schema";
import { AdminReviewService } from "./admin-review.service";

describe("Admin review moderation", () => {
  const admin = new Types.ObjectId();
  const reviewId = new Types.ObjectId().toHexString();
  const query = { select: jest.fn().mockReturnThis(), lean: jest.fn() };
  const model = { findById: jest.fn().mockReturnValue(query), findOneAndUpdate: jest.fn() };
  const service = new AdminReviewService(model as never);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    [Status.PENDING, Status.REJECTED],
    [Status.VISIBLE, Status.HIDDEN],
  ])("requires a saved reason for %s to %s", async (from, to) => {
    query.lean.mockResolvedValue({ status: from });
    await expect(service.moderateReview(reviewId, admin.toHexString(), to, "  ")).rejects.toThrow(
      "A moderation reason is required.",
    );
    expect(model.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it.each([
    [Status.PENDING, Status.VISIBLE, undefined],
    [Status.PENDING, Status.REJECTED, "Personal information"],
    [Status.VISIBLE, Status.HIDDEN, "Private photo"],
    [Status.HIDDEN, Status.VISIBLE, undefined],
  ])("records %s to %s without erasing flags", async (from, to, reason) => {
    query.lean.mockResolvedValue({ status: from });
    model.findOneAndUpdate.mockResolvedValue({ _id: reviewId, status: to });

    await service.moderateReview(reviewId, admin.toHexString(), to, reason);

    expect(model.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: reviewId, status: from },
      {
        $set: { status: to, moderatedAt: expect.any(Date), moderatedBy: admin, moderationReason: reason ?? null },
        $push: {
          moderationHistory: { fromStatus: from, toStatus: to, reason, moderatedAt: expect.any(Date), moderatedBy: admin },
        },
      },
      { new: true },
    );
  });
});
