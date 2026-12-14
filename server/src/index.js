import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { User, Project, Task, statuses, priorities } from './models.js';

dotenv.config({ path: fileURLToPath(new URL('../.env', import.meta.url)), quiet: true });

const { MONGODB_URI, MONGODB_DB_NAME = 'sprintdesk', JWT_SECRET, PORT = 4000 } = process.env;
if (!JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) {
  throw new Error('Set JWT_SECRET in server/.env to at least 32 bytes.');
}

const app = express();
const server = createServer(app);
const io = new Server(server);
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const unavailable = 'Database unavailable. Check MONGODB_URI in server/.env and restart the API.';
let initialized = false;
const databaseReady = () => initialized && mongoose.connection.readyState === 1;
const projectRoom = (id) => `project:${id}`;
const userRoom = (id) => `user:${id}`;
const isId = (id) => typeof id === 'string' && mongoose.isObjectIdOrHexString(id);
const userSummary = ({ _id, name, email }) => ({ _id, name, email });

function field(value, label, max, required = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string') throw new HttpError(400, `${label} must be text.`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new HttpError(400, `${label} is required.`);
  if (trimmed.length > max) throw new HttpError(400, `${label} must be at most ${max} characters.`);
  return trimmed;
}

function emailField(value) {
  const email = field(value, 'Email', 254, true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
  return email;
}

function readToken(token) {
  try {
    const claims = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'], issuer: 'sprintdesk' });
    if (isId(claims.sub) && Number.isFinite(claims.exp)) return claims;
  } catch {
    // Missing, invalid and expired tokens share the same response.
  }
  throw new HttpError(401, 'Your session has expired. Please sign in.');
}

function session(user) {
  return {
    user: userSummary(user),
    token: jwt.sign({}, JWT_SECRET, { subject: String(user._id), issuer: 'sprintdesk', expiresIn: '7d' }),
  };
}

function findProject(projectId, userId) {
  if (!isId(projectId)) return null;
  return Project.findOne({ _id: projectId, members: userId });
}

function broadcast(project) {
  io.to(projectRoom(project._id)).emit('project:changed', String(project._id));
}

app.get('/api/health', (_req, res) => {
  const ready = databaseReady();
  res.status(ready ? 200 : 503).json({ api: 'ready', database: ready ? 'connected' : 'unavailable' });
});

app.use('/api', (_req, _res, next) => {
  if (!databaseReady()) throw new HttpError(503, unavailable);
  next();
});

app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password } = req.body ?? {};
  const cleanName = field(name, 'Name', 80, true);
  const cleanEmail = emailField(email);
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
    throw new HttpError(400, 'Use at least 8 characters and at most 72 UTF-8 bytes for your password.');
  }
  const passwordHash = await bcrypt.hash(password, 12);
  try {
    const user = await User.create({ name: cleanName, email: cleanEmail, passwordHash });
    res.status(201).json(session(user));
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'An account already uses that email address.');
    throw error;
  }
});

app.post('/api/auth/signin', async (req, res) => {
  const { email, password } = req.body ?? {};
  const invalid = new HttpError(401, 'Email or password is incorrect.');
  if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) throw invalid;
  const user = await User.findOne({ email: emailField(email) }).select('+passwordHash');
  if (!user || !await bcrypt.compare(password, user.passwordHash)) throw invalid;
  res.json(session(user));
});

app.use('/api', async (req, _res, next) => {
  const match = /^Bearer (\S+)$/i.exec(req.get('authorization') ?? '');
  const { sub } = readToken(match?.[1]);
  req.user = await User.findById(sub).select('name email');
  if (!req.user) throw new HttpError(401, 'Your session has expired. Please sign in.');
  next();
});

app.get('/api/auth/me', (req, res) => res.json(userSummary(req.user)));

app.get('/api/projects', async (req, res) => {
  const projects = await Project.find({ members: req.user._id }).select('name').sort({ createdAt: 1, _id: 1 }).lean();
  res.json(projects);
});

app.post('/api/projects', async (req, res) => {
  const name = field(req.body?.name, 'Project name', 80, true);
  const description = field(req.body?.description, 'Description', 1000);
  const project = await Project.create({ name, description, owner: req.user._id, members: [req.user._id] });
  io.to(userRoom(req.user._id)).emit('projects:changed');
  res.status(201).json(project);
});

const boards = express.Router({ mergeParams: true });
app.use('/api/projects/:projectId', boards);

boards.use(async (req, _res, next) => {
  req.project = await findProject(req.params.projectId, req.user._id);
  if (!req.project) throw new HttpError(404, 'Project not found.');
  next();
});

boards.get('/', async (req, res) => {
  const [project, tasks] = await Promise.all([
    req.project.populate('members', 'name email'),
    Task.find({ project: req.project._id }).sort({ createdAt: 1, _id: 1 }).lean(),
  ]);
  res.json({ project, tasks });
});

boards.post('/members', async (req, res) => {
  if (!req.project.owner.equals(req.user._id)) throw new HttpError(403, 'Only the project owner can add members.');
  const member = await User.findOne({ email: emailField(req.body?.email) }).select('name email');
  if (!member) throw new HttpError(404, 'No SprintDesk account uses that email address.');
  const result = await Project.updateOne(
    { _id: req.project._id, members: { $ne: member._id } },
    { $addToSet: { members: member._id } },
  );
  if (!result.modifiedCount) throw new HttpError(409, 'That account is already on this project.');
  broadcast(req.project);
  io.to(userRoom(member._id)).emit('projects:changed');
  res.status(201).json(userSummary(member));
});

