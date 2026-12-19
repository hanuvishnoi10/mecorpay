import React from 'react';

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  pending_review: {
    label: 'Pending Review',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  under_verification: {
    label: 'Under Verification',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  requires_attention: {
    label: 'Requires Attention',
    className: 'bg-rose-50 text-rose-700 border-rose-200 animate-pulse',
  },
  approved: {
    label: 'Approved',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  rejected: {
    label: 'Rejected',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
  pending: {
    label: 'Pending',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  processing: {
    label: 'Processing',
    className: 'bg-[#EBF2FA] text-[#0F3D6E] border-[#C5DAF2]',
  },
  completed: {
    label: 'Completed',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  reversed: {
    label: 'Reversed',
    className: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  active: {
    label: 'Active',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  suspended: {
    label: 'Suspended',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
  available: {
    label: 'Available',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  delivered: {
    label: 'Delivered',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  disabled: {
    label: 'Disabled',
    className: 'bg-gray-100 text-gray-600 border-gray-200',
  },
  sent: {
    label: 'Sent',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  smtp_not_configured: {
    label: 'SMTP Missing',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  failed: {
    label: 'Failed',
    className: 'bg-red-50 text-red-700 border-red-200',
  },
};

export const StatusBadge: React.FC<{ status: string; className?: string }> = ({ status, className = '' }) => {
  const cfg = STATUS_STYLES[status] || {
    label: status.replace(/_/g, ' '),
    className: 'bg-gray-100 text-gray-700 border-gray-200',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${cfg.className} ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current mr-1.5 opacity-80" />
      {cfg.label}
    </span>
  );
};
