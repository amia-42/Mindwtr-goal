import { buildTaskLinkUpdates, tFallback, useTaskStore } from '@mindwtr/core';
import { useUiStore } from '../../store/ui-store';

export type TaskLinkDirection = 'parent' | 'child';

type Translate = (key: string) => string;

const linkFailureLabel = (t: Translate, reason: 'missing' | 'deleted' | 'self' | 'cycle'): string => {
    if (reason === 'self') return tFallback(t, 'task.links.self', 'A task cannot be linked to itself');
    if (reason === 'cycle') return tFallback(t, 'task.links.cycle', 'That link would create a loop');
    if (reason === 'deleted') return tFallback(t, 'task.links.deleted', 'That task was deleted');
    return tFallback(t, 'task.links.missing', 'Task not found');
};

export async function applyTaskLink(
    t: Translate,
    taskId: string,
    otherTaskId: string,
    direction: TaskLinkDirection,
    operation: 'link' | 'unlink',
): Promise<boolean> {
    const state = useTaskStore.getState();
    const plan = buildTaskLinkUpdates(state._allTasks, {
        parentId: direction === 'parent' ? otherTaskId : taskId,
        childId: direction === 'parent' ? taskId : otherTaskId,
        operation,
    });
    if (!plan.ok) {
        useUiStore.getState().showToast(linkFailureLabel(t, plan.reason), 'error');
        return false;
    }
    if (!plan.changed) return true;
    const result = await state.batchUpdateTasks(plan.updates);
    if (!result.success) {
        useUiStore.getState().showToast(tFallback(t, 'task.links.updateFailed', 'Could not update task links'), 'error');
        return false;
    }
    return true;
}

export async function createLinkedTask(
    t: Translate,
    taskId: string,
    title: string,
    direction: TaskLinkDirection,
): Promise<boolean> {
    const state = useTaskStore.getState();
    const anchor = state._allTasks.find((candidate) => candidate.id === taskId);
    const trimmed = title.trim();
    if (!anchor || !trimmed) return false;
    const created = await state.addTask(trimmed, {
        status: 'next',
        ...(anchor.projectId ? { projectId: anchor.projectId } : {}),
        ...(anchor.areaId ? { areaId: anchor.areaId } : {}),
    });
    if (!created.success || !created.id) {
        useUiStore.getState().showToast(tFallback(t, 'task.links.createFailed', 'Could not create the task'), 'error');
        return false;
    }
    return applyTaskLink(t, taskId, created.id, direction, 'link');
}
