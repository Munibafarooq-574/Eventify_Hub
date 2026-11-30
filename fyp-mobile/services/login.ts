//fyp-mobile/services/login.ts
import axios, { AxiosRequestConfig } from "axios";

export default async function Login(email: string, password: string) {
    try {
        const url = `https://eventify-hub.onrender.com/auth/login`;
        const config: AxiosRequestConfig = {
            maxBodyLength: Infinity,
            method: "POST",
            data: { email, password },
            url,
        };

        const response = await axios<{
    token: string;
    user: any;
    subscriptionAccess?: {
        isTrial: boolean;
        effectivePlan: string;
        accessAllowed: boolean;
        subscriptionRequired: boolean;
        hasPendingPayment: boolean;
        trialDaysRemaining: number;
        daysRemaining: number;
        limits: {
            maxPackages: number;
            maxPortfolioImages: number;
            maxImagesPerPackage: number;
        };
    };
}>(config);
        return response.data;
    } catch (error: any) {
        const data = error.response?.data;
        if (data?.code === 'CLIENT_ACCOUNT_BLOCKED') {
            throw Object.assign(new Error(data.message || 'Your account is blocked.'), { code: data.code });
        }
        if (error.response && error.response.data && error.response.data.message) {
            throw error.response.data.message;
        } else {
            throw error.message
        }
    }
}
