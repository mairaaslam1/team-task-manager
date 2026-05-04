const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, "data");
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, "db.json");
const PUBLIC_DIR = path.join(__dirname, "public");
const TOKEN_SECRET = process.env.TOKEN_SECRET || "dev-secret-change-me-on-railway";

const STATUSES = ["todo", "in-progress", "review", "done"];
const PRIORITIES = ["low", "medium", "high"];

function ensureDatabase() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    writeDb({
      users: [],
      projects: [],
      projectMembers: [],
      tasks: [],
      activity: []
    });
  }
}

function readDb() {
  ensureDatabase();
  return JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
}

function writeDb(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2));
}

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const test = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), test);
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", TOKEN_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", TOKEN_SECRET).update(body).digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  if (payload.exp && Date.now() > payload.exp) return null;
  return payload;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    ...headers
  });
  res.end(JSON.stringify(body));
}

function bad(res, status, message, details) {
  send(res, status, { error: message, details });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body is too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON body."));
      }
    });
  });
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt
  };
}

function requireFields(body, fields) {
  const missing = fields.filter((field) => !String(body[field] || "").trim());
  return missing.length ? `Missing required field(s): ${missing.join(", ")}` : null;
}

function addActivity(db, actorId, type, message) {
  db.activity.unshift({
    id: id("act"),
    actorId,
    type,
    message,
    createdAt: new Date().toISOString()
  });
  db.activity = db.activity.slice(0, 80);
}

function authContext(req, db) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = db.users.find((item) => item.id === payload.sub);
  return user ? { user } : null;
}

function isProjectMember(db, projectId, userId) {
  return db.projectMembers.some((member) => member.projectId === projectId && member.userId === userId);
}

function canAccessProject(db, user, projectId) {
  return user.role === "admin" || isProjectMember(db, projectId, user.id);
}

function canChangeTask(db, user, task) {
  return user.role === "admin" || task.assigneeId === user.id;
}

function shapeTask(db, task) {
  const assignee = db.users.find((user) => user.id === task.assigneeId);
  const project = db.projects.find((item) => item.id === task.projectId);
  return {
    ...task,
    assignee: assignee ? publicUser(assignee) : null,
    projectName: project ? project.name : "Unknown project"
  };
}

function getDashboard(db, user) {
  const visibleProjectIds = user.role === "admin"
    ? db.projects.map((project) => project.id)
    : db.projectMembers.filter((member) => member.userId === user.id).map((member) => member.projectId);
  const tasks = db.tasks.filter((task) => visibleProjectIds.includes(task.projectId));
  const now = new Date();
  const overdue = tasks.filter((task) => task.status !== "done" && new Date(task.dueDate) < now).length;
  const assignedToMe = tasks.filter((task) => task.assigneeId === user.id && task.status !== "done").length;
  const completion = tasks.length ? Math.round((tasks.filter((task) => task.status === "done").length / tasks.length) * 100) : 0;
  return {
    totals: {
      projects: visibleProjectIds.length,
      tasks: tasks.length,
      overdue,
      assignedToMe,
      completion
    },
    byStatus: STATUSES.map((status) => ({
      status,
      count: tasks.filter((task) => task.status === status).length
    })),
    urgent: tasks
      .filter((task) => task.status !== "done")
      .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
      .slice(0, 6)
      .map((task) => shapeTask(db, task)),
    activity: db.activity.slice(0, 8)
  };
}

