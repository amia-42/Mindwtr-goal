import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Search, X } from 'lucide-react';
import {
    buildTaskLinkIndex,
    collapseRecurringTasks,
    collectLinkedIds,
    getLinkedChildIds,
    getLinkedParentIds,
    sortTasksBySavedPreference,
    tFallback,
    useTaskStore,
    type Task,
} from '@mindwtr/core';
import { cn } from '../../lib/utils';
import { FOCUS_AXES, groupTasks } from '../views/list/next-grouping';
import { ViewControls } from '../views/list/ViewControls';
import type { TaskLinkDirection } from './task-link-actions';
import {
    DEFAULT_TASK_LINK_PICKER_SORT_BY,
    isLinkableTaskStatus,
    TASK_LINK_PICKER_SORT_OPTIONS,
    useTaskLinkPickerViewState,
    type TaskLinkPickerViewState,
} from './task-link-preferences';

const PICKER_RESULT_LIMIT = 100;

interface TaskLinkPickerDialogProps {
    taskId: string;
    direction: TaskLinkDirection;
    t: (key: string) => string;
    busy?: boolean;
    viewState?: TaskLinkPickerViewState;
    onChangeViewState?: Dispatch<SetStateAction<TaskLinkPickerViewState>>;
    onSelect: (candidate: Task) => void;
    onClose: () => void;
}

