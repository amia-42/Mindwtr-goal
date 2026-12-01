import { useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, Link2, Plus, X } from 'lucide-react';
import {
    buildTaskLinkIndex,
    collapseRecurringTasks,
    getLinkedChildIds,
    getLinkedParentIds,
    tFallback,
    useTaskStore,
} from '@mindwtr/core';
import { TaskLinkPickerDialog } from './TaskLinkPickerDialog';
import { applyTaskLink, createLinkedTask, type TaskLinkDirection } from './task-link-actions';
import { isLinkableTaskStatus, useTaskLinkPickerViewState } from './task-link-preferences';

interface TaskLinksSectionProps {
    taskId?: string;
    t: (key: string) => string;
}

export function TaskLinksSection({ taskId, t }: TaskLinksSectionProps) {
    const allTasks = useTaskStore((state) => state._allTasks);
    const [pickerViewState, setPickerViewState] = useTaskLinkPickerViewState();
    const [pickerDirection, setPickerDirection] = useState<TaskLinkDirection | null>(null);
    const [childTitle, setChildTitle] = useState('');
    const [busy, setBusy] = useState(false);

    const task = useMemo(
        () => (taskId ? allTasks.find((candidate) => candidate.id === taskId) : undefined),
        [allTasks, taskId],
    );
    const collapsedTasks = useMemo(() => collapseRecurringTasks(allTasks), [allTasks]);
    const seriesTaskId = taskId ? collapsedTasks.keeperIdByTaskId.get(taskId) ?? taskId : taskId;
    const linkIndex = useMemo(() => buildTaskLinkIndex(collapsedTasks.tasks), [collapsedTasks]);
    const taskById = useMemo(
        () => new Map(collapsedTasks.tasks.map((candidate) => [candidate.id, candidate])),
        [collapsedTasks],
    );
    const titleById = useMemo(
        () => new Map(collapsedTasks.tasks.map((candidate) => [candidate.id, candidate.title])),
        [collapsedTasks],
    );
    const isVisibleLinkedId = (id: string): boolean => {
        const linked = taskById.get(id);
        if (!linked) return false;
        return pickerViewState.showCompletedArchived || isLinkableTaskStatus(linked);
    };
    const linkedParentIds = task && seriesTaskId ? getLinkedParentIds(linkIndex, seriesTaskId) : [];
    const linkedChildIds = task && seriesTaskId ? getLinkedChildIds(linkIndex, seriesTaskId) : [];
    const parentIds = linkedParentIds.filter(isVisibleLinkedId);
    const childIds = linkedChildIds.filter(isVisibleLinkedId);
    const hiddenLinkCount = (linkedParentIds.length - parentIds.length) + (linkedChildIds.length - childIds.length);

    if (!task || !taskId || !seriesTaskId) return null;

    const handlePick = async (otherTaskId: string) => {
        if (!pickerDirection) return;
        setBusy(true);
        const linked = await applyTaskLink(t, seriesTaskId, otherTaskId, pickerDirection, 'link');
        setBusy(false);
        if (linked) setPickerDirection(null);
    };

    const handleUnlink = async (direction: TaskLinkDirection, otherTaskId: string) => {
        await applyTaskLink(t, seriesTaskId, otherTaskId, direction, 'unlink');
    };

    const handleCreateChild = async () => {
        const title = childTitle.trim();
        if (!title || busy) return;
        setBusy(true);
        const created = await createLinkedTask(t, seriesTaskId, title, 'child');
        setBusy(false);
        if (created) setChildTitle('');
    };

    const groups: Array<{
        direction: TaskLinkDirection;
        label: string;
        ids: string[];
        Icon: typeof ArrowUpFromLine;
        emptyLabel: string;
        actionLabel: string;
    }> = [
        {
            direction: 'parent',
            label: tFallback(t, 'task.links.parents', 'Parent tasks'),
            ids: parentIds,
            Icon: ArrowUpFromLine,
            emptyLabel: tFallback(t, 'task.links.noParents', 'No parent task linked'),
            actionLabel: tFallback(t, 'task.links.linkParent', 'Link parent'),
        },
        {
            direction: 'child',
            label: tFallback(t, 'task.links.children', 'Subtasks'),
            ids: childIds,
            Icon: ArrowDownToLine,
            emptyLabel: tFallback(t, 'task.links.noChildren', 'No subtask linked'),
            actionLabel: tFallback(t, 'task.links.linkChild', 'Link subtask'),
        },
    ];

    return (
        <div className="space-y-3 border-t border-border pt-3" data-task-links-section>
            <div className="flex items-center justify-between gap-2 text-xs uppercase tracking-wide text-muted-foreground font-semibold">
                <span className="flex items-center gap-1.5">
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {tFallback(t, 'task.links.title', 'Task hierarchy')}
                </span>
                {hiddenLinkCount > 0 && (
                    <span className="text-[10px] font-normal normal-case tracking-normal text-muted-foreground/70">
                        {hiddenLinkCount} {tFallback(t, 'task.links.hiddenLinks', 'hidden done or archived')}
                    </span>
                )}
            </div>
            {groups.map(({ direction, label, ids, Icon, emptyLabel, actionLabel }) => (
                <div key={direction} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                            {label}
                        </span>
                        <button
                            type="button"
                            onClick={() => setPickerDirection(direction)}
                            className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                        >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                            {actionLabel}
                        </button>
                    </div>
                    {ids.length === 0 ? (
                        <p className="text-xs text-muted-foreground/70">{emptyLabel}</p>
                    ) : (
                        <ul className="flex flex-wrap gap-1.5">
                            {ids.map((id) => (
                                <li key={id}>
                                    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted/40 py-0.5 pl-2.5 pr-1 text-xs text-foreground">
                                        <span className="max-w-[18rem] truncate">{titleById.get(id) ?? id}</span>
                                        <button
                                            type="button"
                                            onClick={() => void handleUnlink(direction, id)}
                                            aria-label={tFallback(t, 'task.links.unlink', 'Remove link')}
                                            title={tFallback(t, 'task.links.unlink', 'Remove link')}
                                            className="inline-flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                        >
                                            <X className="h-3 w-3" aria-hidden="true" />
                                        </button>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            ))}
            <div className="flex items-center gap-2">
                <input
                    value={childTitle}
                    onChange={(event) => setChildTitle(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            void handleCreateChild();
                        }
                    }}
                    placeholder={tFallback(t, 'task.links.newSubtaskPlaceholder', 'New subtask title')}
                    aria-label={tFallback(t, 'task.links.newSubtaskPlaceholder', 'New subtask title')}
                    className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <button
                    type="button"
                    disabled={!childTitle.trim() || busy}
                    onClick={() => void handleCreateChild()}
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    {tFallback(t, 'task.links.createSubtask', 'Create subtask')}
                </button>
            </div>
            {pickerDirection && (
                <TaskLinkPickerDialog
                    taskId={seriesTaskId}
                    direction={pickerDirection}
                    t={t}
                    busy={busy}
                    viewState={pickerViewState}
                    onChangeViewState={setPickerViewState}
                    onSelect={(candidate) => void handlePick(candidate.id)}
                    onClose={() => setPickerDirection(null)}
                />
            )}
        </div>
    );
}
