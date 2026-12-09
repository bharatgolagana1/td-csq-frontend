import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

import { useAssessments, useExportAssessments } from '@/api/assessments';
import { useCycles } from '@/api/cycles';
import { useSession } from '@/auth/session';
import { Icon } from '@/design/icons';
import { Button, PageHeader, Pagination, Select, Toolbar, ToolbarCount, useToast } from '@/design/primitives';
import { QueryError } from '@/design/primitives/QueryError/QueryError';
import { DEFAULT_TZ, formatInt } from '@/lib/format';

import styles from './history.module.css';
import { HistoryTable } from './HistoryTable';
import { useHistoryQuery } from './useHistoryQuery';

const KIND_OPTIONS = [
  { value: '', label: 'All kinds' },
  { value: 'CUSTOMER', label: 'Customer' },
  { value: 'SELF', label: 'Self' },
];
const TYPE_OPTIONS = [
  { value: '', label: 'All customer types' },
  { value: 'FF', label: 'Freight forwarder' },
  { value: 'CB', label: 'Customs broker' },
];
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SUBMITTED', label: 'Submitted' },
];
const SURVEY_OPTIONS = [
  { value: '', label: 'Both surveys' },
  { value: 'DOMESTIC', label: 'Domestic' },
  { value: 'INTERNATIONAL', label: 'International' },
];

/** Why the export button is off or limited (its title). */
function exportTitle(cycleChosen: boolean, canViewDetails: boolean, kind: string): string | undefined {
  if (!cycleChosen) return 'Choose a cycle to export';
  if (canViewDetails) return undefined;
  if (kind === 'CUSTOMER') return 'Your role cannot export customer assessments; choose Self or All kinds to export self-assessments';
  return 'Exports self-assessments only: customer assessments need the “View customer assessment details” permission';
}

/**
 * /history — every assessment the caller may see; row → read-only return; CSV export per cycle (assessments.view).
 * Customer rows show their score with `assessments.scores` and open (and export) with `assessments.details`; self-assessments always do.
 */
export default function HistoryPage() {
  const { hasTask, scope, org } = useSession();
  const canViewScores = hasTask('assessments.scores');
  const canViewDetails = hasTask('assessments.details');
  const navigate = useNavigate();
  const toast = useToast();
  const state = useHistoryQuery();
  const list = useAssessments(state.query);
  const cycles = useCycles({ pageSize: 100, sort: '-createdAt' }, hasTask('cycles.view'));
  const exportCsv = useExportAssessments();

  // Opening a form creates a draft; only an actual save belongs in History.
  // The API must apply the same rule before pagination and counting.
  const rows = useMemo(
    () => (list.data?.data ?? []).filter((row) => row.status === 'SUBMITTED' || (row.status === 'DRAFT' && Boolean(row.lastSavedAt))),
    [list.data],
  );
  const total = list.data?.meta.total ?? 0;

  // Cycle filter options: the cycles list when permitted, else the cycles on this page.
  const cycleOptions = useMemo(() => {
    const seen = new Map<string, string>();
    cycles.data?.data.forEach((c) => seen.set(c.id, `${c.code} · ${c.name}`));
    rows.forEach((r) => {
      if (r.cycle && !seen.has(r.cycle.id)) seen.set(r.cycle.id, `${r.cycle.code} · ${r.cycle.name}`);
    });
    return [{ value: '', label: 'All cycles' }, ...Array.from(seen, ([value, label]) => ({ value, label }))];
  }, [cycles.data, rows]);
  const tzByCycle = useMemo(() => new Map(cycles.data?.data.map((c) => [c.id, c.tz]) ?? []), [cycles.data]);
  const tzOf = (cycleId: string | undefined) => (cycleId ? tzByCycle.get(cycleId) : undefined) ?? DEFAULT_TZ;

  const selectedCycle = state.filters.cycleId;
  // Without assessments.details the export is the self-assessments: it never asks for customer rows (the API answers 403).
  const exportKind = canViewDetails ? state.filters.kind : 'SELF';
  const canExport = Boolean(selectedCycle) && (canViewDetails || state.filters.kind !== 'CUSTOMER');
  const onExport = () => {
    if (!selectedCycle || !canExport) return;
    const code = cycleOptions.find((o) => o.value === selectedCycle)?.label.split(' · ')[0] ?? selectedCycle;
    exportCsv.mutate(
      {
        query: {
          cycleId: selectedCycle,
          ...(exportKind ? { kind: exportKind as 'CUSTOMER' | 'SELF' } : {}),
          ...(state.filters.status ? { status: state.filters.status as 'DRAFT' | 'SUBMITTED' } : {}),
        },
        fileName: `assessments-${code}.csv`,
      },
      { onError: (e) => toast.error('Export failed', { description: e instanceof Error ? e.message : undefined }) },
    );
  };

  return (
    <>
      <PageHeader
        eyebrow={scope.kind === 'ACO' ? 'Operator' : 'Assessments'}
        title="History"
        context={scope.kind === 'ACO' ? `Every assessment of ${org.name}: customer returns and your self-assessments.` : 'Every assessment across operators; assessor identity is masked for operator users.'}
        actions={
          <Button variant="secondary" icon={<Icon name="download" size={18} />} disabled={!canExport} loading={exportCsv.isPending} onClick={onExport} title={exportTitle(Boolean(selectedCycle), canViewDetails, state.filters.kind)}>
            {canViewDetails ? 'Export CSV' : 'Export self-assessments'}
          </Button>
        }
      />

      <Toolbar end={<ToolbarCount>{list.isPending ? '…' : `${formatInt(total)} ${total === 1 ? 'assessment' : 'assessments'}`}</ToolbarCount>}>
        <Select aria-label="Cycle" options={cycleOptions} value={state.filters.cycleId} size="sm" onChange={(e) => state.setFilter('cycleId', e.target.value)} wrapperClassName={styles.cycleSelect} />
        <Select aria-label="Kind" options={KIND_OPTIONS} value={state.filters.kind} size="sm" onChange={(e) => state.setFilter('kind', e.target.value)} />
        <Select aria-label="Customer type" options={TYPE_OPTIONS} value={state.filters.customerType} size="sm" onChange={(e) => state.setFilter('customerType', e.target.value)} />
        <Select aria-label="Status" options={STATUS_OPTIONS} value={state.filters.status} size="sm" onChange={(e) => state.setFilter('status', e.target.value)} />
        <Select aria-label="Survey" options={SURVEY_OPTIONS} value={state.filters.surveyType} size="sm" onChange={(e) => state.setFilter('surveyType', e.target.value)} />
      </Toolbar>

      {list.isError ? (
        <QueryError error={list.error} title="Could not load assessments" onRetry={() => void list.refetch()} />
      ) : (
        <>
          <HistoryTable rows={rows} loading={list.isPending} sort={state.sort} onSortChange={state.setSort} statusFilter={state.filters.status as 'DRAFT' | 'SUBMITTED' | ''} onStatusChange={(status) => state.setFilter('status', status)} onOpen={(row) => navigate(row.id)} canViewScores={canViewScores} canViewDetails={canViewDetails} tzOf={tzOf} filtered={state.filtered} onClearFilters={state.clearFilters} />
          <Pagination page={state.page} pageSize={state.pageSize} total={total} onPageChange={state.setPage} onPageSizeChange={state.setPageSize} />
        </>
      )}
    </>
  );
}
