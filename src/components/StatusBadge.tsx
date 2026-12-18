import type { POStatus } from '../types/inventory';
import { PO_STATUS_META } from '../utils/format';

interface StatusBadgeProps {
  status: POStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const meta = PO_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${meta.bg} ${meta.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}
