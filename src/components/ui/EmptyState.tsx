import React from 'react';
import { Inbox } from 'lucide-react';

/** Clean soft monochrome empty state inspired by frames 00:13 and 00:22 of the reference video. */
export const EmptyState: React.FC<{
  title?: string;
  description?: string;
  action?: React.ReactNode;
}> = ({
  title = 'There is currently no data',
  description,
  action,
}) => (
  <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
    <div className="relative mb-4">
      <div className="w-16 h-16 rounded-md bg-[#E2E8F0] flex items-center justify-center text-[#B0B7C6]">
        <Inbox className="w-8 h-8 stroke-[1.6]" />
      </div>
      <span className="absolute -top-1 -right-2 w-2.5 h-2.5 rounded-full bg-[#E5E7EB]" />
      <span className="absolute -bottom-1 -left-2 w-2 h-2 rounded-full bg-[#D9DFE6]" />
    </div>
    <p className="text-sm font-medium text-[#9CA3AF]">{title}</p>
    {description && <p className="text-xs text-[#6B7280] mt-1 max-w-xs">{description}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);
