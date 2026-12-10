import { useCallback, useMemo, useRef, useState } from 'react';

import { isApiError } from '@/api/client';
import { useInvitation } from '@/api/publicAssess';
import { type LinkSession, type PublicInvitation, type SurveyType } from '@/api/publicAssess.types';

import { isOpenSurvey, surveysOf } from './format';
import { clearLinkSession, readLinkSession, writeLinkSession } from './linkSession';

/* The /assess/:token state machine (ARCHITECTURE §6). The invitation query
   decides the opening state; the participant's actions move it forward; any
   transport error on the way is routed back through `routeFlowError`. A link
   that opens both of a customer's surveys (domestic and international) adds a
   `choose` step after the code: each survey is opened, answered and submitted
   on its own, then the participant comes back to the list. */

export type AssessPhase =
  | { kind: 'loading' }
  | { kind: 'landing'; note?: 'session-ended' }
  | { kind: 'otp'; devOtp?: string }
  /**
   * The link's surveys, when it opens more than one; `justSubmitted` thanks the participant for the one just in,
   * `submitted` holds every survey submitted on this visit (the invitation may not have caught up yet).
   */
  | { kind: 'choose'; session: LinkSession; justSubmitted?: SurveyType; submitted?: SurveyType[] }
  /** `multi`: the link opens more than one survey, so the form offers the way back to the list. */
  | { kind: 'form'; session: LinkSession; resumed: boolean; surveyType: SurveyType; multi: boolean }
  | { kind: 'done'; submittedAt: string }
  | { kind: 'expired' }
  | { kind: 'submitted'; submittedAt?: string | null }
  | { kind: 'revoked' }
  | { kind: 'notFound' }
  | { kind: 'error'; error: unknown };

export type AssessActions = {
  codeSent: (devOtp?: string) => void;
  verified: (session: LinkSession) => void;
  /** From the list of surveys: open one. */
  open: (surveyType: SurveyType) => void;
  /** From a survey's form: back to the list. */
  backToSurveys: () => void;
  submitted: (submittedAt: string, surveyType?: SurveyType) => void;
  sessionEnded: () => void;
  expired: () => void;
  alreadySubmitted: (submittedAt?: string | null) => void;
  revoked: () => void;
  retry: () => void;
};

/** Pure: the opening state for an invitation (or its error) and a possibly resumed session. */
export function phaseFromInvitation(
  state: { data: PublicInvitation | undefined; error: unknown; isPending: boolean },
  session: LinkSession | null,
): AssessPhase {
  if (state.error) {
    if (isApiError(state.error, 'NOT_FOUND') || (isApiError(state.error) && state.error.status === 404)) return { kind: 'notFound' };
    if (isApiError(state.error, 'LINK_EXPIRED') || (isApiError(state.error) && state.error.status === 410)) return { kind: 'expired' };
    return { kind: 'error', error: state.error };
  }
  if (state.isPending || !state.data) return { kind: 'loading' };
  const inv = state.data;
  switch (inv.state) {
    case 'EXPIRED':
      return { kind: 'expired' };
    case 'SUBMITTED':
      return { kind: 'submitted', submittedAt: inv.submittedAt ?? null };
    case 'REVOKED':
      return { kind: 'revoked' };
    default:
      if (!session) return { kind: 'landing' };
      return surveysOf(inv).length > 1 ? { kind: 'choose', session } : { kind: 'form', session, resumed: true, surveyType: inv.surveyType, multi: false };
  }
}

/** The backend says "already submitted" with PRECONDITION_FAILED (412) on answers/submit; a CONFLICT (409) means the same. */
function saysAlreadySubmitted(error: { code: string; status: number; message: string }): boolean {
  if (error.code === 'CONFLICT' || error.status === 409) return true;
  return (error.code === 'PRECONDITION_FAILED' || error.status === 412) && /already submitted/i.test(error.message);
}

/**
 * Maps a transport error from the form phase onto the machine. Returns true
 * when it moved the flow (session gone → landing, link dead → expired,
 * already submitted → submitted, invitation gone → revoked); false leaves the
 * caller to show it inline.
 */
