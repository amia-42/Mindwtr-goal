import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, GitBranch, Layers, Link2, ListTree, Network, Plus, Repeat } from 'lucide-react';
import {
    buildTaskHierarchyGraph,
    collapseRecurringTasks,
    collectHierarchyIds,
    findDefaultHierarchyRoot,
    findHierarchyTopRoot,
    FOCUS_SORT_OPTIONS,
    getHierarchyAncestorPath,
    layoutTaskHierarchyGraph,
    sortTasksBySavedPreference,
    tFallback,
    useTaskStore,
    type HierarchyLayoutEdge,
    type SortField,
    type Task,
    type TaskHierarchyLayout,
} from '@mindwtr/core';
import { useLanguage } from '../../contexts/language-context';
import { usePersistedViewState } from '../../hooks/usePersistedViewState';
import { cn } from '../../lib/utils';
import { useUiStore } from '../../store/ui-store';
import { TaskItem } from '../TaskItem';
import { TaskLinkCreateDialog } from '../Task/TaskLinkCreateDialog';
import { TaskLinkPickerDialog } from '../Task/TaskLinkPickerDialog';
import { applyTaskLink, type TaskLinkDirection } from '../Task/task-link-actions';
import { useTaskLinkPickerViewState } from '../Task/task-link-preferences';
import { FOCUS_AXES, groupTasks, sanitizeAxis, type TaskGroupAxis } from './list/next-grouping';
import { ViewControls } from './list/ViewControls';

const HIERARCHY_VIEW_STATE_STORAGE_KEY = 'mindwtr:view:hierarchy:v1';
const HIERARCHY_BLOCK_GAP = 40;
const HIERARCHY_DRILL_DELAY = 220;
const HIERARCHY_GROUP_HEADER_HEIGHT = 30;
const HIERARCHY_BLOCK_CAPTION_HEIGHT = 22;
const ALL_ROOTS_OPTION = '__all__';
const MENU_ITEM_CLASS = 'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-popover-foreground transition-colors hover:bg-muted/60 focus:bg-muted/60 focus:outline-none';

type HierarchyViewMode = 'single' | 'all';

type TaskMenuState = {
    taskId: string;
    x: number;
    y: number;
};

type TaskDialogState = {
    taskId: string;
    direction: TaskLinkDirection;
};

type HierarchyPersistedViewState = {
    rootId: string | null;
    mode: HierarchyViewMode;
    sortBy: SortField;
    groupBy: TaskGroupAxis;
};

const DEFAULT_HIERARCHY_VIEW_STATE: HierarchyPersistedViewState = {
    rootId: null,
    mode: 'single',
    sortBy: 'default',
    groupBy: 'none',
};

function sanitizeHierarchyViewState(value: unknown, fallback: HierarchyPersistedViewState): HierarchyPersistedViewState {
    const parsed = value && typeof value === 'object' && !Array.isArray(value)
        ? value as Partial<HierarchyPersistedViewState>
        : {};
    return {
        rootId: typeof parsed.rootId === 'string' && parsed.rootId.trim() ? parsed.rootId : fallback.rootId,
        mode: parsed.mode === 'all' || parsed.mode === 'single' ? parsed.mode : fallback.mode,
        sortBy: FOCUS_SORT_OPTIONS.includes(parsed.sortBy as SortField) ? parsed.sortBy as SortField : fallback.sortBy,
        groupBy: sanitizeAxis(FOCUS_AXES, parsed.groupBy, fallback.groupBy),
    };
}

const STATUS_DOT_CLASS: Record<string, string> = {
    inbox: 'bg-sky-500',
    next: 'bg-blue-500',
    waiting: 'bg-amber-500',
    someday: 'bg-violet-500',
    reference: 'bg-slate-400',
    done: 'bg-emerald-500',
    archived: 'bg-zinc-400',
};

const edgePath = (edge: HierarchyLayoutEdge): string => {
    const { from, to } = edge;
    const midY = from.y + Math.max(24, (to.y - from.y) / 2);
    return `M ${from.x} ${from.y} C ${from.x} ${midY}, ${to.x} ${midY}, ${to.x} ${to.y}`;
};