function taskFields(input, project, create = false) {
  const body = input ?? {};
  const updates = {};
  if (create || Object.hasOwn(body, 'title')) updates.title = field(body.title, 'Title', 120, true);
  if (Object.hasOwn(body, 'description')) updates.description = field(body.description, 'Description', 4000);
  if (Object.hasOwn(body, 'status')) {
    if (!statuses.includes(body.status)) throw new HttpError(400, 'Choose a valid status.');
    updates.status = body.status;
  }
  if (Object.hasOwn(body, 'priority')) {
    if (!priorities.includes(body.priority)) throw new HttpError(400, 'Choose a valid priority.');
    updates.priority = body.priority;
  }
  if (Object.hasOwn(body, 'assignee')) {
    if (body.assignee !== null &&
      (!isId(body.assignee) || !project.members.some((member) => member.equals(body.assignee)))) {
      throw new HttpError(400, 'Choose an assignee from this project.');
    }
    updates.assignee = body.assignee;
  }
  if (Object.hasOwn(body, 'dueDate')) {
    const value = body.dueDate;
    if (value !== null) {
      const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? new Date(`${value}T00:00:00Z`) : null;
      if (!date || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
        throw new HttpError(400, 'Choose a valid due date.');
      }
    }
    updates.dueDate = value;
  }
  if (!Object.keys(updates).length) throw new HttpError(400, 'Provide at least one task field.');
  return updates;
}

function taskFilter(req) {
  if (!isId(req.params.taskId)) throw new HttpError(404, 'Task not found.');
  return { _id: req.params.taskId, project: req.project._id };
}

boards.post('/tasks', async (req, res) => {
  const task = await Task.create({ ...taskFields(req.body, req.project, true), project: req.project._id });
  broadcast(req.project);
  res.status(201).json(task);
});

boards.patch('/tasks/:taskId', async (req, res) => {
  const task = await Task.findOneAndUpdate(
    taskFilter(req), { $set: taskFields(req.body, req.project) }, { returnDocument: 'after', runValidators: true },
  );
  if (!task) throw new HttpError(404, 'Task not found.');
  broadcast(req.project);
  res.json(task);
});

boards.delete('/tasks/:taskId', async (req, res) => {
  const task = await Task.findOneAndDelete(taskFilter(req));
  if (!task) throw new HttpError(404, 'Task not found.');
  broadcast(req.project);
  res.sendStatus(204);
});

boards.post('/tasks/:taskId/comments', async (req, res) => {
  const body = field(req.body?.body, 'Comment', 2000, true);
  const task = await Task.findOneAndUpdate(
    taskFilter(req),
    { $push: { comments: { body, author: req.user._id, authorName: req.user.name, createdAt: new Date() } } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!task) throw new HttpError(404, 'Task not found.');
  broadcast(req.project);
  res.status(201).json(task.comments.at(-1));
});

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Endpoint not found.')));
app.use((error, _req, res, _next) => {
  if (error instanceof HttpError) return res.status(error.status).json({ message: error.message });
  if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON.' });
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large.' });
  if (error.name === 'ValidationError') return res.status(400).json({ message: 'Some fields are invalid.' });
  console.error('Request failed:', error.name);
  res.status(500).json({ message: 'Something went wrong. Please try again.' });
});

io.use(async (socket, next) => {
  try {
    const { sub, exp } = readToken(socket.handshake.auth?.token);
    if (!databaseReady()) throw new HttpError(503, unavailable);
    if (!await User.exists({ _id: sub })) throw new HttpError(401, 'Your session has expired. Please sign in.');
    socket.data.userId = sub;
    socket.data.expiresAt = exp * 1000;
    next();
  } catch (error) {
    const failure = new Error(error instanceof HttpError ? error.message : 'Could not connect to live updates.');
    failure.data = { status: error.status ?? 500 };
    next(failure);
  }
});

io.on('connection', (socket) => {
  socket.join(userRoom(socket.data.userId));
  const timer = setTimeout(() => {
    socket.emit('session:expired');
    socket.disconnect(true);
  }, Math.max(0, socket.data.expiresAt - Date.now()));
  socket.on('disconnect', () => clearTimeout(timer));

  let subscription = 0;
  socket.on('project:watch', async (projectId, ack) => {
    if (typeof ack !== 'function') return;
    const current = ++subscription;
    for (const room of socket.rooms) {
      if (room.startsWith('project:')) socket.leave(room);
    }
    if (projectId === null) return ack({ ok: true });
    try {
      if (!databaseReady()) return ack({ ok: false, retry: true, message: unavailable });
      const project = await findProject(projectId, socket.data.userId);
      if (current !== subscription || !socket.connected) return;
      if (!project) return ack({ ok: false, message: 'Project not found.' });
      socket.join(projectRoom(project._id));
      ack({ ok: true });
    } catch {
      ack({ ok: false, retry: true, message: 'Could not subscribe to this project.' });
    }
  });
});

server.listen(Number(PORT), '127.0.0.1', () => console.log(`API listening on http://127.0.0.1:${PORT}`));
if (MONGODB_URI) {
  mongoose.set('bufferCommands', false);
  mongoose.connect(MONGODB_URI, { dbName: MONGODB_DB_NAME, serverSelectionTimeoutMS: 8000 })
    .then(async () => {
      await User.init();
      initialized = true;
      console.log(`MongoDB connected to ${MONGODB_DB_NAME}`);
    })
    .catch((error) => console.error(`MongoDB startup failed (${error.name}). Check the URI and Atlas network access, then restart the API.`));
} else {
  console.log('Set MONGODB_URI in server/.env to enable accounts and boards.');
}
