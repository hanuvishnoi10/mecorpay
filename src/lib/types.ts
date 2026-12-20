export interface User {
  id: number;
  public_id: string;
  email: string;
  full_name: string;
  phone: string;
  invite_code: string;
  email_verified: number;
  status: 'active' | 'suspended';
  created_at: string;
}

export interface AdminUser {
  id: number;
  email: string;
  full_name: string;
  role: 'super_admin' | 'admin';
  status: 'active' | 'suspended';
  created_at: string;
}

export interface WalletSummary {
  rate: {
    usdToInr: number;
    usdToInrFormatted: string;
  };
  availableUsdt: number;
  availableUsdtFormatted: string;
  availableInr: number;
  availableInrFormatted: string;
  pendingWithdrawalUsdt: number;
  pendingWithdrawalUsdtFormatted: string;
  pendingWithdrawalInr: number;
  pendingWithdrawalCount: number;
  totalBalanceUsdt: number;
  totalBalanceUsdtFormatted: string;
  totalBalanceInr: number;
  totalBalanceInrFormatted: string;
  pendingDepositUsdt: number;
  pendingDepositUsdtFormatted: string;
  pendingDepositInr: number;
  pendingDepositCount: number;
  totalDepositedUsdt: number;
  totalDepositedUsdtFormatted: string;
  totalDepositedInr: number;
  totalWithdrawnUsdt: number;
  totalWithdrawnUsdtFormatted: string;
  totalWithdrawnInr: number;
  bankWithdrawalFeeBps: number;
  giftCardFeeBps: number;
  minWithdrawalUsdt: number;
  maxWithdrawalUsdt: number;
  reviewWindowMinutes: number;
  updatedAt: string;
}

export interface DepositNetworkConfig {
  code: 'BEP20' | 'TRC20' | 'ERC20';
  name: string;
  shortName: string;
  token: string;
  confirmations: string;
  warning: string;
  explorerBase: string;
  walletAddress: string;
  minDepositUsdt: number;
  instructions: string[];
}

export interface DepositRecord {
  id: number;
  referenceCode: string;
  network: 'BEP20' | 'TRC20' | 'ERC20';
  walletAddressUsed: string;
  amountUsdt: number;
  amountUsdtFormatted: string;
  inrEstimate: number;
  inrEstimateFormatted?: string;
  rateAtSubmit: number;
  txid: string;
  hasScreenshot: boolean;
  screenshotUrl?: string | null;
  status: 'pending_review' | 'under_verification' | 'approved' | 'rejected' | 'requires_attention';
  submittedAt: string;
  reviewDeadlineAt: string;
  approvedAt?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  explorerUrl: string;
  userId?: number;
  userPublicId?: string;
  userEmail?: string;
  userName?: string;
  reviewedByEmail?: string | null;
  adminNotes?: string | null;
}

export interface InrDepositConfig {
  currency: 'INR';
  usdToInrRate: number;
  reviewWindowMinutes: number;
  minDepositInr: number;
  upi: {
    configured: boolean;
    upiId: string;
    payeeName: string;
  };
  bank: {
    configured: boolean;
    accountHolder: string;
    bankName: string;
    accountNumber: string;
    ifscCode: string;
  };
}

export interface InrDepositRecord {
  id: number;
  referenceCode: string;
  method: 'UPI' | 'BANK';
  amountInr: number;
  amountInrFormatted: string;
  amountUsdt: number;
  amountUsdtFormatted: string;
  rateAtSubmit: number;
  utrNumber: string;
  paymentDestinationUsed: string;
  hasScreenshot: boolean;
  screenshotUrl?: string | null;
  status: 'pending_review' | 'under_verification' | 'approved' | 'rejected' | 'requires_attention';
  submittedAt: string;
  reviewDeadlineAt: string;
  approvedAt?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  userId?: number;
  userPublicId?: string;
  userEmail?: string;
  userName?: string;
  reviewedByEmail?: string | null;
  adminNotes?: string | null;
}

export interface PaymentMethod {
  id: number;
  methodType: 'bank' | 'upi' | 'both';
  label: string;
  accountHolderName: string;
  bankAccountNumber: string;
  bankAccountMasked: string;
  ifscCode: string;
  upiId: string;
  isDefault: boolean;
  createdAt: string;
}

export interface WithdrawalRecord {
  id: number;
  referenceCode: string;
  category: 'bank_upi' | 'gift_card';
  amountUsdt: number;
  amountUsdtFormatted?: string;
  feeUsdt: number;
  netUsdt: number;
  rate: number;
  inrGross: number;
  inrFee: number;
  inrPayable: number;
  accountHolderName: string;
  bankAccountNumber: string;
  ifscCode: string;
  upiId: string;
  status: 'pending' | 'processing' | 'approved' | 'completed' | 'rejected';
  paymentReference?: string | null;
  rejectionReason?: string | null;
  processedAt?: string | null;
  createdAt: string;
  userEmail?: string;
  userName?: string;
  userPublicId?: string;
  giftCardOrder?: {
    id: number;
    referenceCode: string;
    giftCardId?: number;
    brandName: string;
    brandColor?: string;
    denominationInr: number;
    recipientEmail: string;
    emailVerifiedViaOtp?: boolean;
    status: string;
    inventoryId?: number | null;
    codeMasked?: string | null;
    fulfilledAt?: string | null;
    voucherCode?: string | null;
    voucherPin?: string | null;
    expiresOn?: string | null;
  } | null;
}

export interface WalletTransaction {
  id: number;
  referenceCode: string;
  type: string;
  direction: 'credit' | 'debit' | 'neutral';
  amountUsdt: number;
  amountUsdtFormatted: string;
  inrSnapshot: number;
  rateSnapshot: number;
  balanceBeforeUsdt: number;
  balanceAfterUsdt: number;
  status: string;
  entityType: string | null;
  entityId: number | null;
  description: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface GiftCardCatalogItem {
  id: number;
  slug: string;
  name: string;
  category: string;
  description: string;
  brandColor: string;
  brandAccent: string;
  logoUrl: string | null;
  denominations: Array<{ denominationInr: number; availableStock: number }>;
  allowCustomAmount: boolean;
  minCustomInr: number;
  maxCustomInr: number;
  feeBps: number;
}

export interface SupportTicket {
  id: number;
  referenceCode: string;
  userId: number;
  userPublicId?: string;
  userEmail?: string;
  userName?: string;
  status: 'waiting' | 'active' | 'closed';
  assignedAdminId: number | null;
  assignedAdminName: string | null;
  acceptedAt: string | null;
  closedAt: string | null;
  lastMessageAt: string;
  lastMessagePreview?: string;
  unreadForAdmin: number;
  unreadForUser: number;
  createdAt: string;
}

export interface SupportMessage {
  id: number;
  ticketId: number;
  senderType: 'user' | 'admin' | 'system';
  senderName: string;
  body: string;
  createdAt: string;
}