export function HierarchyView() {
    const { t } = useLanguage();
    const tasks = useTaskStore((state) => state._allTasks);
    const projects = useTaskStore((state) => state.projects);
    const areas = useTaskStore((state) => state.areas);
    const theme = useTaskStore((state) => state.settings?.theme);
    const setEditingTaskId = useUiStore((state) => state.setEditingTaskId);
    const editingTaskId = useUiStore((state) => state.editingTaskId);
    const [viewState, setViewState] = usePersistedViewState<HierarchyPersistedViewState>(
        HIERARCHY_VIEW_STATE_STORAGE_KEY,
        DEFAULT_HIERARCHY_VIEW_STATE,
        sanitizeHierarchyViewState,
    );
    const [menu, setMenu] = useState<TaskMenuState | null>(null);
    const [picker, setPicker] = useState<TaskDialogState | null>(null);
    const [pickerViewState, setPickerViewState] = useTaskLinkPickerViewState();
    const [createDialog, setCreateDialog] = useState<TaskDialogState | null>(null);
    const [linkBusy, setLinkBusy] = useState(false);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const drillTimerRef = useRef<number | null>(null);

    useEffect(() => () => {
        if (drillTimerRef.current !== null) window.clearTimeout(drillTimerRef.current);
    }, []);

    useEffect(() => {
        if (!menu) return;
        const handlePointerDown = (event: MouseEvent) => {
            if (menuRef.current && event.target instanceof Node && menuRef.current.contains(event.target)) return;
            setMenu(null);
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setMenu(null);
        };
        window.addEventListener('mousedown', handlePointerDown);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('mousedown', handlePointerDown);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [menu]);

    const collapsedTasks = useMemo(() => collapseRecurringTasks(tasks), [tasks]);
    const graph = useMemo(() => buildTaskHierarchyGraph(collapsedTasks.tasks), [collapsedTasks]);
    const editingTask = useMemo(
        () => (editingTaskId ? tasks.find((task) => task.id === editingTaskId) : undefined),
        [editingTaskId, tasks],
    );
    const projectMap = useMemo(
        () => new Map(projects.map((project) => [project.id, project])),
        [projects],
    );
    const projectNameById = useMemo(
        () => new Map(projects.map((project) => [project.id, project.title])),
        [projects],
    );
    const defaultRootId = useMemo(() => findDefaultHierarchyRoot(graph), [graph]);
    const selectedRootId = viewState.rootId && graph.nodes.has(viewState.rootId)
        ? viewState.rootId
        : defaultRootId;

    const descendantCountByRoot = useMemo(() => {
        const counts = new Map<string, number>();
        for (const rootId of graph.roots) {
            counts.set(rootId, Math.max(0, collectHierarchyIds(graph, rootId).length - 1));
        }
        return counts;
    }, [graph]);

    const sortedRootTasks = useMemo(() => {
        const rootTasks = graph.roots.flatMap((rootId) => {
            const node = graph.nodes.get(rootId);
            return node ? [node.task] : [];
        });
        if (viewState.sortBy === 'default') {
            return [...rootTasks].sort((left, right) => {
                const delta = (descendantCountByRoot.get(right.id) ?? 0) - (descendantCountByRoot.get(left.id) ?? 0);
                return delta !== 0 ? delta : left.title.localeCompare(right.title);
            });
        }
        return sortTasksBySavedPreference(rootTasks, viewState.sortBy, { projects });
    }, [descendantCountByRoot, graph, projects, viewState.sortBy]);

    const sections = useMemo(() => {
        if (viewState.mode !== 'all') return [];
        if (viewState.groupBy === 'none') {
            return [{ key: 'all', title: '', rootIds: sortedRootTasks.map((task) => task.id) }];
        }
        return groupTasks(viewState.groupBy, {
            tasks: sortedRootTasks,
            areas,
            projectMap,
            t,
            theme,
        }).map((group) => ({ key: group.id, title: group.title, rootIds: group.tasks.map((task) => task.id) }));
    }, [areas, projectMap, sortedRootTasks, t, theme, viewState.groupBy, viewState.mode]);

    const canvas = useMemo(() => {
        const layouts: Array<{ layout: TaskHierarchyLayout; offset: number }> = [];
        const captions: Array<{ rootId: string; count: number; y: number }> = [];
        const groupHeaders: Array<{ key: string; title: string; count: number; y: number }> = [];
        let offset = 0;
        let width = 0;
        const pushBlock = (rootId: string) => {
            const layout = layoutTaskHierarchyGraph(graph, rootId);
            layouts.push({ layout, offset });
            width = Math.max(width, layout.width);
            offset += layout.height + HIERARCHY_BLOCK_GAP;
        };
        if (viewState.mode === 'single') {
            if (selectedRootId) pushBlock(selectedRootId);
            return { layouts, captions, groupHeaders, width, height: offset };
        }
        for (const section of sections) {
            if (section.title) {
                groupHeaders.push({ key: section.key, title: section.title, count: section.rootIds.length, y: offset });
                offset += HIERARCHY_GROUP_HEADER_HEIGHT;
            }
            for (const rootId of section.rootIds) {
                captions.push({ rootId, count: descendantCountByRoot.get(rootId) ?? 0, y: offset });
                offset += HIERARCHY_BLOCK_CAPTION_HEIGHT;
                pushBlock(rootId);
            }
        }
        return { layouts, captions, groupHeaders, width, height: offset };
    }, [descendantCountByRoot, graph, sections, selectedRootId, viewState.mode]);

    const selectValue = viewState.mode === 'all' ? ALL_ROOTS_OPTION : (selectedRootId ?? '');
    const sortedRootIds = sortedRootTasks.map((task) => task.id);
    const rootOptions = selectedRootId && !sortedRootIds.includes(selectedRootId)
        ? [...sortedRootIds, selectedRootId]
        : sortedRootIds;
    const linkedRootTitle = selectedRootId ? graph.nodes.get(selectedRootId)?.task.title : undefined;
    const breadcrumb = selectedRootId && viewState.mode === 'single'
        ? [...getHierarchyAncestorPath(graph, selectedRootId), selectedRootId]
        : [];

    const handleSelectRoot = (value: string) => {
        if (value === ALL_ROOTS_OPTION) {
            setViewState((current) => ({ ...current, mode: 'all' }));
            return;
        }
        setViewState((current) => ({ ...current, mode: 'single', rootId: value || null }));
    };

    const handleNodeClick = (taskId: string) => {
        if (drillTimerRef.current !== null) window.clearTimeout(drillTimerRef.current);
        drillTimerRef.current = window.setTimeout(() => {
            drillTimerRef.current = null;
            handleSelectRoot(taskId);
        }, HIERARCHY_DRILL_DELAY);
    };

    const handleNodeDoubleClick = (taskId: string) => {
        if (drillTimerRef.current !== null) {
            window.clearTimeout(drillTimerRef.current);
            drillTimerRef.current = null;
        }
        setEditingTaskId(taskId);
    };

    const openMenu = (taskId: string, x: number, y: number) => {
        setMenu({
            taskId,
            x: Math.max(8, Math.min(x, window.innerWidth - 232)),
            y: Math.max(8, Math.min(y, window.innerHeight - 208)),
        });
    };

    const handleShowTaskGraph = () => {
        if (!menu) return;
        const rootId = findHierarchyTopRoot(graph, menu.taskId);
        setViewState((current) => ({ ...current, mode: 'single', rootId }));
        setMenu(null);
    };

    const openLinkPicker = (taskId: string, direction: TaskLinkDirection) => {
        setMenu(null);
        setPicker({ taskId, direction });
    };

    const openCreateDialog = (taskId: string, direction: TaskLinkDirection) => {
        setMenu(null);
        setCreateDialog({ taskId, direction });
    };

    const handlePickLink = async (candidate: Task) => {
        if (!picker) return;
        setLinkBusy(true);
        const linked = await applyTaskLink(t, picker.taskId, candidate.id, picker.direction, 'link');
        setLinkBusy(false);
        if (linked) setPicker(null);
    };

    const controlT = (key: string): string => (
        key === 'sort.default'
            ? tFallback(t, 'task.hierarchy.sortBySubtaskCount', 'Most subtasks')
            : t(key)
    );

    const showBlock = (block: TaskHierarchyLayout, offset: number) => {
        return (
            <div key={`${block.rootId}-${offset}`} className="absolute left-0" style={{ top: offset }}>
                <svg
                    width={Math.max(block.width, 1)}
                    height={Math.max(block.height, 1)}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-0 top-0 overflow-visible"
                >
                    {block.edges.map((edge, index) => (
                        <path
                            key={`${edge.parentId}-${edge.childId}-${index}`}
                            d={edgePath(edge)}
                            fill="none"
                            strokeWidth={edge.crossLink ? 1.25 : 1.5}
                            strokeDasharray={edge.crossLink ? '5 4' : undefined}
                            className={edge.crossLink ? 'stroke-muted-foreground/50' : 'stroke-border'}
                            strokeLinecap="round"
                        />
                    ))}
                </svg>
                {block.nodes.map((node) => {
                    const task = graph.nodes.get(node.id)?.task;
                    if (!task) return null;
                    const projectName = task.projectId ? projectNameById.get(task.projectId) : undefined;
                    const completedCount = collapsedTasks.completedCountByKeeperId.get(task.id) ?? 0;
                    return (
                        <div
                            key={node.id}
                            className="group absolute"
                            style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                            onContextMenu={(event) => {
                                event.preventDefault();
                                openMenu(task.id, event.clientX, event.clientY);
                            }}
                            onDoubleClick={() => handleNodeDoubleClick(task.id)}
                        >
                            <div
                                className={cn(
                                    'flex h-full flex-col justify-between rounded-lg border border-border bg-card px-3 py-2 shadow-sm transition-colors',
                                    'hover:border-primary/50',
                                    node.id === block.rootId && 'border-primary/40',
                                )}
                            >
                                <button
                                    type="button"
                                    onClick={() => handleNodeClick(node.id)}
                                    className="line-clamp-2 text-left text-sm font-medium leading-snug text-foreground hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                    title={task.title}
                                >
                                    {task.title}
                                </button>
                                <div className="flex items-center justify-between gap-2 pr-5">
                                    <span className="flex min-w-0 items-center gap-1 text-[10px] text-muted-foreground">
                                        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_DOT_CLASS[task.status] ?? 'bg-slate-400')} />
                                        <span className="truncate">{t(`status.${task.status}`)}</span>
                                    </span>
                                    {completedCount > 0 && (
                                        <span
                                            className="inline-flex shrink-0 items-center gap-0.5 rounded bg-muted/60 px-1 text-[10px] font-medium text-muted-foreground"
                                            title={`${tFallback(t, 'task.hierarchy.completedTimes', 'Completed times')}: ${completedCount}`}
                                            aria-label={`${tFallback(t, 'task.hierarchy.completedTimes', 'Completed times')}: ${completedCount}`}
                                        >
                                            <Repeat className="h-2.5 w-2.5" aria-hidden="true" />
                                            {completedCount}
                                        </span>
                                    )}
                                    {projectName && (
                                        <span className="max-w-[6rem] truncate text-[10px] text-muted-foreground/80">{projectName}</span>
                                    )}
                                    {node.id !== block.rootId && (
                                        <span className="shrink-0 text-[10px] text-muted-foreground/70">
                                            {graph.nodes.get(node.id)?.childIds.length ?? 0}
                                        </span>
                                    )}
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditingTaskId(task.id)}
                                aria-label={tFallback(t, 'task.hierarchy.openTask', 'Open task')}
                                title={tFallback(t, 'task.hierarchy.openTask', 'Open task')}
                                className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground opacity-0 transition-opacity hover:bg-muted/60 hover:text-foreground focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 group-hover:opacity-100"
                            >
                                <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            </button>
                        </div>
                    );
                })}
            </div>
        );
    };

    return (
        <div className="h-full px-4 pt-3">
            <div className="mx-auto w-full min-w-0 max-w-screen-2xl">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="min-w-0">
                        <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground">
                            <ListTree className="h-5 w-5 text-primary" aria-hidden="true" />
                            {tFallback(t, 'task.hierarchy.title', 'Task hierarchy')}
                        </h1>
                        <p className="mt-1 text-xs text-muted-foreground">
                            {tFallback(
                                t,
                                'task.hierarchy.description',
                                'Directed graph of linked tasks. Click a task to make it the root, right-click it for more actions, or double-click it to open it.',
                            )}
                        </p>
                    </div>
                    {graph.order.length > 0 && (
                        <div className="flex flex-wrap items-end justify-end gap-2">
                            {viewState.mode === 'all' && (
                                <ViewControls
                                    sortBy={viewState.sortBy}
                                    defaultSortBy="default"
                                    sortByOptions={FOCUS_SORT_OPTIONS}
                                    onChangeSortBy={(value) => setViewState((current) => ({ ...current, sortBy: value }))}
                                    groupBy={viewState.groupBy}
                                    defaultGroupBy="none"
                                    groupByOptions={FOCUS_AXES}
                                    onChangeGroupBy={(value) => setViewState((current) => ({ ...current, groupBy: value }))}
                                    t={controlT}
                                />
                            )}
                            <label className="flex min-w-0 flex-col gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                                {tFallback(t, 'task.hierarchy.rootLabel', 'Top-level task')}
                                <select
                                    value={selectValue}
                                    onChange={(event) => handleSelectRoot(event.target.value)}
                                    className="min-w-[14rem] max-w-[22rem] rounded border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                                >
                                    <option value={ALL_ROOTS_OPTION}>
                                        {tFallback(t, 'task.hierarchy.allRoots', 'All top-level tasks')}
                                    </option>
                                    {rootOptions.map((rootId) => (
                                        <option key={rootId} value={rootId}>
                                            {graph.nodes.get(rootId)?.task.title ?? rootId}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        </div>
                    )}
                </div>

                {breadcrumb.length > 1 && viewState.mode === 'single' && (
                    <nav aria-label={tFallback(t, 'task.hierarchy.breadcrumb', 'Hierarchy path')} className="mt-3 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        {breadcrumb.map((id, index) => {
                            const isLast = index === breadcrumb.length - 1;
                            return (
                                <span key={id} className="flex items-center gap-1">
                                    {index > 0 && <span aria-hidden="true">/</span>}
                                    {isLast ? (
                                        <span className="font-medium text-foreground">{graph.nodes.get(id)?.task.title ?? id}</span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={() => handleSelectRoot(id)}
                                            className="rounded px-1 py-0.5 hover:bg-muted/40 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                        >
                                            {graph.nodes.get(id)?.task.title ?? id}
                                        </button>
                                    )}
                                </span>
                            );
                        })}
                    </nav>
                )}

                {graph.order.length === 0 ? (
                    <div className="mt-6 rounded-lg border border-dashed border-border px-6 py-12 text-center">
                        <GitBranch className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
                        <p className="mt-3 text-sm text-muted-foreground">
                            {tFallback(t, 'task.hierarchy.empty', 'No tasks yet. Add tasks to see their hierarchy here.')}
                        </p>
                    </div>
                ) : graph.edges.length === 0 ? (
                    <div className="mt-6 rounded-lg border border-dashed border-border px-6 py-12 text-center">
                        <Layers className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
                        <p className="mt-3 text-sm text-muted-foreground">
                            {tFallback(
                                t,
                                'task.hierarchy.noLinks',
                                'No linked tasks yet. Open a task and link a parent, subtask, or create a subtask.',
                            )}
                        </p>
                    </div>
                ) : (
                    <div className="mt-3 overflow-auto rounded-lg border border-border bg-muted/20" data-hierarchy-canvas>
                        <div
                            className="relative"
                            style={{
                                width: Math.max(canvas.width + 24, 1),
                                height: Math.max(canvas.height + 24, 1),
                            }}
                        >
                            {canvas.groupHeaders.map((header) => (
                                <div
                                    key={header.key}
                                    className="absolute left-0 flex items-baseline gap-2 text-xs font-medium text-foreground"
                                    style={{ top: header.y }}
                                >
                                    <span className="max-w-[28rem] truncate">{header.title}</span>
                                    <span className="text-[10px] text-muted-foreground">{header.count}</span>
                                </div>
                            ))}
                            {canvas.captions.map((caption) => (
                                <div
                                    key={caption.rootId}
                                    className="absolute left-0 text-[10px] text-muted-foreground"
                                    style={{ top: caption.y }}
                                >
                                    {caption.count} {caption.count === 1
                                        ? tFallback(t, 'task.hierarchy.subtaskCountSingular', 'subtask')
                                        : tFallback(t, 'task.hierarchy.subtaskCountPlural', 'subtasks')}
                                </div>
                            ))}
                            {canvas.layouts.map(({ layout, offset }) => showBlock(layout, offset))}
                        </div>
                    </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-4 text-[10px] text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                        <svg width="28" height="6" aria-hidden="true">
                            <line x1="0" y1="3" x2="28" y2="3" className="stroke-border" strokeWidth="1.5" />
                        </svg>
                        {tFallback(t, 'task.hierarchy.primaryEdge', 'Parent to subtask')}
                    </span>
                    <span className="flex items-center gap-1.5">
                        <svg width="28" height="6" aria-hidden="true">
                            <line x1="0" y1="3" x2="28" y2="3" className="stroke-muted-foreground/50" strokeWidth="1.25" strokeDasharray="5 4" />
                        </svg>
                        {tFallback(t, 'task.hierarchy.crossEdge', 'Additional parent')}
                    </span>
                    {viewState.mode === 'all' && viewState.sortBy === 'default' && (
                        <span>
                            {tFallback(t, 'task.hierarchy.defaultSortHint', 'Sorted by linked subtask count')}
                        </span>
                    )}
                    {linkedRootTitle && viewState.mode === 'single' && (
                        <span>
                            {tFallback(t, 'task.hierarchy.viewingRoot', 'Showing')}: {linkedRootTitle}
                        </span>
                    )}
                </div>
                {menu && (
                    <div
                        ref={menuRef}
                        role="menu"
                        aria-label={tFallback(t, 'task.hierarchy.menu', 'Task actions')}
                        className="fixed z-50 min-w-[13rem] overflow-hidden rounded-md border border-border bg-popover py-1 shadow-xl"
                        style={{ left: menu.x, top: menu.y }}
                        onContextMenu={(event) => event.preventDefault()}
                    >
                        <button type="button" role="menuitem" className={MENU_ITEM_CLASS} onClick={handleShowTaskGraph}>
                            <Network className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            {tFallback(t, 'task.hierarchy.showTaskGraph', 'Show task graph')}
                        </button>
                        <div role="separator" className="my-1 h-px bg-border" />
                        <button
                            type="button"
                            role="menuitem"
                            className={MENU_ITEM_CLASS}
                            onClick={() => openCreateDialog(menu.taskId, 'child')}
                        >
                            <Plus className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            {tFallback(t, 'task.links.addSubtask', 'Add subtask')}
                        </button>
                        <button
                            type="button"
                            role="menuitem"
                            className={MENU_ITEM_CLASS}
                            onClick={() => openCreateDialog(menu.taskId, 'parent')}
                        >
                            <Plus className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            {tFallback(t, 'task.links.addParent', 'Add parent task')}
                        </button>
                        <div role="separator" className="my-1 h-px bg-border" />
                        <button
                            type="button"
                            role="menuitem"
                            className={MENU_ITEM_CLASS}
                            onClick={() => openLinkPicker(menu.taskId, 'child')}
                        >
                            <Link2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            {tFallback(t, 'task.links.linkChild', 'Link subtask')}
                        </button>
                        <button
                            type="button"
                            role="menuitem"
                            className={MENU_ITEM_CLASS}
                            onClick={() => openLinkPicker(menu.taskId, 'parent')}
                        >
                            <Link2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            {tFallback(t, 'task.links.linkParent', 'Link parent')}
                        </button>
                    </div>
                )}
                {picker && (
                    <TaskLinkPickerDialog
                        taskId={picker.taskId}
                        direction={picker.direction}
                        t={t}
                        busy={linkBusy}
                        viewState={pickerViewState}
                        onChangeViewState={setPickerViewState}
                        onSelect={(candidate) => void handlePickLink(candidate)}
                        onClose={() => setPicker(null)}
                    />
                )}
                {createDialog && (
                    <TaskLinkCreateDialog
                        taskId={createDialog.taskId}
                        direction={createDialog.direction}
                        t={t}
                        onClose={() => setCreateDialog(null)}
                    />
                )}
                {editingTask && (
                    <div className="hidden" aria-hidden="true" data-hierarchy-editor-host>
                        <TaskItem task={editingTask} editorPresentation="modal" showQuickDone={false} showStatusSelect={false} />
                    </div>
                )}
            </div>
        </div>
    );
}
