import { useCallback, useEffect, useRef, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import { CalendarDays, CheckCircle2, CircleDashed, Clock3, GripVertical, LayoutGrid, MessageSquare, Plus, UserPlus, Users } from 'lucide-react';
import { Avatar, columns, ErrorMessage, formatDate, Modal } from './ui.jsx';
import TaskDialog from './TaskDialog.jsx';

const columnIcons = { todo: CircleDashed, 'in-progress': Clock3, done: CheckCircle2 };

export default function Board({ projectId, name, user, call, socket }) {
  const path = `/projects/${projectId}`;
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState('');
  const [moveError, setMoveError] = useState('');
  const [live, setLive] = useState('Connecting');
  const [overlay, setOverlay] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [moves, setMoves] = useState({});
  const moving = useRef(new Set());
  const version = useRef(0);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const refresh = useCallback(async () => {
    const current = ++version.current;
    try {
      const board = await call(path);
      if (current !== version.current) return;
      setSnapshot(board);
      setError('');
    } catch (failure) {
      if (current === version.current) setError(failure.message);
    }
  }, [call, path]);

  useEffect(() => {
    let disposed = false;
    let retry;
    function subscribe() {
      clearTimeout(retry);
      setLive('Connecting');
      socket.timeout(5000).emit('project:watch', projectId, (failure, result) => {
        if (disposed || !socket.connected) return;
        setLive(!failure && result?.ok ? 'Live' : 'Offline');
        if (failure || result?.retry) retry = setTimeout(subscribe, 3000);
        refresh();
      });
    }
    function disconnect() {
      clearTimeout(retry);
      setLive('Offline');
    }
    function change(id) { if (id === projectId) refresh(); }

    socket.on('connect', subscribe);
    socket.on('disconnect', disconnect);
    socket.on('connect_error', disconnect);
    socket.on('project:changed', change);
    refresh();
    if (socket.connected) subscribe();
    return () => {
      disposed = true;
      clearTimeout(retry);
      version.current++;
      socket.off('connect', subscribe);
      socket.off('disconnect', disconnect);
      socket.off('connect_error', disconnect);
      socket.off('project:changed', change);
      if (socket.connected) socket.emit('project:watch', null, () => {});
    };
  }, [socket, projectId, refresh]);

  const project = snapshot?.project;
  const tasks = snapshot?.tasks.map((task) => moves[task._id] ? { ...task, status: moves[task._id] } : task) ?? [];
  const done = tasks.filter((task) => task.status === 'done').length;
  const percent = tasks.length ? Math.round(done / tasks.length * 100) : 0;
  const task = snapshot?.tasks.find((item) => item._id === dialog?.id);
  const overlayTask = tasks.find((item) => item._id === overlay);
  const owner = project?.owner === user._id;

  async function endDrag({ active, over }) {
    setOverlay(null);
    const item = tasks.find((entry) => entry._id === active.id);
    const status = over?.id;
    if (!item || !status || item.status === status || moving.current.has(item._id)) return;
    moving.current.add(item._id);
    setMoves((current) => ({ ...current, [item._id]: status }));
    setMoveError('');
    try {
      await call(`${path}/tasks/${item._id}`, { method: 'PATCH', body: { status } });
      await refresh();
    } catch (failure) {
      setMoveError(`Could not move “${item.title}”. ${failure.message}`);
      refresh();
    } finally {
      moving.current.delete(item._id);
      setMoves((current) => {
        const remaining = { ...current };
        delete remaining[item._id];
        return remaining;
      });
    }
  }

  function member(id) { return project?.members.find((item) => item._id === id); }

  return (
    <div className="board-page">
      <header className="board-header">
        <div className="board-topline">
          <div className="board-breadcrumb"><LayoutGrid size={14} /> Projects <span aria-hidden="true">/</span> <span>{name}</span></div>
          {snapshot && <span className={`connection ${live === 'Live' ? 'connected' : ''}`} role="status"><span />{live}</span>}
        </div>
        <div className="project-intro">
          <div className="project-identity">
            <h1>{name}</h1>
            {project?.description && <p>{project.description}</p>}
          </div>
          {project && <div className="member-actions">
            <button className="member-stack" title="View project members" aria-label={`View ${project.members.length} project members`} onClick={() => setDialog({ type: 'team' })}>
              {project.members.slice(0, 4).map((item) => <Avatar key={item._id} name={item.name} />)}
              {project.members.length > 4 && <span className="avatar avatar-extra">+{project.members.length - 4}</span>}
            </button>
            {owner && <button className="button" onClick={() => setDialog({ type: 'team' })}><UserPlus size={16} />Add member</button>}
          </div>}
        </div>
        {snapshot && (
          <div className="progress-card">
            <div className="progress-copy">
              <span className="progress-icon"><CheckCircle2 size={19} /></span>
              <div><strong>Project progress</strong><small>{done} of {tasks.length} tasks completed</small></div>
            </div>
            <div className="progress-indicator">
              <progress value={percent} max="100" aria-label="Project progress" />
              <strong>{percent}%</strong>
            </div>
          </div>
        )}
      </header>
      {error && <ErrorMessage message={error}><button className="text-button" onClick={refresh}>Retry</button></ErrorMessage>}
      {moveError && <ErrorMessage message={moveError}><button className="text-button" onClick={() => setMoveError('')}>Dismiss</button></ErrorMessage>}
      {!snapshot && !error && <p className="loading-copy" role="status">Loading board…</p>}
      {project && <>
        <div className="board-toolbar">
          <h2>Board</h2>
          <button className="button primary" onClick={() => setDialog({ type: 'new', status: 'todo' })}><Plus size={18} />New task</button>
        </div>
        <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={({ active }) => setOverlay(active.id)} onDragCancel={() => setOverlay(null)} onDragEnd={endDrag}>
          <div className="board-scroll" tabIndex={0} aria-label="Kanban columns">
            <div className="kanban">
              {columns.map((column) => (
                <Lane key={column.id} column={column} tasks={tasks.filter((item) => item.status === column.id)} member={member} moves={moves}
                  open={(id) => setDialog({ type: 'task', id })}
                  add={() => setDialog({ type: 'new', status: column.id })} />
              ))}
            </div>
          </div>
          <DragOverlay dropAnimation={null}>
            {overlayTask && <div className="task-card dragging-preview"><CardContent task={overlayTask} assignee={member(overlayTask.assignee)} /></div>}
          </DragOverlay>
        </DndContext>
        {dialog?.type === 'team' && <TeamDialog project={project} canAdd={owner} call={call} path={path} refresh={refresh} close={() => setDialog(null)} />}
        {dialog?.type === 'new' && <TaskDialog defaultStatus={dialog.status} members={project.members} call={call} path={path} refresh={refresh} close={() => setDialog(null)} />}
        {dialog?.type === 'task' && (task
          ? <TaskDialog key={task._id} task={task} members={project.members} call={call} path={path} refresh={refresh} close={() => setDialog(null)} />
          : <Modal title="Task unavailable" onClose={() => setDialog(null)}><p>This task was removed from the board.</p></Modal>)}
      </>}
    </div>
  );
}

function Lane({ column, tasks, member, moves, add, open }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const Icon = columnIcons[column.id];
  return (
    <section ref={setNodeRef} className={`lane lane-${column.id} ${isOver ? 'lane-over' : ''}`} aria-labelledby={`lane-${column.id}`}>
      <header className="lane-header">
        <Icon size={17} className="lane-icon" />
        <h3 id={`lane-${column.id}`}>{column.label}</h3>
        <span className="task-count" aria-label={`${tasks.length} tasks`}>{tasks.length}</span>
        <button className="icon-button lane-add" aria-label={`Add task to ${column.label}`} title={`Add task to ${column.label}`} onClick={add}><Plus size={17} /></button>
      </header>
      <div className="lane-tasks">
        {tasks.map((task) => <Card key={task._id} task={task} assignee={member(task.assignee)} open={() => open(task._id)} moving={Boolean(moves[task._id])} />)}
        {tasks.length === 0 && <p className="lane-empty">No tasks</p>}
      </div>
    </section>
  );
}

function Card({ task, assignee, open, moving }) {
  const { listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: task._id, disabled: moving });
  return (
    <article ref={setNodeRef} className={`task-card ${isDragging ? 'dragging-source' : ''}`}>
      <button type="button" className="card-open" aria-label={`Open task ${task.title}`} onClick={open}><CardContent task={task} assignee={assignee} /></button>
      <span ref={setActivatorNodeRef} className="drag-handle" aria-hidden="true" title="Drag to move task" {...listeners}><GripVertical size={17} /></span>
    </article>
  );
}

