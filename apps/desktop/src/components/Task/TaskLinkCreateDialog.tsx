import { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { tFallback } from '@mindwtr/core';
import { createLinkedTask, type TaskLinkDirection } from './task-link-actions';

interface TaskLinkCreateDialogProps {
    taskId: string;
    direction: TaskLinkDirection;
    t: (key: string) => string;
    onClose: () => void;
}

export function TaskLinkCreateDialog({ taskId, direction, t, onClose }: TaskLinkCreateDialogProps) {
    const [title, setTitle] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    const label = direction === 'child'
        ? tFallback(t, 'task.links.addSubtask', 'Add subtask')
        : tFallback(t, 'task.links.addParent', 'Add parent task');

    const submit = async () => {
        if (!title.trim() || busy) return;
        setBusy(true);
        const created = await createLinkedTask(t, taskId, title, direction);
        setBusy(false);
        if (created) onClose();
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-24"
            role="dialog"
            aria-modal="true"
            aria-label={label}
            onClick={onClose}
        >
            <form
                className="w-full max-w-md overflow-hidden rounded-lg border border-border bg-popover shadow-xl"
                onClick={(event) => event.stopPropagation()}
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                }}
            >
                <div className="flex items-center justify-between border-b border-border px-3 py-2">
                    <span className="text-sm font-medium text-popover-foreground">{label}</span>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={tFallback(t, 'common.close', 'Close')}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-muted/40 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                </div>
                <div className="px-3 py-3">
                    <input
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        autoFocus
                        placeholder={tFallback(t, 'task.links.newTaskPlaceholder', 'New task title')}
                        aria-label={tFallback(t, 'task.links.newTaskPlaceholder', 'New task title')}
                        className="w-full rounded border border-border bg-background px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded border border-border bg-background px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                        {tFallback(t, 'common.cancel', 'Cancel')}
                    </button>
                    <button
                        type="submit"
                        disabled={!title.trim() || busy}
                        className="inline-flex items-center gap-1 rounded border border-border bg-background px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/40 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        {tFallback(t, 'common.create', 'Create')}
                    </button>
                </div>
            </form>
        </div>
    );
}
