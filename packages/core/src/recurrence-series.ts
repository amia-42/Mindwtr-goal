import type { Task } from './types';

export interface RecurrenceSeriesInfo {
    seriesId: string;
    keeperId: string;
    taskIds: string[];
    completedCount: number;
}

export interface CollapsedRecurrenceTasks {
    tasks: Task[];
    seriesById: Map<string, RecurrenceSeriesInfo>;
    keeperIdByTaskId: Map<string, string>;
    completedCountByKeeperId: Map<string, number>;
}

const isDeletedTask = (task: Task): boolean => Boolean(task.deletedAt || task.purgedAt);
const isCompletedStatus = (task: Task): boolean => task.status === 'done' || task.status === 'archived';

export const getTaskRecurrenceSeriesId = (task: Task): string | null => {
    const recurrence = task.recurrence;
    if (!recurrence || typeof recurrence !== 'object') return null;
    const seriesId = typeof recurrence.seriesId === 'string' ? recurrence.seriesId.trim() : '';
    return seriesId || null;
};

const progressOf = (task: Task): number => {
    const recurrence = task.recurrence;
    if (!recurrence || typeof recurrence !== 'object') return 0;
    const progress = recurrence.completedOccurrences;
    return typeof progress === 'number' && Number.isFinite(progress) && progress > 0 ? Math.floor(progress) : 0;
};

const occurrenceKey = (task: Task): string => `${task.updatedAt ?? ''}|${task.createdAt ?? ''}|${task.id}`;

const pickKeeper = (members: Task[]): Task => {
    const live = members.filter((task) => !isDeletedTask(task) && !isCompletedStatus(task));
    const pool = live.length > 0
        ? live
        : members.filter((task) => !isDeletedTask(task)).length > 0
            ? members.filter((task) => !isDeletedTask(task))
            : members;
    return pool.reduce((best, task) => (occurrenceKey(task) > occurrenceKey(best) ? task : best));
};

export const collapseRecurringTasks = (tasks: Task[]): CollapsedRecurrenceTasks => {
    const membersBySeries = new Map<string, Task[]>();
    const keeperIdByTaskId = new Map<string, string>();
    for (const task of tasks) {
        const seriesId = getTaskRecurrenceSeriesId(task);
        if (!seriesId) continue;
        const members = membersBySeries.get(seriesId);
        if (members) members.push(task);
        else membersBySeries.set(seriesId, [task]);
    }

    const seriesById = new Map<string, RecurrenceSeriesInfo>();
    const completedCountByKeeperId = new Map<string, number>();
    const keeperIds = new Set<string>();
    for (const [seriesId, members] of membersBySeries) {
        const keeper = pickKeeper(members);
        keeperIds.add(keeper.id);
        for (const member of members) keeperIdByTaskId.set(member.id, keeper.id);
        const completedRows = members.filter((member) => isCompletedStatus(member)).length;
        const progress = members.reduce((max, member) => Math.max(max, progressOf(member)), 0);
        const completedCount = Math.max(completedRows, progress);
        completedCountByKeeperId.set(keeper.id, completedCount);
        seriesById.set(seriesId, {
            seriesId,
            keeperId: keeper.id,
            taskIds: members.map((member) => member.id),
            completedCount,
        });
    }

    const keeperLinks = new Map<string, { parents: string[]; children: string[] }>();
    for (const members of membersBySeries.values()) {
        const keeperId = keeperIdByTaskId.get(members[0].id) ?? members[0].id;
        const parents = new Set<string>();
        const children = new Set<string>();
        for (const member of members) {
            for (const id of member.links?.parents ?? []) parents.add(keeperIdByTaskId.get(id) ?? id);
            for (const id of member.links?.children ?? []) children.add(keeperIdByTaskId.get(id) ?? id);
        }
        parents.delete(keeperId);
        children.delete(keeperId);
        keeperLinks.set(keeperId, { parents: [...parents], children: [...children] });
    }

    const mapLinkIds = (task: Task, ids: string[] | undefined): string[] => {
        const mapped = new Set<string>();
        for (const id of ids ?? []) {
            const keeper = keeperIdByTaskId.get(id) ?? id;
            if (keeper !== task.id) mapped.add(keeper);
        }
        return [...mapped];
    };

    const collapsed: Task[] = [];
    for (const task of tasks) {
        const keeperId = keeperIdByTaskId.get(task.id);
        if (keeperId && keeperId !== task.id) continue;
        const merged = keeperId ? keeperLinks.get(keeperId) : undefined;
        const parents = merged ? merged.parents : mapLinkIds(task, task.links?.parents);
        const children = merged ? merged.children : mapLinkIds(task, task.links?.children);
        if (parents.length > 0 || children.length > 0) {
            collapsed.push({ ...task, links: { parents, children } });
        } else {
            collapsed.push({ ...task, links: undefined });
        }
    }

    return {
        tasks: collapsed,
        seriesById,
        keeperIdByTaskId,
        completedCountByKeeperId,
    };
};
