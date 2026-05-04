# Team Task Manager

Full-stack web app for creating projects, managing team members, assigning tasks, tracking status, and viewing overdue work with role-based access control.

## Features

- Authentication with signup/login and signed bearer tokens
- First user becomes `admin`; later users become `member`
- Admins can create projects, add project members, assign tasks, and change roles
- Members can view assigned project work and update task status
- Dashboard with project count, task count, overdue count, assigned work, completion percentage, status breakdown, and activity feed
- REST API plus JSON-backed NoSQL database stored in `data/db.json`
- Relationship checks between users, projects, project members, and tasks
- Server-side validation for required fields, email format, password length, roles, task statuses, priorities, and assignee membership

## Run Locally

```bash
npm start
```

Open `http://localhost:3000`.

Optional demo data:

```bash
npm run seed
npm start
```

Demo accounts:

- `admin@example.com` / `password123`
- `member@example.com` / `password123`

## API Overview

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `GET /api/me`
- `GET /api/dashboard`
- `GET /api/users`
- `PATCH /api/users/role`
- `GET /api/projects`
- `POST /api/projects`
- `POST /api/projects/:id/members`
- `GET /api/tasks`
- `POST /api/tasks`
- `PATCH /api/tasks/:id`

## Railway Deployment

1. Push this repository to GitHub.
2. Create a new Railway project from the GitHub repo.
3. Add environment variable `TOKEN_SECRET` with a long random value.
4. Railway will use `node server.js` from `railway.json`.
5. Use the generated Railway domain as the live URL.

## Submission Checklist

- Live URL from Railway
- GitHub repo URL
- README
- 2-5 minute demo video showing signup/login, admin project creation, team management, task assignment, member status update, and dashboard tracking
