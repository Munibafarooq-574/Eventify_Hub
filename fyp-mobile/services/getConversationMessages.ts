import { API_BASE_URL } from "./apiConfig";
import { getSecureData } from '../store';
import { reportMarketplaceLoadError } from './reportMarketplaceLoadError';
//fyp-mobile/services/getConversationMessage.ts

import axios from "axios";

export default async function getConversationMessages(
    chatId: string,
    userId: string,
    includeAccess = false
) {
    const token = await getSecureData('token');
    if (!token) throw new Error('Your session has expired. Please sign in again.');
    const url =
        `${API_BASE_URL}/chat/messages/${encodeURIComponent(chatId)}`;

    try {
        const response = await axios({
            headers: { Authorization: `Bearer ${token}` },
            method: "GET",
            url,
            params: { userId },
            timeout: 12000,
        });

        const data = Array.isArray(response.data) ? { messages: response.data } : response.data;
        if (!Array.isArray(data?.messages)) throw new Error("Invalid chat history response.");
        return includeAccess ? data : data.messages;

    } catch (error) {
        reportMarketplaceLoadError('Booking chat unavailable', error);
        throw error;
    }
}