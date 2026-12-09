import { type ReactNode } from 'react';

import { type AssessmentStatus, type HistoryRow } from '@/api/assessments.types';
import { Icon } from '@/design/icons';
import tableStyles from '@/design/primitives/Table/Table.module.css';
import { type Column, EmptyState, Pill, type SortState, Table } from '@/design/primitives';
import { cn } from '@/lib/cn';
import { DIRECTION_LABELS } from '@/lib/directionLabels';
import { formatInt, formatRating } from '@/lib/format';

import { DRAFT_SCORE_LABEL, HiddenScore } from './HiddenScore';
import styles from './history.module.css';
import { assessorLabel, canOpenAssessment, cycleOf, isIdentityHidden, isScoreHidden, KIND_LABELS, kindVariant, rowAnswerMode, STATUS_LABELS, statusPillVariant, submittedCell, SURVEY_LABELS, surveyVariant, TYPE_LABELS } from './historyLabels';
import { useMediaQuery } from './useMediaQuery';

export type HistoryTableProps = {
  rows: HistoryRow[];
  loading: boolean;
  sort: SortState;
  onSortChange: (sort: SortState) => void;
  statusFilter?: AssessmentStatus | '';
  onStatusChange?: (status: AssessmentStatus) => void;
  /** Called for the rows that open (`canOpenAssessment`); the others are not clickable. */
  onOpen: (row: HistoryRow) => void;
  /** The session holds `assessments.scores`: without it a customer row's score shows as hidden. */
  canViewScores: boolean;
  /** The session holds `assessments.details`: without it a customer row does not open. */
  canViewDetails: boolean;
  /** Cycle id → IANA zone, for the submitted column. */
  tzOf: (cycleId: string | undefined) => string;
  filtered: boolean;
  onClearFilters: () => void;
};

/** When it was submitted; a draft says when it was last saved instead. */
function Submitted({ row, tz }: { row: HistoryRow; tz: string }) {
  const { saved, text } = submittedCell(row, tz);
  if (row.submittedAt) return <>{text}</>;
  return saved ? (
    <span className={styles.lastSaved}>
      <span className={styles.lastSavedLabel}>Last saved</span>
      <span>{text}</span>
    </span>
  ) : (
    <span className={styles.lastSavedLabel}>{text}</span>
  );
}

/** The phone card's last line: when it was submitted, or a draft's last save and progress. */
function cardStatusLine(row: HistoryRow, tz: string): string {
  const { saved, text } = submittedCell(row, tz);
  if (row.submittedAt) return `Submitted ${text}`;
  return `${saved ? `Last saved ${text}` : text} · ${formatInt(row.progress.answered)} of ${formatInt(row.progress.total)} answered`;
}

function SurveyPill({ row }: { row: HistoryRow }) {
  return (
    <Pill variant={surveyVariant(row.surveyType)} dot={false} size="sm">
      {SURVEY_LABELS[row.surveyType]}
    </Pill>
  );
}

/** The single score, or the import and the export score of an IMPORT_EXPORT assessment; a dash when it is withheld or the assessment is still a draft. */
function Score({ row, hidden }: { row: HistoryRow; hidden: boolean }) {
  if (row.status !== 'SUBMITTED') return <HiddenScore label={DRAFT_SCORE_LABEL} />;
  if (hidden) return <HiddenScore />;
  if (rowAnswerMode(row) !== 'IMPORT_EXPORT') return <>{formatRating(row.score)}</>;
  return (
    <span className={styles.scores}>
      <span>
        <span className={styles.scoreLabel}>{DIRECTION_LABELS.IMPORT}</span> {formatRating(row.importScore)}
      </span>
      <span>
        <span className={styles.scoreLabel}>{DIRECTION_LABELS.EXPORT}</span> {formatRating(row.exportScore)}
      </span>
    </span>
  );
}

function Empty({ filtered, onClearFilters }: { filtered: boolean; onClearFilters: () => void }): ReactNode {
  return filtered ? (
    <EmptyState
      icon="filter"
      size="sm"
      title="No assessments match these filters"
      action={
        <button type="button" className={styles.linkButton} onClick={onClearFilters}>
          Clear filters
        </button>
      }
    />
  ) : (
    <EmptyState icon="clipboard" size="sm" title="No assessments yet" description="Customer returns appear here as participants answer; your self-assessment once it is started." />
  );
}

/**
 * Cycle · survey (Domestic / International) · kind · customer type · assessor (masked e-mail) · status ·
 * submitted (a draft's last save) · score (import and export for an IMPORT_EXPORT assessment). Cards under 760px.
 */
