export type CombinedPaymentReceipt = {
    groupId: string;
    amount: number;
    packages: { name: string; vendorName?: string; amount: number }[];
    method?: string | null;
    transactionRef?: string | null;
    paidAt?: Date | null;
    verificationUrl: string;
};

// fyp-backend/src/payment/payment.types.ts
export interface PaymentBreakdown {
    currency?: 'PKR' | 'USD';
  eventTimeZone: string;
  delivery?: any;
  deliveryStartDateTime?: Date;
    vendorOrderId: string;
    organizerId: string;
    vendor: { name: string | null; brandName: string | null; email: string | null };

    // Final backend-authoritative amount after discount/promotion.
    totalAmount: number;

    downPaymentType: string | null;
    downPaymentPercentage: number | null;
    downPaymentAmount: number;

    // Snapshot created when vendor accepts.
    remainingAmount: number;

    // Calculated from successful Payment records.
    paidAmount: number;
    outstandingAmount: number;

    paymentStatus: string;
    paymentVerificationOverdue?: boolean;
    paymentServiceCutoff?: Date | null;
paymentDeadline: Date | null;
remainingPaymentDeadline: Date | null;

pendingPayment: {
    paymentId: string;
    type: string;
    amount: number;
    method: string;
} | null;

combinedDownPaymentReceipt?: CombinedPaymentReceipt;
combinedRemainingReceipt?: CombinedPaymentReceipt;

latestSuccessfulPayment: {
    paymentId: string;
    checkoutGroupId?: string;
    type: string;
    amount: number;
    method: string;
    transactionRef: string | null;
    paidAt: Date | null;
    verificationUrl: string;
} | null;

}