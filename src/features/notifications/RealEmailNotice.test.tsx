import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';

import { RealEmailNotice } from './RealEmailNotice';
import { hasSeenRealEmailNotice, resetRealEmailNotices } from './realEmailNoticeStore';

describe('RealEmailNotice', () => {
  beforeEach(() => {
    resetRealEmailNotices();
  });

  it('shows once per browser: "Got it" remembers it', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<RealEmailNotice place="app" />);
    const dialog = screen.getByRole('dialog', { name: 'Real e-mails are on' });
    expect(dialog).toHaveTextContent('CSQ now sends real e-mails from no-reply@csq.aero.');
    expect(dialog).toHaveTextContent('for the customers you invite');
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(hasSeenRealEmailNotice('app')).toBe(true);
    unmount();
    render(<RealEmailNotice place="app" />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closing with the X or Escape remembers it too; each place is remembered on its own', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<RealEmailNotice place="register" />);
    expect(screen.getByRole('dialog')).toHaveTextContent('the invitation to set up the account is sent there');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    unmount();
    render(<RealEmailNotice place="assess" email="p•••@mumbaiair.com" />);
    expect(screen.getByRole('dialog')).toHaveTextContent('Your one-time code has been e-mailed to p•••@mumbaiair.com.');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(hasSeenRealEmailNotice('assess')).toBe(true);
    expect(hasSeenRealEmailNotice('app')).toBe(false);
  });
});
