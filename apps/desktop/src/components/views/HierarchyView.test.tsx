import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTaskStore, type Task } from '@mindwtr/core';

import { HierarchyView } from './HierarchyView';
import { LanguageProvider } from '../../contexts/language-context';
import { useUiStore } from '../../store/ui-store';

type TaskStoreState = ReturnType<typeof useTaskStore.getState>;

type BatchUpdate = { id: string; updates: Partial<Task> };
type LinkMock = ReturnType<typeof vi.fn>;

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

const seedLinkMocks = (): { batchUpdateTasks: LinkMock; addTask: LinkMock } => {
    const batchUpdateTasks = vi.fn(async () => ({ success: true }));
    const addTask = vi.fn(async (title: string) => {
        const created = makeTask({ id: `created-${title}`, title });
        useTaskStore.setState((state) => ({ _allTasks: [...state._allTasks, created] }));
        return { success: true, id: created.id };
    });
    useTaskStore.setState({
        batchUpdateTasks: batchUpdateTasks as unknown as TaskStoreState['batchUpdateTasks'],
        addTask: addTask as unknown as TaskStoreState['addTask'],
    });
    return {
        batchUpdateTasks: batchUpdateTasks as unknown as LinkMock,
        addTask: addTask as unknown as LinkMock,
    };
};