export function HistoryTable({ rows, loading, sort, onSortChange, statusFilter = '', onStatusChange, onOpen, canViewScores, canViewDetails, tzOf, filtered, onClearFilters }: HistoryTableProps) {
  const phone = useMediaQuery('(max-width: 760px)');
  const canOpen = (row: HistoryRow) => canOpenAssessment(row, canViewDetails);
  const scoreOf = (row: HistoryRow) => <Score row={row} hidden={isScoreHidden(row, canViewScores)} />;

  if (phone) {
    if (loading) {
      return (
        <ul className={styles.cards} aria-busy="true" aria-label="Loading assessments">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} className={styles.cardSkeleton} />
          ))}
        </ul>
      );
    }
    if (rows.length === 0) return <Empty filtered={filtered} onClearFilters={onClearFilters} />;
    return (
      <ul className={styles.cards} aria-label="Assessments">
        {rows.map((row) => {
          const tz = tzOf(row.cycle?.id);
          const content = (
            <>
              <span className={styles.cardTop}>
                <span className={styles.cardCycle}>{cycleOf(row).code}</span>
                <Pill variant={statusPillVariant(row.status)} size="sm">
                  {STATUS_LABELS[row.status]}
                </Pill>
              </span>
              <span className={cn(styles.cardName, isIdentityHidden(row) && styles.identityHidden)}>{assessorLabel(row)}</span>
              {row.assessorEmailMasked ? <span className={styles.cardEmail}>{row.assessorEmailMasked}</span> : null}
              <span className={styles.cardMeta}>
                <SurveyPill row={row} />
                <Pill variant={kindVariant(row.kind)} dot={false} size="sm">
                  {KIND_LABELS[row.kind]}
                </Pill>
                {row.customerType ? (
                  <Pill variant="neutral" dot={false} size="sm" title={TYPE_LABELS[row.customerType]}>
                    {row.customerType}
                  </Pill>
                ) : null}
                <span className={styles.cardScore}>{scoreOf(row)}</span>
              </span>
              <span className={styles.cardSubmitted}>{cardStatusLine(row, tz)}</span>
            </>
          );
          return (
            <li key={row.id}>
              {canOpen(row) ? (
                <button type="button" className={styles.card} onClick={() => onOpen(row)}>
                  {content}
                </button>
              ) : (
                <div className={styles.card}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  const columns: Column<HistoryRow>[] = [
    {
      id: 'cycle',
      header: 'Cycle',
      cell: (r) => (
        <span className={styles.cycle}>
          <span className={styles.cycleCode}>{cycleOf(r).code}</span>
          <span className={styles.cycleName} title={cycleOf(r).name}>
            {cycleOf(r).name}
          </span>
        </span>
      ),
    },
    { id: 'surveyType', header: 'Survey', width: 130, sortable: true, cell: (r) => <SurveyPill row={r} /> },
    {
      id: 'kind',
      header: 'Kind',
      width: 110,
      sortable: true,
      cell: (r) => (
        <Pill variant={kindVariant(r.kind)} dot={false} size="sm">
          {KIND_LABELS[r.kind]}
        </Pill>
      ),
    },
    {
      id: 'customerType',
      header: 'Type',
      width: 80,
      sortable: true,
      hideBelow: 'md',
      cell: (r) =>
        r.customerType ? (
          <Pill variant="neutral" dot={false} size="sm" title={TYPE_LABELS[r.customerType]}>
            {r.customerType}
          </Pill>
        ) : (
          <span className={styles.dash}>—</span>
        ),
    },
    {
      id: 'assessor',
      header: 'Assessor',
      cell: (r) => (
        <span className={styles.assessor}>
          <span className={cn(styles.assessorName, isIdentityHidden(r) && styles.identityHidden)}>{assessorLabel(r)}</span>
          {r.anonymous && !isIdentityHidden(r) ? (
            <Pill variant="neutral" dot={false} size="sm" title="The customer asked that the operator and its airport never see who answered">
              Anonymous
            </Pill>
          ) : null}
          {r.assessorEmailMasked ? (
            <span className={styles.assessorEmail} title={r.assessorEmailMasked}>
              {r.assessorEmailMasked}
            </span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'status',
      header: onStatusChange ? (
        <button
          type="button"
          className={cn(tableStyles.sortButton, statusFilter && tableStyles.sortActive)}
          aria-label={`Status: ${statusFilter ? STATUS_LABELS[statusFilter] : 'All statuses'}. Show ${statusFilter === 'SUBMITTED' ? 'draft' : 'submitted'} assessments`}
          onClick={() => onStatusChange(statusFilter === 'SUBMITTED' ? 'DRAFT' : 'SUBMITTED')}
        >
          <span>Status</span>
          <Icon name={statusFilter ? (statusFilter === 'SUBMITTED' ? 'sort-desc' : 'sort-asc') : 'sort-none'} size={16} className={tableStyles.sortIcon} />
        </button>
      ) : 'Status',
      width: 120,
      cell: (r) => (
        <Pill variant={statusPillVariant(r.status)} size="sm">
          {STATUS_LABELS[r.status]}
        </Pill>
      ),
    },
    // Sorted by the date it shows: the submission, or a draft's last save (`activityAt`).
    { id: 'activityAt', header: 'Submitted', width: 172, sortable: true, mono: true, hideBelow: 'md', cell: (r) => <Submitted row={r} tz={tzOf(r.cycle?.id)} /> },
    { id: 'score', header: 'Score', width: 110, align: 'right', mono: true, cell: scoreOf },
  ];

  return (
    <Table
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      sort={['submittedAt', 'status'].includes(sort.id) ? undefined : sort}
      onSortChange={onSortChange}
      loading={loading}
      stickyHeader
      onRowClick={onOpen}
      isRowClickable={canOpen}
      caption="Assessments"
      empty={<Empty filtered={filtered} onClearFilters={onClearFilters} />}
    />
  );
}
