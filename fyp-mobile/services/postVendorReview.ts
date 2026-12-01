import axios from "axios";
import { getSecureData } from "@/store";
import { CreateReviewPayload } from "@/types/review";
import { API_BASE_URL } from "./apiConfig";

export type ModeratedReview = {
  _id: string;
  reviewText: string;
  status: "pending" | "hidden" | "rejected";
  moderationReason?: string;
};

export default async function postVendorReview(reviewData: CreateReviewPayload) {
  const token = await getSecureData("token");
  if (!token) throw new Error("Sign in to submit a review.");

  const response = await axios.post<{ status: ModeratedReview["status"] | "visible" }>(
    `${API_BASE_URL}/reviews`,
    reviewData,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  return response.data;
}

export async function getMyModeratedReviews(vendorId: string) {
  const token = await getSecureData("token");
  if (!token) return [];

  const response = await axios.get<ModeratedReview[]>(`${API_BASE_URL}/reviews/mine`, {
    params: { vendorId },
    headers: { Authorization: `Bearer ${token}` },
  });
  return response.data;
}