export function TaskLinkPickerDialog({
    taskId,
    direction,
    t,
    busy = false,
    viewState,
    onChangeViewState,
    onSelect,
    onClose,
}: TaskLinkPickerDialogProps) {
    const allTasks = useTaskStore((state) => state._allTasks);
    const areas = useTaskStore((state) => state.areas);
    const projects = useTaskStore((state) => state.projects);
    const theme = useTaskStore((state) => state.settings?.theme);
    const [internalViewState, setInternalViewState] = useTaskLinkPickerViewState();
    const pickerViewState = viewState ?? internalViewState;
    const setPickerViewState = onChangeViewState ?? setInternalViewState;
    const [query, setQuery] = useState('');

    const collapsedTasks = useMemo(() => collapseRecurringTasks(allTasks), [allTasks]);
    const keeperId = collapsedTasks.keeperIdByTaskId.get(taskId) ?? taskId;
    const linkIndex = useMemo(() => buildTaskLinkIndex(collapsedTasks.tasks), [collapsedTasks]);
    const parentIds = useMemo(() => getLinkedParentIds(linkIndex, keeperId), [keeperId, linkIndex]);
    const childIds = useMemo(() => getLinkedChildIds(linkIndex, keeperId), [keeperId, linkIndex]);

    const projectMap = useMemo(
        () => new Map(projects.map((project) => [project.id, project])),
        [projects],
    );

    const pickerCandidates = useMemo(() => {
        const excluded = new Set<string>([keeperId]);
        if (direction === 'parent') {
            for (const id of parentIds) excluded.add(id);
            for (const id of collectLinkedIds(linkIndex, keeperId, 'child')) excluded.add(id);
        } else {
            for (const id of childIds) excluded.add(id);
            for (const id of collectLinkedIds(linkIndex, keeperId, 'parent')) excluded.add(id);
        }
        const needle = query.trim().toLowerCase();
        const matches = collapsedTasks.tasks
            .filter((candidate) => !candidate.deletedAt && !candidate.purgedAt && !excluded.has(candidate.id))
            .filter((candidate) => pickerViewState.showCompletedArchived || isLinkableTaskStatus(candidate))
            .filter((candidate) => !needle || candidate.title.toLowerCase().includes(needle));
        const sorted = sortTasksBySavedPreference(matches, pickerViewState.sortBy, { projects });
        return sorted.slice(0, PICKER_RESULT_LIMIT);
    }, [
        childIds,
        collapsedTasks,
        direction,
        keeperId,
        linkIndex,
        parentIds,
        pickerViewState.showCompletedArchived,
        pickerViewState.sortBy,
        projects,
        query,
    ]);

    const pickerGroups = useMemo(
        () => groupTasks(pickerViewState.groupBy, {
            tasks: pickerCandidates,
            areas,
            projectMap,
            t,
            theme,
        }),
        [areas, pickerCandidates, pickerViewState.groupBy, projectMap, t, theme],
    );

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    const pickerLabel = direction === 'parent'
        ? tFallback(t, 'task.links.chooseParent', 'Choose a parent task')
        : tFallback(t, 'task.links.chooseChild', 'Choose a subtask');

    const renderPickerOption = (candidate: Task) => (
        <li key={candidate.id}>
            <button
                type="button"
                disabled={busy}
                onClick={() => onSelect(candidate)}
                className={cn(
                    'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm text-popover-foreground transition-colors hover:bg-muted/40 disabled:opacity-60',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40',
                )}
            >
                <span className="min-w-0 truncate">{candidate.title}</span>
                <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {t(`status.${candidate.status}`)}
                </span>
            </button>
        </li>
    );

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24"
            role="dialog"
            aria-modal="true"
            aria-label={pickerLabel}
            onClick={onClose}
        >
            <div
                className="flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-border bg-popover shadow-xl"
                onClick={(event) => event.stopPropagation()}
            >
                <div className="flex items-center justify-between border-b border-border px-3 py-2">
                    <span className="text-sm font-medium text-popover-foreground">{pickerLabel}</span>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={tFallback(t, 'common.close', 'Close')}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted/40 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </div>
                <div className="flex items-center gap-2 border-b border-border px-3 py-2">
                    <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    <input
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') event.preventDefault();
                        }}
                        autoFocus
                        placeholder={tFallback(t, 'common.search', 'Search...')}
                        aria-label={tFallback(t, 'common.search', 'Search...')}
                        className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                    />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
                    <label className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                        <input
                            type="checkbox"
                            checked={pickerViewState.showCompletedArchived}
                            onChange={(event) => {
                                const checked = event.target.checked;
                                setPickerViewState((current) => ({ ...current, showCompletedArchived: checked }));
                            }}
                            className="h-3 w-3 rounded border-border accent-primary"
                        />
                        {tFallback(t, 'task.links.showCompletedArchived', 'Show done & archived')}
                    </label>
                    <ViewControls
                        sortBy={pickerViewState.sortBy}
                        defaultSortBy={DEFAULT_TASK_LINK_PICKER_SORT_BY}
                        sortByOptions={TASK_LINK_PICKER_SORT_OPTIONS}
                        onChangeSortBy={(nextSortBy) => setPickerViewState((current) => ({ ...current, sortBy: nextSortBy }))}
                        groupBy={pickerViewState.groupBy}
                        defaultGroupBy="none"
                        groupByOptions={FOCUS_AXES}
                        onChangeGroupBy={(nextGroupBy) => setPickerViewState((current) => ({ ...current, groupBy: nextGroupBy }))}
                        t={t}
                    />
                </div>
                <ul className="min-h-0 flex-1 overflow-y-auto py-1">
                    {pickerCandidates.length === 0 ? (
                        <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                            {tFallback(t, 'common.noMatches', 'No matches')}
                        </li>
                    ) : pickerViewState.groupBy === 'none' ? (
                        pickerCandidates.map(renderPickerOption)
                    ) : (
                        pickerGroups.map((group) => (
                            <li key={group.id} className="pb-1">
                                <div className="flex items-center justify-between gap-2 px-3 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    <span className="min-w-0 truncate">{group.title}</span>
                                    <span className="shrink-0 tabular-nums">{group.tasks.length}</span>
                                </div>
                                <ul>
                                    {group.tasks.map(renderPickerOption)}
                                </ul>
                            </li>
                        ))
                    )}
                </ul>
            </div>
        </div>
    );
}
