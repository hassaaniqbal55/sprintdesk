import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, FolderKanban, LogOut, Plus, PanelLeft, X } from 'lucide-react';
import { io } from 'socket.io-client';
import { request } from './api.js';
import Auth from './Auth.jsx';
import Board from './Board.jsx';
import { Avatar, Brand, ErrorMessage, Modal } from './ui.jsx';

const tokenKey = 'sprintdesk.token';
const selectionKey = (user) => `sprintdesk.project.${user._id}`;

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey));
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const signOut = useCallback(() => {
    localStorage.removeItem(tokenKey);
    setToken(null);
    setUser(null);
    setError('');
  }, []);

  const restore = useCallback(async (signal) => {
    setError('');
    try {
      const account = await request('/auth/me', { token });
      if (!signal?.aborted) setUser(account);
    } catch (failure) {
      if (signal?.aborted) return;
      if (failure.status === 401) signOut();
      else setError(failure.message);
    }
  }, [token, signOut]);

  useEffect(() => {
    if (!token || user) return;
    const controller = new AbortController();
    restore(controller.signal);
    return () => controller.abort();
  }, [token, user, restore]);

  if (!token) return <Auth onSession={(session) => {
    localStorage.setItem(tokenKey, session.token);
    setUser(session.user);
    setToken(session.token);
  }} />;

  if (!user) return (
    <main className="startup">
      <Brand />
      {error ? (
        <>
          <ErrorMessage message={error} />
          <div className="button-row"><button className="button primary" onClick={() => restore()}>Retry</button><button className="button" onClick={signOut}>Sign out</button></div>
        </>
      ) : <p role="status">Restoring your session…</p>}
    </main>
  );

  return <Workspace key={user._id} token={token} user={user} signOut={signOut} />;
}

function Workspace({ token, user, signOut }) {
  const [socket] = useState(() => io({ autoConnect: false, auth: { token } }));
  const [projects, setProjects] = useState(null);
  const [activeId, setActiveId] = useState(() => localStorage.getItem(selectionKey(user)));
  const [listError, setListError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const listVersion = useRef(0);

  const call = useCallback(async (path, options) => {
    try {
      return await request(path, { ...options, token });
    } catch (error) {
      if (error.status === 401) signOut();
      throw error;
    }
  }, [token, signOut]);

  const loadProjects = useCallback(async () => {
    const version = ++listVersion.current;
    try {
      const items = await call('/projects');
      if (version !== listVersion.current) return;
      setProjects(items);
      setActiveId((current) => items.some((project) => project._id === current) ? current : items[0]?._id ?? null);
      setListError('');
    } catch (error) {
      if (version === listVersion.current) setListError(error.message);
    }
  }, [call]);

  useEffect(() => {
    let retry;
    function handleSocketError(error) {
      if (error.data?.status === 401) return signOut();
      if (!socket.active) {
        clearTimeout(retry);
        retry = setTimeout(() => socket.connect(), 3000);
      }
    }
    socket.on('connect', loadProjects);
    socket.on('projects:changed', loadProjects);
    socket.on('session:expired', signOut);
    socket.on('connect_error', handleSocketError);
    loadProjects();
    socket.connect();
    return () => {
      listVersion.current++;
      clearTimeout(retry);
      socket.off('connect', loadProjects);
      socket.off('projects:changed', loadProjects);
      socket.off('session:expired', signOut);
      socket.off('connect_error', handleSocketError);
      socket.disconnect();
    };
  }, [socket, loadProjects, signOut]);

  useEffect(() => {
    if (activeId) localStorage.setItem(selectionKey(user), activeId);
  }, [user, activeId]);

  const active = projects?.find((project) => project._id === activeId);
  function select(id) {
    setActiveId(id);
    setSidebarOpen(false);
  }

  return (
    <div className="workspace">
      <div className="mobile-header">
        <Brand />
        <button className="icon-button" aria-label={sidebarOpen ? 'Close project navigation' : 'Open project navigation'} aria-expanded={sidebarOpen} aria-controls="sidebar" onClick={() => setSidebarOpen(!sidebarOpen)}>
          {sidebarOpen ? <X size={21} /> : <PanelLeft size={21} />}
        </button>
      </div>
      <aside id="sidebar" className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <div className="sidebar-brand"><Brand /></div>
        <div className="sidebar-section">
          <div className="sidebar-heading">Your projects</div>
          <button className="button sidebar-create" onClick={() => { setShowCreate(true); setSidebarOpen(false); }}><Plus size={17} />New project</button>
          <nav aria-label="Projects" className="project-list">
            {projects?.map((project) => (
              <button key={project._id} type="button" className={project._id === activeId ? 'project-link selected' : 'project-link'} aria-current={project._id === activeId ? 'page' : undefined} onClick={() => select(project._id)}>
                <FolderKanban size={17} /><span>{project.name}</span>
              </button>
            ))}
            {projects?.length === 0 && <p className="sidebar-empty">No projects yet</p>}
          </nav>
        </div>
        <div className="sidebar-account">
          <Avatar name={user.name} />
          <div className="account-details"><strong>{user.name}</strong><small title={user.email}>{user.email}</small></div>
          <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={17} /></button>
        </div>
      </aside>
      <main className="workspace-main">
        {listError && <div className="workspace-alert"><ErrorMessage message={listError}><button className="text-button" onClick={loadProjects}>Retry</button></ErrorMessage></div>}
        {active && <Board key={active._id} projectId={active._id} name={active.name} user={user} call={call} socket={socket} />}
        {!projects && !listError && <div className="center-state" role="status">Loading your projects…</div>}
        {projects?.length === 0 && (
          <section className="center-state">
            <span className="empty-icon"><FolderKanban size={29} /></span>
            <h1>Your workspace starts here</h1>
            <p>Create a project to organize tasks and bring your team onto a shared board.</p>
            <button className="button primary" onClick={() => setShowCreate(true)}>Create project<ArrowRight size={16} /></button>
          </section>
        )}
      </main>
      {showCreate && <CreateProject call={call} close={() => setShowCreate(false)} onCreate={(project) => {
        listVersion.current++;
        setProjects((current) => current?.some((item) => item._id === project._id) ? current : [...(current ?? []), project]);
        select(project._id);
        setShowCreate(false);
        loadProjects();
      }} />}
    </div>
  );
}

function CreateProject({ call, close, onCreate }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setPending(true);
    try {
      onCreate(await call('/projects', { method: 'POST', body }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal title="New project" onClose={() => { if (!pending) close(); }}>
      <form className="form-stack" onSubmit={submit}>
        <ErrorMessage message={error} />
        <label>Project name<input name="name" maxLength={80} placeholder="e.g. Release planning" required autoFocus /></label>
        <label>Description <small>Optional</small><textarea name="description" rows={3} maxLength={1000} /></label>
        <div className="modal-actions">
          <button type="button" className="button" disabled={pending} onClick={close}>Cancel</button>
          <button className="button primary" disabled={pending}>{pending ? 'Creating…' : 'Create project'}</button>
        </div>
      </form>
    </Modal>
  );
}