const lastBatch = (batchUpdateTasks: LinkMock): BatchUpdate[] => {
    const calls = batchUpdateTasks.mock.calls as unknown as Array<[BatchUpdate[]]>;
    return calls.length > 0 ? calls[calls.length - 1][0] : [];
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
        useUiStore.setState({ setEditingTaskId: vi.fn(), editingTaskId: null });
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

    it('drills into a task when its node is clicked', async () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
        ]);

        renderView();
        fireEvent.click(screen.getByRole('button', { name: 'Write docs' }));

        await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('docs'));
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

    it('opens the task editor when a node is double-clicked', () => {
        const setEditingTaskId = vi.fn();
        useUiStore.setState({ setEditingTaskId });
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
        ]);

        renderView();
        fireEvent.doubleClick(screen.getByRole('button', { name: 'Write docs' }));

        expect(setEditingTaskId).toHaveBeenCalledWith('docs');
    });

    it('opens the task editor dialog inside the hierarchy view', async () => {
        useUiStore.setState({
            setEditingTaskId: (value: string | null) => useUiStore.setState({ editingTaskId: value }),
        });
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
        ]);

        renderView();
        fireEvent.doubleClick(screen.getByRole('button', { name: 'Write docs' }));

        await waitFor(() => expect(useUiStore.getState().editingTaskId).toBe('docs'));
        const dialog = await screen.findByRole('dialog', { name: /edit task/i });
        expect(within(dialog).getByDisplayValue('Write docs')).toBeInTheDocument();
    });

    it('opens a context menu with hierarchy actions', () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
        ]);

        renderView();
        fireEvent.contextMenu(screen.getByRole('button', { name: 'Write docs' }));

        const menu = screen.getByRole('menu', { name: 'Task actions' });
        expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent?.trim())).toEqual([
            'Show task graph',
            'Add subtask',
            'Add parent task',
            'Link subtask',
            'Link parent',
        ]);
    });

    it('jumps to the task graph of a contextual task', () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
            makeTask({ id: 'taxes', title: 'Pay taxes', links: { parents: [], children: ['receipts'] } }),
            makeTask({ id: 'receipts', title: 'Collect receipts', links: { parents: ['taxes'], children: [] } }),
        ]);

        renderView();
        fireEvent.change(screen.getByRole('combobox'), { target: { value: '__all__' } });
        fireEvent.contextMenu(screen.getByRole('button', { name: 'Collect receipts' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Show task graph' }));

        expect(screen.getByRole('combobox')).toHaveValue('taxes');
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('links an existing task as a subtask from the context menu', async () => {
        const { batchUpdateTasks } = seedLinkMocks();
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
            makeTask({ id: 'polish', title: 'Polish copy' }),
        ]);

        renderView();
        fireEvent.contextMenu(screen.getByRole('button', { name: 'Write docs' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Link subtask' }));

        const dialog = screen.getByRole('dialog', { name: 'Choose a subtask' });
        fireEvent.click(within(dialog).getByRole('button', { name: /Polish copy/ }));

        await waitFor(() => expect(batchUpdateTasks).toHaveBeenCalled());
        const updates = lastBatch(batchUpdateTasks);
        expect(updates.find((update) => update.id === 'polish')?.updates.links?.parents).toEqual(['docs']);
        expect(updates.find((update) => update.id === 'docs')?.updates.links?.children).toEqual(['polish']);
        await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    });

    it('hides done and archived tasks in the picker until they are requested', () => {
        seedLinkMocks();
        seedTasks([
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: [], children: ['draft'] } }),
            makeTask({ id: 'draft', title: 'Draft outline', links: { parents: ['docs'], children: [] } }),
            makeTask({ id: 'open', title: 'Open question' }),
            makeTask({ id: 'done', title: 'Finished research', status: 'done' }),
            makeTask({ id: 'archived', title: 'Dropped idea', status: 'archived' }),
        ]);

        renderView();
        fireEvent.contextMenu(screen.getByRole('button', { name: 'Write docs' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Link subtask' }));

        const dialog = screen.getByRole('dialog', { name: 'Choose a subtask' });
        expect(within(dialog).queryByText('Finished research')).not.toBeInTheDocument();
        expect(within(dialog).getByText('Open question')).toBeInTheDocument();

        fireEvent.click(within(dialog).getByLabelText('Show done & archived'));

        expect(within(screen.getByRole('dialog')).getByText('Finished research')).toBeInTheDocument();
        expect(within(screen.getByRole('dialog')).getByText('Dropped idea')).toBeInTheDocument();
    });

    it('creates a parent task from the context menu', async () => {
        const { addTask, batchUpdateTasks } = seedLinkMocks();
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['docs'] } }),
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: ['launch'], children: [] } }),
        ]);

        renderView();
        fireEvent.contextMenu(screen.getByRole('button', { name: 'Write docs' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Add parent task' }));

        const dialog = screen.getByRole('dialog', { name: 'Add parent task' });
        fireEvent.change(within(dialog).getByLabelText('New task title'), { target: { value: 'Ship release' } });
        fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

        await waitFor(() => expect(addTask).toHaveBeenCalled());
        expect(addTask.mock.calls[0][0]).toBe('Ship release');
        expect(addTask.mock.calls[0][1]).toEqual(expect.objectContaining({ status: 'next' }));

        await waitFor(() => expect(batchUpdateTasks).toHaveBeenCalled());
        const updates = lastBatch(batchUpdateTasks);
        expect(updates.find((update) => update.id === 'created-Ship release')?.updates.links?.children).toEqual(['docs']);
        expect(updates.find((update) => update.id === 'docs')?.updates.links?.parents).toEqual(['launch', 'created-Ship release']);
    });

    it('shows one node per recurring series with its completed occurrence count', () => {
        seedTasks([
            makeTask({ id: 'launch', title: 'Launch app', links: { parents: [], children: ['live'] } }),
            makeTask({
                id: 'occ-1',
                title: 'Weekly review (first)',
                status: 'done',
                createdAt: '2026-06-01T00:00:00.000Z',
                updatedAt: '2026-06-01T00:00:00.000Z',
                recurrence: { rule: 'weekly', seriesId: 'review-series' },
                links: { parents: ['launch'], children: [] },
            }),
            makeTask({
                id: 'occ-2',
                title: 'Weekly review (second)',
                status: 'done',
                createdAt: '2026-06-08T00:00:00.000Z',
                updatedAt: '2026-06-08T00:00:00.000Z',
                recurrence: { rule: 'weekly', seriesId: 'review-series' },
                links: { parents: ['launch'], children: [] },
            }),
            makeTask({
                id: 'live',
                title: 'Weekly review (live)',
                createdAt: '2026-06-15T00:00:00.000Z',
                updatedAt: '2026-06-15T00:00:00.000Z',
                recurrence: { rule: 'weekly', seriesId: 'review-series' },
                links: { parents: ['launch'], children: [] },
            }),
        ]);

        renderView();

        expect(screen.getByRole('button', { name: 'Weekly review (live)' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Weekly review (first)' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Weekly review (second)' })).not.toBeInTheDocument();
        expect(screen.getByLabelText('Completed times: 2')).toBeInTheDocument();
    });

    it('lists a recurring series once in the picker', () => {
        seedLinkMocks();
        seedTasks([
            makeTask({ id: 'docs', title: 'Write docs', links: { parents: [], children: ['draft'] } }),
            makeTask({ id: 'draft', title: 'Draft outline', links: { parents: ['docs'], children: [] } }),
            makeTask({
                id: 'occ-done',
                title: 'Weekly review (done)',
                status: 'done',
                createdAt: '2026-06-01T00:00:00.000Z',
                updatedAt: '2026-06-01T00:00:00.000Z',
                recurrence: { rule: 'weekly', seriesId: 'review-series' },
            }),
            makeTask({
                id: 'occ-live',
                title: 'Weekly review (live)',
                createdAt: '2026-06-08T00:00:00.000Z',
                updatedAt: '2026-06-08T00:00:00.000Z',
                recurrence: { rule: 'weekly', seriesId: 'review-series' },
            }),
        ]);

        renderView();
        fireEvent.contextMenu(screen.getByRole('button', { name: 'Write docs' }));
        fireEvent.click(screen.getByRole('menuitem', { name: 'Link subtask' }));

        const dialog = screen.getByRole('dialog', { name: 'Choose a subtask' });
        expect(within(dialog).getByText('Weekly review (live)')).toBeInTheDocument();
        expect(within(dialog).queryByText('Weekly review (done)')).not.toBeInTheDocument();
    });
});
