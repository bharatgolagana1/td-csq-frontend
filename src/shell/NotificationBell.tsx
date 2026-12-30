import { useNavigate } from 'react-router-dom';

import { useInbox, useMarkInboxRead } from '@/api/notifications';
import { type InboxItem } from '@/api/notifications.types';
import { useSession } from '@/auth/session';
import { Icon } from '@/design/icons';
import { Menu, type MenuItem } from '@/design/primitives/Menu/Menu';
import { cn } from '@/lib/cn';
import { formatInt, formatRelative } from '@/lib/format';

import styles from './menus.module.css';
import { useShell } from './ShellContext';

function ItemLabel({ item }: { item: InboxItem }) {
  return (
    <span className={cn(styles.alert, !item.read && styles.alertUnread)}>
      <span className={styles.alertTitle}>{item.title}</span>
      <span className={styles.alertTime}>{formatRelative(item.createdAt)}</span>
    </span>
  );
}

/**
 * The bell: the signed-in user's alerts in the active organisation (the same
 * news as their e-mails, and results ready when a cycle is scored), newest
 * first. Opening one marks it read and goes to its page.
 */
export function NotificationBell() {
  const { org } = useSession();
  const navigate = useNavigate();
  const { href } = useShell();
  const inbox = useInbox(org.id);
  const markRead = useMarkInboxRead(org.id);
  const items = inbox.data?.items ?? [];
  const unread = inbox.data?.unread ?? 0;

  const open = (item: InboxItem) => {
    if (!item.read) markRead.mutate(item.id);
    if (item.link) navigate(href(item.link));
  };
  const menuItems: MenuItem[] =
    items.length === 0
      ? [{ id: 'empty', label: inbox.isPending ? 'Loading…' : 'Nothing new', disabled: true, onSelect: () => undefined }]
      : [
          ...items.map((item): MenuItem => ({ id: item.id, label: <ItemLabel item={item} />, onSelect: () => open(item) })),
          { id: 'sep', separator: true },
          { id: 'read-all', label: 'Mark all as read', icon: <Icon name="check" size={18} />, disabled: unread === 0, onSelect: () => markRead.mutate(undefined) },
        ];

  return (
    <Menu
      label="Notifications"
      align="end"
      className={styles.alertMenu}
      header={
        <span className={styles.menuHeader}>
          Notifications{unread > 0 ? <span className={styles.alertCount}> · {formatInt(unread)} unread</span> : null}
        </span>
      }
      items={menuItems}
      trigger={
        <button type="button" className={styles.bellTrigger} aria-label={unread > 0 ? `Notifications, ${formatInt(unread)} unread` : 'Notifications'}>
          <Icon name="bell" size={20} />
          {unread > 0 ? (
            <span className={styles.bellBadge} aria-hidden="true">
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </button>
      }
    />
  );
}
