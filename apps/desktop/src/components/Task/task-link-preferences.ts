import type { SortField, Task } from '@mindwtr/core';
import { usePersistedViewState } from '../../hooks/usePersistedViewState';
import { FOCUS_AXES, sanitizeAxis, type TaskGroupAxis } from '../views/list/next-grouping';

export const TASK_LINK_PICKER_VIEW_STATE_STORAGE_KEY = 'mindwtr:task-links-picker:v1';
export const TASK_LINK_PICKER_SORT_OPTIONS: readonly SortField[] = ['title', 'due', 'start', 'priority', 'created', 'created-desc'];
export const DEFAULT_TASK_LINK_PICKER_SORT_BY: SortField = 'title';

export interface TaskLinkPickerViewState {
    sortBy: SortField;
    groupBy: TaskGroupAxis;
    showCompletedArchived: boolean;
}

export const DEFAULT_TASK_LINK_PICKER_VIEW_STATE: TaskLinkPickerViewState = {
    sortBy: DEFAULT_TASK_LINK_PICKER_SORT_BY,
    groupBy: 'none',
    showCompletedArchived: false,
};

export const sanitizeTaskLinkPickerViewState = (
    value: unknown,
    fallback: TaskLinkPickerViewState,
): TaskLinkPickerViewState => {
    const record = value && typeof value === 'object' && !Array.isArray(value)
        ? value as Partial<Record<keyof TaskLinkPickerViewState, unknown>>
        : {};
    const sortBy = TASK_LINK_PICKER_SORT_OPTIONS.includes(record.sortBy as SortField)
        ? record.sortBy as SortField
        : fallback.sortBy;
    return {
        sortBy,
        groupBy: sanitizeAxis(FOCUS_AXES, record.groupBy, fallback.groupBy),
        showCompletedArchived: typeof record.showCompletedArchived === 'boolean'
            ? record.showCompletedArchived
            : fallback.showCompletedArchived,
    };
};

export const useTaskLinkPickerViewState = () => usePersistedViewState<TaskLinkPickerViewState>(
    TASK_LINK_PICKER_VIEW_STATE_STORAGE_KEY,
    DEFAULT_TASK_LINK_PICKER_VIEW_STATE,
    sanitizeTaskLinkPickerViewState,
);

export const isLinkableTaskStatus = (task: Task): boolean => task.status !== 'done' && task.status !== 'archived';
