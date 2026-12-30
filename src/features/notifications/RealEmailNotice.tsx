import { type ReactNode, useState } from 'react';

import { Button, Dialog } from '@/design/primitives';

import styles from './RealEmailNotice.module.css';
import { hasSeenRealEmailNotice, type RealEmailNoticePlace, rememberRealEmailNotice } from './realEmailNoticeStore';

const NEVER_EXAMPLE = 'Example addresses such as name@example.in are never e-mailed.';

const SENDS_REAL = (
  <>
    CSQ now sends real e-mails from <span className={styles.address}>no-reply@csq.aero</span>.
  </>
);

function copyFor(place: RealEmailNoticePlace, email: string | undefined): { description: ReactNode; points: string[] } {
  switch (place) {
    case 'app':
      return {
        description: SENDS_REAL,
        points: [
          'Invitations, sign-in codes, reminders and results notices go to the address on file.',
          'Use real e-mail addresses that can be opened, for your own team and for the customers you invite.',
          NEVER_EXAMPLE,
        ],
      };
    case 'register':
      return {
        description: SENDS_REAL,
        points: ['Enter a real e-mail address for the administrator: the invitation to set up the account is sent there.', NEVER_EXAMPLE],
      };
    case 'assess':
      return {
        description: (
          <>
            Your one-time code has been e-mailed to <span className={styles.address}>{email ?? 'the address this link was sent to'}</span>.
          </>
        ),
        points: ['Open that inbox to get the six-digit code.', 'If it has not arrived within a minute, check the spam folder, then request a new code.'],
      };
  }
}

export type RealEmailNoticeProps = {
  place: RealEmailNoticePlace;
  /** The (masked) address the code went to, on the participant's code screen. */
  email?: string;
};

/**
 * A one-time popup saying CSQ now sends real e-mail, so addresses must be
 * real. Shown once per browser for each place; closing it in any way
 * remembers that.
 */
export function RealEmailNotice({ place, email }: RealEmailNoticeProps) {
  const [open, setOpen] = useState(() => !hasSeenRealEmailNotice(place));
  const close = () => {
    rememberRealEmailNotice(place);
    setOpen(false);
  };
  const { description, points } = copyFor(place, email);
  return (
    <Dialog
      open={open}
      onClose={close}
      size="sm"
      title="Real e-mails are on"
      description={description}
      footer={
        <Button variant="primary" onClick={close}>
          Got it
        </Button>
      }
    >
      <ul className={styles.points}>
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </Dialog>
  );
}
