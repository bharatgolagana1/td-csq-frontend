import { type PublicInvitation, type PublicSurvey, type SurveyType } from '@/api/publicAssess.types';
import { Icon } from '@/design/icons';
import { Button } from '@/design/primitives';

import styles from './assess.module.css';
import { cycleTz, formatZoned, isOpenSurvey, surveysOf, surveyTypeLabel } from './format';
import { useFocusHeading } from './useFocusHeading';

export type AssessChooserProps = {
  invitation: PublicInvitation;
  /** The survey submitted a moment ago. */
  justSubmitted?: SurveyType;
  /** Every survey submitted on this visit (the invitation may not have caught up yet). */
  submitted?: readonly SurveyType[];
  onOpen: (surveyType: SurveyType) => void;
};

function statusOf(survey: PublicSurvey, tz: string): string {
  if (survey.state === 'SUBMITTED') return survey.submittedAt ? `Submitted ${formatZoned(survey.submittedAt, tz)}` : 'Submitted';
  if (isOpenSurvey(survey)) return 'Not submitted yet · your answers are saved as you go';
  return 'Closed';
}

/**
 * State `choose`: a customer sampled for both survey types of the cycle has
 * one link and one code for both. Each survey is opened, answered and
 * submitted on its own; this list is where the participant starts and returns.
 */
export function AssessChooser({ invitation, justSubmitted, submitted = [], onOpen }: AssessChooserProps) {
  const heading = useFocusHeading<HTMLHeadingElement>();
  const tz = cycleTz(invitation);
  const done = justSubmitted ? [...submitted, justSubmitted] : submitted;
  const surveys = surveysOf(invitation).map((survey) => (done.includes(survey.surveyType) && isOpenSurvey(survey) ? { ...survey, state: 'SUBMITTED' as const } : survey));
  const airport = invitation.operator.airport;
  return (
    <section className={styles.card} aria-labelledby="assess-choose-title">
      {justSubmitted ? (
        <p className={styles.note} role="status">
          <Icon name="check" size={18} />
          <span>Thank you. Your {surveyTypeLabel(justSubmitted).toLowerCase()} survey is submitted.</span>
        </p>
      ) : null}
      <p className={styles.eyebrow}>Cargo Service Quality · {invitation.cycle.name}</p>
      <h1 id="assess-choose-title" className={styles.title} tabIndex={-1} ref={heading}>
        Your surveys
      </h1>
      <p className={styles.lede}>
        You were invited to rate <strong>{invitation.operator.name}</strong>
        {airport ? <> at {airport.name}</> : null} in {surveys.length === 2 ? 'two surveys' : `${surveys.length} surveys`}. This one link opens both: answer and submit
        each on its own, and pause whenever you like.
      </p>
      <ul className={styles.surveyList} aria-label="Surveys">
        {surveys.map((survey) => {
          const label = `${surveyTypeLabel(survey.surveyType)} survey`;
          return (
            <li key={survey.surveyType} className={styles.surveyItem}>
              <span className={styles.surveyName}>
                <b>{label}</b>
                <span className={styles.factMuted}>{statusOf(survey, tz)}</span>
              </span>
              {isOpenSurvey(survey) ? (
                <Button variant="primary" onClick={() => onOpen(survey.surveyType)} aria-label={`Open the ${label.toLowerCase()}`}>
                  Open
                </Button>
              ) : survey.state === 'SUBMITTED' ? (
                <span className={styles.surveyDone}>
                  <Icon name="check" size={16} />
                  Submitted
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
