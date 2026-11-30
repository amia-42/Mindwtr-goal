import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTaskStore, type Task } from '@mindwtr/core';

import { HierarchyView } from './HierarchyView';
import { LanguageProvider } from '../../contexts/language-context';
import { useUiStore } from '../../store/ui-store';

type TaskStoreState = ReturnType<typeof useTaskStore.getState>;

const makeTask = (overrides: Partial<Task> & Pick<Task, 'id' | 'title'>): Task => ({
    status: 'next',
    tags: [],
    contexts: [],
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
    ...overrides,
});

const seedTasks = (tasks: Task[]) => {
    useTaskStore.setState({
        _allTasks: tasks,
        projects: [] as unknown as TaskStoreState['projects'],
    });
};

const renderView = () => render(
    <LanguageProvider>
        <HierarchyView />
    </LanguageProvider>,
);

const canvas = () => document.querySelector('[data-hierarchy-canvas]');

const pickOption = (value: string) => {
    const option = screen.getAllByRole('option').find((element) => element.getAttribute('data-value') === value);
    if (!option) throw new Error(`Missing option ${value}`);
    fireEvent.click(option);
};

describe('HierarchyView', () => {
    beforeEach(() => {
        useUiStore.setState({ setEditingTaskId: vi.fn() });
        seedTasks([]);
        window.localStorage.clear();
    });

    it('renders linked tasks as a hierarchy', () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: ['polish'] } }),
            makeTask({ id: 'polish', title: 'Polish copy', links: { parents: ['docs'], children: [] } }),
        ]);

        renderView();

        expect(screen.getByRole('button', { name: 'Launch app' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Write docs' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Polish copy' })).toBeInTheDocument();
        expect(canvas()).not.toBeNull();
    });

    it('drills into a task when its node is clicked', () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
        ]);

        renderView();
        fireEvent.click(screen.getByRole('button', { name: 'Write docs' }));

        expect(screen.getByRole('combobox')).toHaveValue('docs');
        expect(screen.getByText(/Showing/)).toBeInTheDocument();
    });

    it('shows every top-level task in all-roots mode', () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
            makeTask({ id: 'taxes', title: 'Pay taxes', links: { parents: [], children: ['receipts'] } }),
            makeTask({ id: 'receipts', title: 'Collect receipts', links: { parents: ['taxes'], children: [] } }),
        ]);

        renderView();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: '__all__' } });

        expect(screen.getByRole('button', { name: 'Launch app' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Pay taxes' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Collect receipts' })).toBeInTheDocument();
    });

    it('shows an empty state without tasks', () => {
        renderView();

        expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
        expect(
            screen.getByText('No tasks yet. Add tasks to see their hierarchy here.'),
        ).toBeInTheDocument();
    });

    it('explains that nothing is linked yet', () => {
        seedTasks([
            makeTask({ id: 'one', title: 'First task' }),
            makeTask({ id: 'two', title: 'Second task' }),
        ]);

        renderView();

        expect(
            screen.getByText('No linked tasks yet. Open a task and link a parent, subtask, or create a subtask.'),
        ).toBeInTheDocument();
        const options = within(screen.getByRole('combobox')).getAllByRole('option');
        expect(options.map((option) => option.textContent)).toEqual([
            'All top-level tasks',
            'First task',
            'Second task',
        ]);
    });

    it('orders top-level tasks by recursive subtask count by default', () => {
        seedTasks([
            makeTask({ id: 'small', title: 'Small root', links: { parents: [], children: ['small-child'] } }),
            makeTask({ id: 'small-child', title: 'Small child', links: { parents: ['small'], children: [] } }),
            makeTask({ id: 'big', title: 'Big root', links: { parents: [], children: ['big-child'] } }),
            makeTask({ id: 'big-child', title: 'Big child', links: { parents: ['big'], children: ['big-leaf'] } }),
            makeTask({ id: 'big-leaf', title: 'Big leaf', links: { parents: ['big-child'], children: [] } }),
        ]);

        renderView();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: '__all__' } });

        const text = canvas()?.textContent ?? '';
        expect(text.indexOf('Big root')).toBeGreaterThanOrEqual(0);
        expect(text.indexOf('Big root')).toBeLessThan(text.indexOf('Small root'));
        expect(text).toContain('2 subtasks');
        expect(text).toContain('1 subtask');
    });

    it('sorts top-level tasks when a sort field is chosen', () => {
        seedTasks([
            makeTask({
                id: 'zeta',
                title: 'Zeta root',
                dueDate: '2026-01-05',
                links: { parents: [], children: ['zeta-child'] },
            }),
            makeTask({ id: 'zeta-child', title: 'Zeta child', links: { parents: ['zeta'], children: [] } }),
            makeTask({
                id: 'alpha',
                title: 'Alpha root',
                dueDate: '2026-03-05',
                links: { parents: [], children: ['alpha-child'] },
            }),
            makeTask({ id: 'alpha-child', title: 'Alpha child', links: { parents: ['alpha'], children: ['alpha-leaf'] } }),
            makeTask({ id: 'alpha-leaf', title: 'Alpha leaf', links: { parents: ['alpha-child'], children: [] } }),
        ]);

        renderView();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: '__all__' } });

        expect((canvas()?.textContent ?? '').indexOf('Alpha root')).toBeLessThan(
            (canvas()?.textContent ?? '').indexOf('Zeta root'),
        );

        fireEvent.click(screen.getByRole('combobox', { name: 'Sort' }));
        pickOption('due');

        expect((canvas()?.textContent ?? '').indexOf('Zeta root')).toBeLessThan(
            (canvas()?.textContent ?? '').indexOf('Alpha root'),
        );
    });

    it('groups top-level tasks by the chosen axis', () => {
        const projects = [
            { id: 'work', title: 'Work' },
            { id: 'home', title: 'Personal' },
        ] as unknown as TaskStoreState['projects'];
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', projectId: 'work', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', projectId: 'work', links: { parents: ['launch'], children: [] } }),
            makeTask({ id: 'taxes', title: 'Pay taxes', projectId: 'home', links: { parents: [], children: ['receipts'] } }),
            makeTask({ id: 'receipts', title: 'Collect receipts', projectId: 'home', links: { parents: ['taxes'], children: [] } }),
        ]);
        useTaskStore.setState({ _allProjects: projects, projects });

        renderView();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: '__all__' } });
        fireEvent.click(screen.getByRole('combobox', { name: 'Group' }));
        pickOption('project');

        const text = canvas()?.textContent ?? '';
        expect(text.indexOf('Work')).toBeGreaterThanOrEqual(0);
        expect(text.indexOf('Personal')).toBeGreaterThanOrEqual(0);
        expect(text.indexOf('Work')).toBeLessThan(text.indexOf('Launch app'));
        expect(text.indexOf('Personal')).toBeLessThan(text.indexOf('Pay taxes'));
    });

    it('keeps the chosen sort and grouping for the next visit', () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
        ]);

        const first = renderView();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: '__all__' } });
        fireEvent.click(screen.getByRole('combobox', { name: 'Group' }));
        pickOption('area');
        first.unmount();

        renderView();

        expect(screen.getByRole('combobox', { name: 'Group' })).toHaveTextContent('Area');
        expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Most subtasks');
    });
});
