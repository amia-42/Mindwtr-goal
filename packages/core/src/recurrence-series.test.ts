import { describe, expect, it } from 'vitest';
import { collapseRecurringTasks, getTaskRecurrenceSeriesId } from './recurrence-series';
import type { Task } from './types';

const makeTask = (id: string, overrides: Partial<Task> = {}): Task => ({
    id,
    title: id,
    status: 'next',
    contexts: [],
    tags: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
});

const seriesTask = (id: string, seriesId: string, overrides: Partial<Task> = {}): Task => makeTask(id, {
    recurrence: { rule: 'daily', seriesId },
    ...overrides,
});

describe('recurrence series collapsing', () => {
    it('reads the series id from the recurrence payload', () => {
        expect(getTaskRecurrenceSeriesId(seriesTask('a', 'series-1'))).toBe('series-1');
        expect(getTaskRecurrenceSeriesId(makeTask('b', { recurrence: { rule: 'daily' } }))).toBeNull();
        expect(getTaskRecurrenceSeriesId(makeTask('c', { recurrence: undefined }))).toBeNull();
    });

    it('keeps one live occurrence per series and counts completed rows', () => {
        const collapsed = collapseRecurringTasks([
            seriesTask('old-1', 'series-1', { status: 'done', updatedAt: '2026-01-01T00:00:00.000Z' }),
            seriesTask('old-2', 'series-1', { status: 'done', updatedAt: '2026-01-02T00:00:00.000Z' }),
            seriesTask('live', 'series-1', { status: 'next', updatedAt: '2026-01-03T00:00:00.000Z' }),
            makeTask('solo', { status: 'next' }),
        ]);
        expect(collapsed.tasks.map((task) => task.id)).toEqual(['live', 'solo']);
        expect(collapsed.keeperIdByTaskId.get('old-1')).toBe('live');
        expect(collapsed.keeperIdByTaskId.get('live')).toBe('live');
        expect(collapsed.completedCountByKeeperId.get('live')).toBe(2);
    });

    it('uses the cumulative progress when completed rows were pruned', () => {
        const collapsed = collapseRecurringTasks([
            seriesTask('live', 'series-1', {
                status: 'next',
                recurrence: { rule: 'daily', seriesId: 'series-1', count: 10, completedOccurrences: 4 },
            }),
        ]);
        expect(collapsed.completedCountByKeeperId.get('live')).toBe(4);
    });

    it('merges links of every occurrence into the keeper and drops self references', () => {
        const collapsed = collapseRecurringTasks([
            seriesTask('old', 'series-1', {
                status: 'done',
                links: { parents: ['parent-1'], children: ['child-1'] },
            }),
            seriesTask('live', 'series-1', {
                status: 'next',
                links: { parents: ['parent-1'], children: ['child-2', 'old'] },
            }),
            makeTask('child-1', { links: { parents: ['old'] } }),
        ]);
        const keeper = collapsed.tasks.find((task) => task.id === 'live');
        expect(keeper?.links?.parents).toEqual(['parent-1']);
        expect(keeper?.links?.children).toEqual(['child-1', 'child-2']);
        expect(collapsed.keeperIdByTaskId.get('old')).toBe('live');
        expect(collapsed.seriesById.get('series-1')?.taskIds).toEqual(['old', 'live']);
    });

    it('remaps links that point at collapsed occurrences', () => {
        const collapsed = collapseRecurringTasks([
            makeTask('parent', { links: { parents: [], children: ['old', 'live'] } }),
            seriesTask('old', 'series-1', { status: 'done' }),
            seriesTask('live', 'series-1', { status: 'next', updatedAt: '2026-01-02T00:00:00.000Z' }),
        ]);
        expect(collapsed.tasks.find((task) => task.id === 'parent')?.links?.children).toEqual(['live']);
        expect(collapsed.tasks.map((task) => task.id)).toEqual(['parent', 'live']);
    });

    it('leaves tasks without a series untouched', () => {
        const plain = makeTask('plain');
        const collapsed = collapseRecurringTasks([plain]);
        expect(collapsed.tasks).toEqual([plain]);
        expect(collapsed.completedCountByKeeperId.size).toBe(0);
    });
});
