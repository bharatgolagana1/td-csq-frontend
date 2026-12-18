import { type DeliveryStatus, type Notification } from '@/api/notifications.types';
import { type PillVariant } from '@/design/primitives';

/* What Amazon SES reported about an e-mail after it was sent (delivery reports through SNS). */

export const DELIVERY_LABELS: Record<DeliveryStatus, string> = {
  DELIVERED: 'Delivered',
  DELAYED: 'Delayed',
  SOFT_BOUNCED: 'Soft bounce',
  BOUNCED: 'Bounced',
  COMPLAINED: 'Marked as spam',
  REJECTED: 'Rejected',
};

export function deliveryVariant(status: DeliveryStatus): PillVariant {
  switch (status) {
    case 'DELIVERED':
      return 'success';
    case 'DELAYED':
    case 'SOFT_BOUNCED':
      return 'warn';
    default:
      return 'danger';
  }
}

/** The filter's choices: every report, and NONE for e-mails nothing was reported about yet. */
export const DELIVERY_OPTIONS = [
  { value: '', label: 'All deliveries' },
  ...(Object.keys(DELIVERY_LABELS) as DeliveryStatus[]).map((status) => ({ value: status, label: DELIVERY_LABELS[status] })),
  { value: 'NONE', label: 'Nothing reported' },
];

/** The row's delivery report, or null when there is none (not sent, logged only, or no report yet). */
export function deliveryOf(n: Pick<Notification, 'delivery'>): { status: DeliveryStatus; at: string | null; detail: string | null } | null {
  const status = n.delivery?.status ?? null;
  return status ? { status, at: n.delivery?.at ?? null, detail: n.delivery?.detail ?? null } : null;
}