function CardContent({ task, assignee }) {
  return (
    <>
      <span className={`priority priority-${task.priority}`}><span />{task.priority}</span>
      <strong className="task-title">{task.title}</strong>
      {(task.dueDate || assignee || task.comments.length > 0) && (
        <span className="task-meta">
          {assignee && <span className="card-person"><Avatar name={assignee.name} /><span>{assignee.name}</span></span>}
          {task.dueDate && <span className="card-date"><CalendarDays size={13} /><time dateTime={task.dueDate}>{formatDate(task.dueDate)}</time></span>}
          {task.comments.length > 0 && <span className="card-comments" aria-label={`${task.comments.length} comments`}><MessageSquare size={13} />{task.comments.length}</span>}
        </span>
      )}
    </>
  );
}

function TeamDialog({ project, canAdd, call, path, refresh, close }) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function add(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setError('');
    setPending(true);
    try {
      await call(`${path}/members`, { method: 'POST', body });
      form.reset();
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal title="Project members" onClose={() => { if (!pending) close(); }}>
      <ul className="team-list">
        {project.members.map((item) => (
          <li key={item._id}><Avatar name={item.name} /><div className="account-details"><strong>{item.name}</strong><small>{item.email}</small></div>
            {item._id === project.owner && <span className="owner-badge">Owner</span>}
          </li>
        ))}
      </ul>
      {canAdd ? <form className="form-stack member-form" onSubmit={add}>
        <ErrorMessage message={error} />
        <label>Account email<input type="email" name="email" placeholder="teammate@example.com" maxLength={254} required autoFocus /></label>
        <button className="button primary" disabled={pending}><UserPlus size={16} />{pending ? 'Adding…' : 'Add member'}</button>
      </form> : <button className="button" onClick={close}><Users size={16} />Done</button>}
    </Modal>
  );
}
