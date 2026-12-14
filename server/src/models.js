import mongoose from 'mongoose';

const { Schema } = mongoose;
const reference = (ref) => ({ type: Schema.Types.ObjectId, ref, required: true });

export const statuses = ['todo', 'in-progress', 'done'];
export const priorities = ['low', 'medium', 'high'];

export const User = mongoose.model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
}, { timestamps: true }));

const projectSchema = new Schema({
  name: { type: String, required: true },
  description: { type: String, default: '' },
  owner: reference('User'),
  members: [reference('User')],
}, { timestamps: true });
projectSchema.index({ members: 1 });
export const Project = mongoose.model('Project', projectSchema);

const commentSchema = new Schema({
  author: reference('User'),
  authorName: { type: String, required: true },
  body: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});

const taskSchema = new Schema({
  project: reference('Project'),
  title: { type: String, required: true },
  description: { type: String, default: '' },
  status: { type: String, enum: statuses, default: 'todo' },
  priority: { type: String, enum: priorities, default: 'medium' },
  assignee: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  dueDate: { type: String, default: null },
  comments: [commentSchema],
}, { timestamps: true });
taskSchema.index({ project: 1, createdAt: 1 });
export const Task = mongoose.model('Task', taskSchema);
