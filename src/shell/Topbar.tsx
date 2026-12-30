import { useTheme } from '@/app/theme';
import { Icon } from '@/design/icons';
import { IconButton } from '@/design/primitives/IconButton/IconButton';
import { usePageTitle } from '@/design/primitives/PageHeader/pageTitle';

import { NotificationBell } from './NotificationBell';
import { OrgSwitcher } from './OrgSwitcher';
import styles from './Topbar.module.css';
import { UserMenu } from './UserMenu';

export type TopbarProps = {
  onOpenNav: () => void;
};

/** Page title slot · OrgSwitcher · notification bell · theme toggle · UserMenu. Global search is left out until it exists (it was a disabled box with a ⌘K hint that looked live). */
export function Topbar({ onOpenNav }: TopbarProps) {
  const title = usePageTitle();
  const { resolved, toggle } = useTheme();

  return (
    <header className={styles.root}>
      <div className={styles.start}>
        <IconButton label="Open menu" icon={<Icon name="menu" />} onClick={onOpenNav} className={styles.menuButton} />
        <h2 className={styles.title} aria-live="polite">
          {title}
        </h2>
      </div>
      <div className={styles.end}>
        <OrgSwitcher />
        <NotificationBell />
        <IconButton label={resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} icon={<Icon name={resolved === 'dark' ? 'sun' : 'moon'} />} onClick={toggle} />
        <UserMenu />
      </div>
    </header>
  );
}
