import { useState } from 'react';
import { MessageSquare, Send, Trash2 } from 'lucide-react';
import { Avatar, columns, ErrorMessage, formatTimestamp, Modal, priorities } from './ui.jsx';

export default function TaskDialog({ task, defaultStatus, members, call, path, refresh, close }) {
  const [edits, setEdits] = useState({});
  const [comment, setComment] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [commentError, setCommentError] = useState('');
  const endpoint = task ? `${path}/tasks/${task._id}` : `${path}/tasks`;
  const values = {
    title: task?.title ?? '',
    description: task?.description ?? '',
    status: task?.status ?? defaultStatus,
    priority: task?.priority ?? 'medium',
    assignee: task?.assignee ?? '',
    dueDate: task?.dueDate ?? '',
    ...edits,
  };

  function change(event) {
    const { name, value } = event.target;
    setEdits((current) => ({ ...current, [name]: value }));
  }

  async function save(event) {
    event.preventDefault();
    const body = { ...(task ? edits : values) };
    if (!Object.keys(body).length) return close();
    if (body.assignee === '') body.assignee = null;
    if (body.dueDate === '') body.dueDate = null;
    setPending('save');
    setError('');
    try {
      await call(endpoint, { method: task ? 'PATCH' : 'POST', body });
      await refresh();
      close();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending('');
    }
  }

  async function remove() {
    setPending('delete');
    setError('');
    try {
      await call(endpoint, { method: 'DELETE' });
      close();
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending('');
    }
  }

  async function postComment(event) {
    event.preventDefault();
    if (!comment.trim()) return;
    setPending('comment');
    setCommentError('');
    try {
      await call(`${endpoint}/comments`, { method: 'POST', body: { body: comment } });
      setComment('');
      await refresh();
    } catch (failure) {
      setCommentError(failure.message);
    } finally {
      setPending('');
    }
  }

  return (
    <Modal title={task ? 'Task details' : 'New task'} wide onClose={() => { if (!pending) close(); }}>
      <form className="form-stack" onSubmit={save}>
        <ErrorMessage message={error} />
        <label>Title<input name="title" onChange={change} value={values.title} maxLength={120} required autoFocus={!task} /></label>
        <label>Description <small>Optional</small><textarea name="description" onChange={change} value={values.description} rows={3} maxLength={4000} /></label>
        <div className="field-grid">
          <label>Status<select name="status" value={values.status} onChange={change}>
            {columns.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}
          </select></label>
          <label>Priority<select name="priority" value={values.priority} onChange={change}>
            {priorities.map((priority) => <option key={priority} value={priority.toLowerCase()}>{priority}</option>)}
          </select></label>
          <label>Assignee<select name="assignee" value={values.assignee} onChange={change}>
            <option value="">Unassigned</option>
            {members.map((member) => <option key={member._id} value={member._id}>{member.name} ({member.email})</option>)}
          </select></label>
          <label>Due date<input name="dueDate" type="date" value={values.dueDate} onChange={change} min="0001-01-01" max="9999-12-31" /></label>
        </div>
        {confirmDelete ? <div className="delete-confirm">
          <p>Delete this task and its comments?</p>
          <div className="button-row">
            <button className="button" type="button" disabled={Boolean(pending)} onClick={() => setConfirmDelete(false)} autoFocus>Keep task</button>
            <button className="button danger-filled" type="button" disabled={Boolean(pending)} onClick={remove}>{pending === 'delete' ? 'Deleting…' : 'Confirm delete'}</button>
          </div>
        </div> : <div className="modal-actions">
          {task && <button className="button danger-button" type="button" disabled={Boolean(pending)} onClick={() => setConfirmDelete(true)}><Trash2 size={16} />Delete task</button>}
          <button className="button" type="button" disabled={Boolean(pending)} onClick={close}>Cancel</button>
          <button className="button primary" disabled={Boolean(pending)}>{pending === 'save' ? 'Saving…' : task ? 'Save changes' : 'Create task'}</button>
        </div>}
      </form>
      {task && <section className="comments">
        <h3><MessageSquare size={17} />Comments <span className="task-count">{task.comments.length}</span></h3>
        {task.comments.length === 0 && <p className="comments-empty">No comments yet.</p>}
        <ul className="comment-list">
          {task.comments.map((item) => (
            <li key={item._id}>
              <Avatar name={item.authorName} />
              <div className="comment-content">
                <div><strong>{item.authorName}</strong> <time dateTime={item.createdAt}>{formatTimestamp(item.createdAt)}</time></div>
                <p>{item.body}</p>
              </div>
            </li>
          ))}
        </ul>
        <form className="form-stack" onSubmit={postComment}>
          <ErrorMessage message={commentError} />
          <label>Add a comment<textarea rows={2} maxLength={2000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Share an update…" required /></label>
          <button className="button comment-submit" disabled={Boolean(pending) || !comment.trim()}><Send size={15} />{pending === 'comment' ? 'Posting…' : 'Post comment'}</button>
        </form>
      </section>}
    </Modal>
  );
}
