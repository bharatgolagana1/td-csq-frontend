import { useNavigate, useSearchParams } from 'react-router-dom';

import { useSelfOverview, useSelfTypes, useStartSelfAssessment } from '@/api/assessments';
import { errorMessage, errorRequestId } from '@/api/client';
import { type SelfOverview, type SurveyType } from '@/api/assessments.types';
import { useSession } from '@/auth/session';
import { Icon } from '@/design/icons';
import { Banner, Button, Card, EmptyState, PageHeader, Skeleton, useToast } from '@/design/primitives';
import { QueryError } from '@/design/primitives/QueryError/QueryError';
import { DEFAULT_TZ, describeTimeZone, formatDateTime } from '@/lib/format';

import styles from './selfAssessment.module.css';
import { FormSkeleton, SELF_NOTE, SelfAssessmentForm } from './SelfAssessmentForm';

const SURVEY_LABELS: Record<SurveyType, string> = { DOMESTIC: 'Domestic', INTERNATIONAL: 'International' };

/** Nothing in progress: the latest submitted one, and the way to start another. */
function StartCard({ surveyType, overview, canViewHistory }: { surveyType: SurveyType; overview: SelfOverview; canViewHistory: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const start = useStartSelfAssessment(surveyType);
  const label = SURVEY_LABELS[surveyType].toLowerCase();
  const last = overview.lastSubmitted;
  const begin = () =>
    start.mutate(undefined, {
      onError: (error) => toast.error(errorMessage(error), { requestId: errorRequestId(error) }),
    });
  const startButton = (
    <Button variant="primary" icon={<Icon name="plus" size={18} />} loading={start.isPending} onClick={begin}>
      {last ? 'Start a new self-assessment' : 'Start the self-assessment'}
    </Button>
  );
  if (!last) {
    return (
      <EmptyState
        icon="clipboard"
        title={`No ${label} self-assessment yet`}
        description="Rate your own service now. Once submitted, it counts for every cycle that closes after it."
        action={startButton}
      />
    );
  }
  // A cycle only uses a self-assessment answered its way (one rating per question, or import and export apart).
  const outdated = last.answerMode !== overview.answerMode;
  return (
    <Card title="Latest self-assessment" subtitle={`${SURVEY_LABELS[surveyType]} survey`}>
      <p className={styles.lastText}>
        Submitted <strong>{formatDateTime(last.submittedAt, DEFAULT_TZ)} {describeTimeZone(DEFAULT_TZ)}</strong>.
        {outdated ? null : ' Every cycle that closes from now on uses it, until you submit a newer one.'}
      </p>
      {outdated ? (
        <Banner tone="warn" className={styles.lastWarning} title="Your current cycles will not use it">
          {overview.answerMode === 'IMPORT_EXPORT'
            ? 'It rated each question once, and your latest cycle rates import and export separately. Start a new self-assessment so the next report has one.'
            : 'It rated import and export separately, and your latest cycle rates each question once. Start a new self-assessment so the next report has one.'}
        </Banner>
      ) : null}
      <div className={styles.lastActions}>
        {startButton}
        {canViewHistory ? (
          <Button variant="secondary" onClick={() => navigate(`../history/${encodeURIComponent(last.id)}`)}>
            View it in history
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function SurveyBody({ surveyType, canViewHistory }: { surveyType: SurveyType; canViewHistory: boolean }) {
  const overview = useSelfOverview(surveyType);
  if (overview.isPending) return <FormSkeleton />;
  if (overview.isError) return <QueryError error={overview.error} title="Could not load the self-assessment" onRetry={() => void overview.refetch()} />;
  const { draft } = overview.data;
  if (draft) return <SelfAssessmentForm key={draft.assessment.id} surveyType={surveyType} draft={draft} />;
  return <StartCard surveyType={surveyType} overview={overview.data} canViewHistory={canViewHistory} />;
}

/**
 * /self-assessment — the operator's own rating of its service (assessments.self),
 * any time and as often as it likes, per survey type it runs. Each cycle's
 * report uses the latest one submitted before its assessment window closed.
 */
export default function SelfAssessmentPage() {
  const { hasTask } = useSession();
  const types = useSelfTypes();
  const [params, setParams] = useSearchParams();
  const surveyTypes = types.data?.surveyTypes ?? [];
  const surveyType = surveyTypes.find((type) => type === params.get('type')) ?? surveyTypes[0];
  const tabs =
    surveyTypes.length > 1 && surveyType
      ? {
          tabs: surveyTypes.map((type) => ({ id: type, label: SURVEY_LABELS[type] })),
          value: surveyType,
          onChange: (id: string) =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                next.set('type', id);
                return next;
              },
              { replace: true },
            ),
          'aria-label': 'Survey type',
        }
      : undefined;

  return (
    <>
      <PageHeader
        eyebrow="Operator"
        title="Self-assessment"
        context="Rate your own service whenever you like. Each cycle's report uses the latest self-assessment you submitted before its assessment window closed."
        tabs={tabs}
      />
      <p className={styles.note}>
        <Icon name="info" size={16} className={styles.noteIcon} />
        {SELF_NOTE}
      </p>
      {types.isPending ? (
        <div className={styles.headerSkeleton} aria-busy="true" aria-label="Loading your survey types">
          <Skeleton width="60%" height={14} />
          <Skeleton height={44} radius={6} />
        </div>
      ) : types.isError ? (
        <QueryError error={types.error} title="Could not load the self-assessment" onRetry={() => void types.refetch()} />
      ) : surveyType ? (
        <SurveyBody key={surveyType} surveyType={surveyType} canViewHistory={hasTask('assessments.view')} />
      ) : null}
    </>
  );
}
