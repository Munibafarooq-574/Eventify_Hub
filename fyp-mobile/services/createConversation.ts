import { API_BASE_URL } from "./apiConfig";
import { getSecureData } from '../store';
import { reportMarketplaceLoadError } from './reportMarketplaceLoadError';
//fyp-mobile/services/createConversation.ts

import axios, { AxiosRequestConfig } from "axios";

// Function to create or get an existing conversation
export default async function createConversation(userId: string, vendorId: string, historyBookingId?: string) {
    const token = await getSecureData('token');
    if (!token) throw new Error('Your session has expired. Please sign in again.');
    const url = historyBookingId
        ? `${API_BASE_URL}/chat/booking-history/${historyBookingId}/${vendorId}`
        : `${API_BASE_URL}/chat/${userId}/${vendorId}`; // Backend URL
    const config: AxiosRequestConfig = {
        headers: { Authorization: `Bearer ${token}` },
        timeout: 12000,
        method: historyBookingId ? "GET" : "POST",
        url,
    };

    try {
        // Send the POST request to either create or get an existing conversation
        const response = await axios(config);
        return response.data;  // Returning the chatId
    } catch (error) {
        reportMarketplaceLoadError('Booking chat unavailable', error);
        throw error; // Handle errors properly
    }
}
