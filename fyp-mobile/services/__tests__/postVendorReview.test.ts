import axios from "axios";
import { getSecureData } from "@/store";
import postVendorReview, { getMyModeratedReviews } from "../postVendorReview";

jest.mock("axios");
jest.mock("@/store", () => ({ getSecureData: jest.fn() }));
jest.mock("../apiConfig", () => ({ API_BASE_URL: "https://example.test" }));

const http = jest.mocked(axios);
const token = jest.mocked(getSecureData);
const payload = { vendorId: "vendor-id", reviewText: "Arrived late", rating: 1 };

beforeEach(() => {
  jest.resetAllMocks();
  token.mockResolvedValue("session");
});

it.each(["pending", "visible"])("returns the %s submission status", async (status) => {
  http.post.mockResolvedValue({ data: { status } });
  await expect(postVendorReview(payload)).resolves.toEqual({ status });
  expect(http.post).toHaveBeenCalledWith("https://example.test/reviews", payload, {
    headers: { Authorization: "Bearer session" },
  });
});

it("loads private decision reasons with the signed-in session", async () => {
  const decisions = [{ _id: "review-id", status: "hidden", moderationReason: "Private phone number" }];
  http.get.mockResolvedValue({ data: decisions });
  await expect(getMyModeratedReviews(payload.vendorId)).resolves.toEqual(decisions);
  expect(http.get).toHaveBeenCalledWith("https://example.test/reviews/mine", {
    params: { vendorId: payload.vendorId },
    headers: { Authorization: "Bearer session" },
  });
});

it("keeps private status and submission requests off the network when signed out", async () => {
  token.mockResolvedValue(null);
  await expect(getMyModeratedReviews(payload.vendorId)).resolves.toEqual([]);
  await expect(postVendorReview(payload)).rejects.toThrow("Sign in");
  expect(http.get).not.toHaveBeenCalled();
  expect(http.post).not.toHaveBeenCalled();
});