async function api(req, res, pathname) {
  const db = readDb();
  const body = ["POST", "PATCH", "PUT"].includes(req.method) ? await parseBody(req) : {};

  if (pathname === "/api/health") return send(res, 200, { ok: true, service: "team-task-manager" });

  if (pathname === "/api/auth/signup" && req.method === "POST") {
    const required = requireFields(body, ["name", "email", "password"]);
    if (required) return bad(res, 400, required);
    const email = normalizeEmail(body.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, 400, "Enter a valid email address.");
    if (String(body.password).length < 8) return bad(res, 400, "Password must be at least 8 characters.");
    if (db.users.some((user) => user.email === email)) return bad(res, 409, "An account with this email already exists.");
    const user = {
      id: id("usr"),
      name: String(body.name).trim(),
      email,
      passwordHash: hashPassword(String(body.password)),
      role: db.users.length === 0 ? "admin" : "member",
      createdAt: new Date().toISOString()
    };
    db.users.push(user);
    addActivity(db, user.id, "user", `${user.name} joined as ${user.role}.`);
    writeDb(db);
    const token = sign({ sub: user.id, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
    return send(res, 201, { user: publicUser(user), token });
  }

  if (pathname === "/api/auth/login" && req.method === "POST") {
    const required = requireFields(body, ["email", "password"]);
    if (required) return bad(res, 400, required);
    const user = db.users.find((item) => item.email === normalizeEmail(body.email));
    if (!user || !verifyPassword(String(body.password), user.passwordHash)) return bad(res, 401, "Invalid email or password.");
    const token = sign({ sub: user.id, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 });
    return send(res, 200, { user: publicUser(user), token });
  }

  const ctx = authContext(req, db);
  if (!ctx) return bad(res, 401, "Authentication required.");
  const { user } = ctx;

  if (pathname === "/api/me" && req.method === "GET") return send(res, 200, { user: publicUser(user) });

  if (pathname === "/api/dashboard" && req.method === "GET") return send(res, 200, getDashboard(db, user));

  if (pathname === "/api/users" && req.method === "GET") {
    return send(res, 200, { users: db.users.map(publicUser) });
  }

  if (pathname === "/api/users/role" && req.method === "PATCH") {
    if (user.role !== "admin") return bad(res, 403, "Only admins can change roles.");
    const required = requireFields(body, ["userId", "role"]);
    if (required) return bad(res, 400, required);
    if (!["admin", "member"].includes(body.role)) return bad(res, 400, "Role must be admin or member.");
    const target = db.users.find((item) => item.id === body.userId);
    if (!target) return bad(res, 404, "User not found.");
    target.role = body.role;
    addActivity(db, user.id, "role", `${user.name} changed ${target.name}'s role to ${body.role}.`);
    writeDb(db);
    return send(res, 200, { user: publicUser(target) });
  }

  if (pathname === "/api/projects" && req.method === "GET") {
    const projects = db.projects
      .filter((project) => canAccessProject(db, user, project.id))
      .map((project) => ({
        ...project,
        members: db.projectMembers
          .filter((member) => member.projectId === project.id)
          .map((member) => publicUser(db.users.find((item) => item.id === member.userId)))
          .filter(Boolean),
        tasks: db.tasks.filter((task) => task.projectId === project.id).map((task) => shapeTask(db, task))
      }));
    return send(res, 200, { projects });
  }

  if (pathname === "/api/projects" && req.method === "POST") {
    if (user.role !== "admin") return bad(res, 403, "Only admins can create projects.");
    const required = requireFields(body, ["name"]);
    if (required) return bad(res, 400, required);
    const project = {
      id: id("prj"),
      name: String(body.name).trim(),
      description: String(body.description || "").trim(),
      ownerId: user.id,
      createdAt: new Date().toISOString()
    };
    db.projects.push(project);
    db.projectMembers.push({ projectId: project.id, userId: user.id, addedAt: new Date().toISOString() });
    for (const userId of Array.isArray(body.memberIds) ? body.memberIds : []) {
      if (db.users.some((item) => item.id === userId) && !isProjectMember(db, project.id, userId)) {
        db.projectMembers.push({ projectId: project.id, userId, addedAt: new Date().toISOString() });
      }
    }
    addActivity(db, user.id, "project", `${user.name} created project ${project.name}.`);
    writeDb(db);
    return send(res, 201, { project });
  }

  const projectMemberMatch = pathname.match(/^\/api\/projects\/([^/]+)\/members$/);
  if (projectMemberMatch && req.method === "POST") {
    if (user.role !== "admin") return bad(res, 403, "Only admins can manage project teams.");
    const project = db.projects.find((item) => item.id === projectMemberMatch[1]);
    if (!project) return bad(res, 404, "Project not found.");
    const required = requireFields(body, ["userId"]);
    if (required) return bad(res, 400, required);
    if (!db.users.some((item) => item.id === body.userId)) return bad(res, 404, "User not found.");
    if (!isProjectMember(db, project.id, body.userId)) {
      db.projectMembers.push({ projectId: project.id, userId: body.userId, addedAt: new Date().toISOString() });
      addActivity(db, user.id, "team", `${user.name} added a team member to ${project.name}.`);
    }
    writeDb(db);
    return send(res, 200, { ok: true });
  }

  if (pathname === "/api/tasks" && req.method === "GET") {
    const tasks = db.tasks.filter((task) => canAccessProject(db, user, task.projectId)).map((task) => shapeTask(db, task));
    return send(res, 200, { tasks });
  }

  if (pathname === "/api/tasks" && req.method === "POST") {
    if (user.role !== "admin") return bad(res, 403, "Only admins can create and assign tasks.");
    const required = requireFields(body, ["title", "projectId", "assigneeId", "dueDate"]);
    if (required) return bad(res, 400, required);
    const project = db.projects.find((item) => item.id === body.projectId);
    if (!project) return bad(res, 404, "Project not found.");
    if (!isProjectMember(db, project.id, body.assigneeId)) return bad(res, 400, "Assignee must be a member of the project.");
    const task = {
      id: id("tsk"),
      title: String(body.title).trim(),
      description: String(body.description || "").trim(),
      projectId: project.id,
      assigneeId: body.assigneeId,
      status: STATUSES.includes(body.status) ? body.status : "todo",
      priority: PRIORITIES.includes(body.priority) ? body.priority : "medium",
      dueDate: body.dueDate,
      createdBy: user.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.tasks.push(task);
    addActivity(db, user.id, "task", `${user.name} assigned ${task.title}.`);
    writeDb(db);
    return send(res, 201, { task: shapeTask(db, task) });
  }

  const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskMatch && req.method === "PATCH") {
    const task = db.tasks.find((item) => item.id === taskMatch[1]);
    if (!task) return bad(res, 404, "Task not found.");
    if (!canChangeTask(db, user, task)) return bad(res, 403, "You do not have access to this task.");
    if (body.status !== undefined) {
      if (!STATUSES.includes(body.status)) return bad(res, 400, "Invalid task status.");
      task.status = body.status;
    }
    if (user.role === "admin") {
      if (body.title !== undefined) task.title = String(body.title).trim();
      if (body.description !== undefined) task.description = String(body.description).trim();
      if (body.priority !== undefined && PRIORITIES.includes(body.priority)) task.priority = body.priority;
      if (body.dueDate !== undefined) task.dueDate = body.dueDate;
      if (body.assigneeId !== undefined) {
        if (!isProjectMember(db, task.projectId, body.assigneeId)) return bad(res, 400, "Assignee must be a project member.");
        task.assigneeId = body.assigneeId;
      }
    }
    task.updatedAt = new Date().toISOString();
    addActivity(db, user.id, "status", `${user.name} updated ${task.title} to ${task.status}.`);
    writeDb(db);
    return send(res, 200, { task: shapeTask(db, task) });
  }

  return bad(res, 404, "API route not found.");
}

function serveStatic(req, res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  const target = fs.existsSync(filePath) ? filePath : path.join(PUBLIC_DIR, "index.html");
  const ext = path.extname(target).toLowerCase();
  const contentTypes = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml"
  };
  res.writeHead(200, { "Content-Type": contentTypes[ext] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
}

function seed() {
  ensureDatabase();
  const db = readDb();
  if (db.users.length) return;
  const admin = {
    id: id("usr"),
    name: "Asha Admin",
    email: "admin@example.com",
    passwordHash: hashPassword("password123"),
    role: "admin",
    createdAt: new Date().toISOString()
  };
  const member = {
    id: id("usr"),
    name: "Maya Member",
    email: "member@example.com",
    passwordHash: hashPassword("password123"),
    role: "member",
    createdAt: new Date().toISOString()
  };
  const project = {
    id: id("prj"),
    name: "Launch Website",
    description: "Coordinate content, QA, and release tasks for the launch.",
    ownerId: admin.id,
    createdAt: new Date().toISOString()
  };
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  db.users.push(admin, member);
  db.projects.push(project);
  db.projectMembers.push(
    { projectId: project.id, userId: admin.id, addedAt: new Date().toISOString() },
    { projectId: project.id, userId: member.id, addedAt: new Date().toISOString() }
  );
  db.tasks.push(
    {
      id: id("tsk"),
      title: "Finalize homepage copy",
      description: "Review headings, CTAs, and accessibility labels.",
      projectId: project.id,
      assigneeId: member.id,
      status: "in-progress",
      priority: "high",
      dueDate: tomorrow,
      createdBy: admin.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    },
    {
      id: id("tsk"),
      title: "Fix mobile QA notes",
      description: "Resolve layout issues found during smoke testing.",
      projectId: project.id,
      assigneeId: admin.id,
      status: "todo",
      priority: "medium",
      dueDate: yesterday,
      createdBy: admin.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  );
  addActivity(db, admin.id, "seed", "Demo workspace created.");
  writeDb(db);
}

if (process.argv.includes("--seed")) {
  seed();
  console.log("Seeded demo data. Admin/member password: password123");
  process.exit(0);
}

ensureDatabase();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/")) return await api(req, res, url.pathname);
    return serveStatic(req, res, url.pathname);
  } catch (error) {
    return bad(res, 500, error.message || "Server error.");
  }
});

server.listen(PORT, () => {
  console.log(`Team Task Manager running on http://localhost:${PORT}`);
});
