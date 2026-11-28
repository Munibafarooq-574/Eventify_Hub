import { bookingActionError } from './bookingActionError';
// fyp-mobile/services/createPayment.ts
import axios, { AxiosRequestConfig } from "axios";
import { getSecureData } from "@/store";

export default async function createPayment(
    vendorOrderId: string,
    method: "card" | "jazzcash" | "easypaisa",
    sendReceipt?: boolean,
    quoteKey?: string,
    remaining = false
) {
    const url = `https://eventify-hub.onrender.com/payment/vendor-order/${vendorOrderId}/${quoteKey ? (remaining ? "combined-remaining-payment" : "combined-down-payment") : "initiate"}`;
    const token = await getSecureData("token");

const config: AxiosRequestConfig = {
    method: "POST",
    timeout: 20000,
    url,
    headers: token
        ? {
              Authorization: `Bearer ${token}`,
          }
        : {},
    data: { method, ...(quoteKey ? { quoteKey } : {}), ...(sendReceipt !== undefined ? { sendReceipt } : {}) },
};
    try {
        const response = await axios(config);
        return response.data;
    } catch (error) {
        throw bookingActionError(error, "Unable to submit payment right now. Please refresh this booking and try again.");
    }
}