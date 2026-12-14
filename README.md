# SprintDesk

SprintDesk is a local project management app for small software teams. Each project has a shared Kanban board, a member list, and progress based on the number of tasks in Done.

## Local setup

1. Use Node.js 22.12 or later and run `npm install` from the repository root.
2. If `server/.env` is missing, copy `server/.env.example` to `server/.env`. A JWT secret has already been generated in the original workspace. On a fresh copy, generate one with `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"` and paste the output into `JWT_SECRET`.
3. In Atlas, give a database user read and write access to `sprintdesk`, add your current public IP to the project's IP access list, and copy the driver connection string. Replace the password placeholder and paste the URI into `MONGODB_URI` in **`server/.env`**. Percent-encode reserved characters in the username or password. [Atlas connection setup](https://www.mongodb.com/docs/atlas/driver-connection/)
4. Run `npm run dev` and open **http://localhost:5173**. The root command starts Vite and Express with WEB and API labels. Restart it after editing `server/.env`.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | Atlas driver connection string |
| `MONGODB_DB_NAME` | Database name. Keep it set to `sprintdesk`. |
| `JWT_SECRET` | Private signing key, at least 32 bytes |
| `PORT` | Express port, defaults to `4000` |

`server/.env` is Git-ignored. Vite proxies `/api` and `/socket.io` to Express on the configured port. Check [API health](http://localhost:5173/api/health) for `"database":"connected"`. Run `npm run build` to build the frontend into `client/dist`.

## Two-account demo

1. Create an owner account in one browser profile and a teammate account in a different profile or private window.
2. As the owner, create a project and use **Add member** with the teammate's account email. The project appears in the teammate's sidebar.
3. In the owner's board, create a To Do task, choose the teammate as assignee, set a priority and due date, and confirm that the card appears in the teammate's board.
4. As the teammate, drag the card to **In Progress**, open it and post a comment, then choose **Done** in the task's Status field and save. The owner sees the moves, comment, and progress change in the open board.
5. Refresh both windows. The sessions, tasks, and comments are restored from saved data.

## How it works

React renders the board and dnd-kit handles pointer dragging. The Status field covers the same moves with the keyboard or on touchscreens. Express validates JWTs, project membership, and writes. Mongoose persists the data in MongoDB and bcrypt hashes passwords. Owners can add members. Every member can manage tasks and post comments.

Socket.IO authenticates each connection and checks membership before joining a project room. A successful REST write emits a change event to that room, and clients fetch the current board. Clients also fetch the board after reconnecting. A drag updates the local card immediately and restores it if the write fails.
