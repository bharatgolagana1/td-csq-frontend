import { Link, useParams } from 'react-router-dom';

import { useAssessment } from '@/api/assessments';
import { isApiError } from '@/api/client';
import { useCycle } from '@/api/cycles';
import { useSession } from '@/auth/session';
import { Icon } from '@/design/icons';
import { Card, EmptyState, KeyValue, PageHeader, Pill, Skeleton, Tag } from '@/design/primitives';
import { QueryError } from '@/design/primitives/QueryError/QueryError';
import { AnswerSummary, groupsFromDetail } from '@/features/assessmentForm';
import { DIRECTION_LABELS } from '@/lib/directionLabels';
import { DEFAULT_TZ, describeTimeZone, formatDateTime, formatInt, formatRating, humanise } from '@/lib/format';

import { DRAFT_SCORE_LABEL, HiddenScore } from './HiddenScore';
import styles from './history.module.css';
import { assessorLabel, cycleOf, isIdentityHidden, isScoreHidden, KIND_LABELS, kindVariant, rowAnswerMode, STATUS_LABELS, statusPillVariant, SURVEY_LABELS, surveyVariant, TYPE_LABELS } from './historyLabels';

function DetailSkeleton() {
  return (
    <div className={styles.detail} aria-busy="true" aria-label="Loading the assessment">
      <Skeleton height={160} radius={10} />
      <Skeleton width="30%" height={20} />
      <Skeleton height={64} radius={6} />
      <Skeleton height={64} radius={6} />
      <Skeleton height={64} radius={6} />
    </div>
  );
}

/** 403 on a customer's return: the role lists customer assessments but may not open them (no `assessments.details`). */
function NoCustomerAccess() {
  const { role } = useSession();
  return (
    <EmptyState
      icon="lock"
      title="You don't have access to individual customer assessments"
      description={`Your role (${humanise(role.code)}) lists customer assessments in History but cannot open their answers. Ask an administrator for the "View customer assessment details" permission if you need it.`}
    />
  );
}

/** /history/:id — one read-only return: its survey (Domestic / International, beside the title), identity (masked per setting), status, score (hidden without assessments.scores), answers and the remark by category. */
export default function AssessmentPage() {
  const { id } = useParams<{ id: string }>();
  const { hasTask } = useSession();
  const query = useAssessment(id);
  const data = query.data;
  // The cycle carries the zone; readable only with cycles.view, else the default zone.
  const cycle = useCycle(data?.cycle?.id, hasTask('cycles.view'));
  const tz = cycle.data?.tz ?? DEFAULT_TZ;
  const zone = describeTimeZone(tz);
  const scoreHidden = data !== undefined && isScoreHidden(data, hasTask('assessments.scores'));
  const draft = data !== undefined && data.status !== 'SUBMITTED';
  const rating = (value: number | null) => (draft ? <HiddenScore label={DRAFT_SCORE_LABEL} /> : scoreHidden ? <HiddenScore /> : formatRating(value));

  const title = data ? (data.kind === 'SELF' ? 'Self-assessment' : 'Customer assessment') : 'Assessment';

  return (
    <>
      <PageHeader
        eyebrow="History"
        title={title}
        context={data ? `${data.operator.name} · ${data.cycle ? data.cycle.name : 'not tied to a cycle'}` : undefined}
        meta={
          data ? (
            <Pill variant={surveyVariant(data.surveyType)} dot={false}>
              {SURVEY_LABELS[data.surveyType]}
            </Pill>
          ) : undefined
        }
        breadcrumbs={[{ label: 'History', to: '..' }, { label: data ? (data.cycle?.code ?? title) : '…' }]}
        actions={
          <Link to=".." className={styles.backLink}>
            <Icon name="chevron-left" size={18} /> Back to history
          </Link>
        }
      />

      {query.isPending ? (
        <DetailSkeleton />
      ) : query.isError ? (
        isApiError(query.error, 'FORBIDDEN') ? (
          <NoCustomerAccess />
        ) : (
          <QueryError error={query.error} title="Could not load this assessment" onRetry={() => void query.refetch()} />
        )
      ) : !data ? null : (
        <div className={styles.detail}>
          <Card>
            <KeyValue
              columns={3}
              items={[
                {
                  key: 'Cycle',
                  value: data.cycle ? `${cycleOf(data).code} · ${cycleOf(data).name}` : 'Not tied to a cycle · each cycle uses the latest self-assessment submitted before it closes',
                },
                { key: 'Operator', value: data.operator.name },
                { key: 'Survey', value: `${SURVEY_LABELS[data.surveyType]} · ${data.survey.name} v${data.survey.version}` },
                {
                  key: 'Kind',
                  value: (
                    <Pill variant={kindVariant(data.kind)} dot={false} size="sm">
                      {KIND_LABELS[data.kind]}
                    </Pill>
                  ),
                },
                { key: 'Customer type', value: data.customerType ? TYPE_LABELS[data.customerType] : '—' },
                {
                  key: 'Assessor',
                  value: (
                    <span className={styles.identity}>
                      <span className={isIdentityHidden(data) ? styles.identityHidden : undefined}>{assessorLabel(data)}</span>
                      {data.assessor.email ? <span className={styles.identityEmail}>{data.assessor.email}</span> : null}
                      {isIdentityHidden(data) ? <Tag tone="outline">{data.anonymous ? 'Submitted anonymously' : 'Privacy setting'}</Tag> : null}
                      {data.anonymous && !isIdentityHidden(data) ? <Tag tone="outline">Submitted anonymously · hidden from the operator</Tag> : null}
                    </span>
                  ),
                },
                {
                  key: 'Status',
                  value: (
                    <Pill variant={statusPillVariant(data.status)} size="sm">
                      {STATUS_LABELS[data.status]}
                    </Pill>
                  ),
                },
                { key: 'Started', value: `${formatDateTime(data.startedAt, tz)} ${zone}`, mono: true },
                data.submittedAt || !data.lastSavedAt
                  ? { key: 'Submitted', value: data.submittedAt ? `${formatDateTime(data.submittedAt, tz)} ${zone}` : '—', mono: true }
                  : { key: 'Last saved', value: `${formatDateTime(data.lastSavedAt, tz)} ${zone}`, mono: true },
                { key: 'Answered', value: `${formatInt(data.progress.answered)} of ${formatInt(data.progress.total)}`, mono: true },
                ...(rowAnswerMode(data) === 'IMPORT_EXPORT'
                  ? [
                      { key: `${DIRECTION_LABELS.IMPORT} score`, value: rating(data.importScore), mono: true },
                      { key: `${DIRECTION_LABELS.EXPORT} score`, value: rating(data.exportScore), mono: true },
                    ]
                  : [{ key: 'Score', value: rating(data.score), mono: true }]),
              ]}
            />
            {data.kind === 'SELF' ? <p className={styles.selfNote}>Self scores are reported beside customer scores and never enter the published rating.</p> : null}
          </Card>

          <AnswerSummary groups={groupsFromDetail(data.answers, data.sectionRemarks)} answerMode={rowAnswerMode(data)} />
        </div>
      )}
    </>
  );
}