export function routeFlowError(error: unknown, actions: Pick<AssessActions, 'sessionEnded' | 'expired' | 'alreadySubmitted' | 'revoked'>): boolean {
  if (!isApiError(error)) return false;
  if (error.code === 'UNAUTHENTICATED' || error.status === 401) {
    actions.sessionEnded();
    return true;
  }
  if (error.code === 'LINK_EXPIRED' || error.status === 410) {
    actions.expired();
    return true;
  }
  if (saysAlreadySubmitted(error)) {
    actions.alreadySubmitted(null);
    return true;
  }
  if (error.code === 'NOT_FOUND' || error.status === 404) {
    actions.revoked();
    return true;
  }
  return false;
}

export function useAssessFlow(token: string): { phase: AssessPhase; invitation: PublicInvitation | null; actions: AssessActions } {
  const query = useInvitation(token);
  const [override, setOverride] = useState<AssessPhase | null>(null);

  const base = useMemo(
    () => phaseFromInvitation({ data: query.data, error: query.error, isPending: query.isPending }, readLinkSession(token)),
    [query.data, query.error, query.isPending, token],
  );

  const { refetch } = query;
  const retry = useCallback(() => {
    setOverride(null);
    void refetch();
  }, [refetch]);

  // The actions read the latest invitation and session without re-creating themselves.
  const latest = useRef<{ invitation: PublicInvitation | undefined; session: LinkSession | null; submitted: SurveyType[] }>({ invitation: undefined, session: null, submitted: [] });
  latest.current.invitation = query.data;

  const actions = useMemo<AssessActions>(
    () => ({
      codeSent: (devOtp) => setOverride({ kind: 'otp', devOtp }),
      verified: (session) => {
        writeLinkSession(token, session);
        latest.current.session = session;
        const inv = latest.current.invitation;
        const surveys = inv ? surveysOf(inv) : [];
        if (surveys.length > 1) setOverride({ kind: 'choose', session });
        else setOverride({ kind: 'form', session, resumed: false, surveyType: inv?.surveyType ?? 'DOMESTIC', multi: false });
      },
      open: (surveyType) => {
        const session = latest.current.session ?? readLinkSession(token);
        if (!session) {
          setOverride({ kind: 'landing', note: 'session-ended' });
          return;
        }
        setOverride({ kind: 'form', session, resumed: false, surveyType, multi: true });
      },
      backToSurveys: () => {
        const session = latest.current.session ?? readLinkSession(token);
        setOverride(session ? { kind: 'choose', session, submitted: [...latest.current.submitted] } : { kind: 'landing', note: 'session-ended' });
        void refetch();
      },
      submitted: (submittedAt, surveyType) => {
        if (surveyType) latest.current.submitted = [...latest.current.submitted, surveyType];
        const done = latest.current.submitted;
        const inv = latest.current.invitation;
        const remaining = inv ? surveysOf(inv).filter((survey) => isOpenSurvey(survey) && !done.includes(survey.surveyType)) : [];
        const session = latest.current.session ?? readLinkSession(token);
        if (surveyType && remaining.length > 0 && session) {
          // Another survey of the link is still open: back to the list, which the refetch brings up to date.
          setOverride({ kind: 'choose', session, justSubmitted: surveyType, submitted: [...done] });
          void refetch();
          return;
        }
        clearLinkSession(token);
        setOverride({ kind: 'done', submittedAt });
      },
      sessionEnded: () => {
        clearLinkSession(token);
        setOverride({ kind: 'landing', note: 'session-ended' });
      },
      expired: () => {
        clearLinkSession(token);
        setOverride({ kind: 'expired' });
      },
      alreadySubmitted: (submittedAt) => {
        clearLinkSession(token);
        setOverride({ kind: 'submitted', submittedAt });
      },
      revoked: () => {
        clearLinkSession(token);
        setOverride({ kind: 'revoked' });
      },
      retry,
    }),
    [token, retry, refetch],
  );

  return { phase: override ?? base, invitation: query.data ?? null, actions };
}
