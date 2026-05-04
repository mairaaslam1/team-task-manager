const state = {
  token: localStorage.getItem("ttm_token"),
  user: safeJsonParse(localStorage.getItem("ttm_user"), null),
  rememberedUsers: normalizeRememberedUsers(safeJsonParse(localStorage.getItem("ttm_remembered_users"), [])),
  lastEmail: localStorage.getItem("ttm_last_email") || "",
  lastPassword: localStorage.getItem("ttm_last_password") || "",
  rememberPassword: localStorage.getItem("ttm_remember_password") === "true",
  view: "dashboard",
  data: { dashboard: null, projects: [], tasks: [], users: [] },
  notice: "",
  error: ""
};

const statusLabels = {
  "todo": "To do",
  "in-progress": "In progress",
  "review": "Review",
  "done": "Done"
};

const app = document.querySelector("#app");

async function request(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function saveSession(user, token, loginData = {}) {
  state.user = user;
  state.token = token;
  state.lastEmail = user.email;
  state.notice = "";
  state.error = "";
  localStorage.setItem("ttm_user", JSON.stringify(user));
  localStorage.setItem("ttm_token", token);
  localStorage.setItem("ttm_last_email", user.email);
  updateRememberedUser(user, loginData.password || "", Boolean(loginData.rememberPassword));
}

function clearSession() {
  state.user = null;
  state.token = "";
  state.notice = "";
  state.error = "";
  localStorage.removeItem("ttm_user");
  localStorage.removeItem("ttm_token");
}

function updateRememberedUser(user, password, rememberPassword) {
  state.rememberPassword = rememberPassword;
  state.lastPassword = rememberPassword ? password : "";
  localStorage.setItem("ttm_remember_password", String(rememberPassword));
  if (rememberPassword) {
    localStorage.setItem("ttm_last_password", password);
  } else {
    localStorage.removeItem("ttm_last_password");
  }
  const saved = state.rememberedUsers.filter((item) => item.email !== user.email);
  state.rememberedUsers = [{
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    password: rememberPassword ? password : "",
    rememberPassword
  }, ...saved].slice(0, 5);
  localStorage.setItem("ttm_remembered_users", JSON.stringify(state.rememberedUsers));
}

function removeRememberedUser(email) {
  state.rememberedUsers = state.rememberedUsers.filter((item) => item.email !== email);
  if (state.lastEmail === email) {
    state.lastEmail = "";
    state.lastPassword = "";
    state.rememberPassword = false;
    localStorage.removeItem("ttm_last_email");
    localStorage.removeItem("ttm_last_password");
    localStorage.setItem("ttm_remember_password", "false");
  }
  localStorage.setItem("ttm_remembered_users", JSON.stringify(state.rememberedUsers));
}

function icon(name) {
  const icons = {
    dashboard: "M4 13h7V4H4v9Zm9 7h7V4h-7v16ZM4 20h7v-5H4v5Z",
    folder: "M3 6h7l2 2h9v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6Z",
    check: "m5 12 4 4L19 6",
    users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
    plus: "M12 5v14M5 12h14",
    logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
    clock: "M12 6v6l4 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
    chart: "M3 3v18h18M7 16l4-4 3 3 5-7",
    target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-4h.01",
    alert: "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0ZM12 9v4m0 4h.01"
  };
  return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}

function setMessage(type, message) {
  state.notice = type === "notice" ? message : "";
  state.error = type === "error" ? message : "";
}

async function loadData() {
  if (!state.token) return;
  const [dashboard, projects, tasks, users] = await Promise.all([
    request("/api/dashboard"),
    request("/api/projects"),
    request("/api/tasks"),
    request("/api/users")
  ]);
  state.data = {
    dashboard,
    projects: projects.projects,
    tasks: tasks.tasks,
    users: users.users
  };
}

function renderAuth(mode = "login") {
  const remembered = state.rememberedUsers;
  const emailValue = mode === "login" ? state.lastEmail : "";
  const passwordValue = mode === "login" && state.rememberPassword ? state.lastPassword : "";
  app.innerHTML = `
    <section class="auth">
      <div class="auth-panel">
        <div class="brand"><span class="mark">${icon("check")}</span><span>Team Task Manager</span></div>
        <span class="eyebrow">${mode === "login" ? "Continue your workspace" : "Start a team workspace"}</span>
        <h2>${mode === "login" ? "Welcome back" : "Create your account"}</h2>
        <p>${mode === "login" ? "Log in with an existing account. Your users are saved in the app database, so you do not need to sign up again." : "The first registered user becomes an admin. Later users join as members."}</p>
        ${mode === "login" && remembered.length ? `
          <div class="remembered">
            <span class="small">Remembered users</span>
            <div class="remembered-list">
              ${remembered.map((user) => `
                <div class="remembered-card">
                  <button type="button" data-remember-email="${escapeHtml(user.email)}">
                    <span class="avatar">${initials(user.name)}</span>
                    <span>${escapeHtml(user.name)}<small>${escapeHtml(user.email)}${user.rememberPassword ? " - password saved" : ""}</small></span>
                  </button>
                  <button type="button" class="ghost-btn" data-forget-email="${escapeHtml(user.email)}">Forget</button>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ""}
        <div class="tabs">
          <button class="${mode === "login" ? "active" : ""}" data-auth-tab="login">Login</button>
          <button class="${mode === "signup" ? "active" : ""}" data-auth-tab="signup">Signup</button>
        </div>
        <form id="authForm">
          ${mode === "signup" ? `<label>Name<input name="name" required placeholder="Your name" autocomplete="name"></label>` : ""}
          <label>Email<input type="email" name="email" required placeholder="you@example.com" value="${escapeHtml(emailValue)}" autocomplete="username"></label>
          <label>Password<input type="password" name="password" required minlength="8" placeholder="At least 8 characters" value="${escapeHtml(passwordValue)}" autocomplete="${mode === "login" ? "current-password" : "new-password"}"></label>
          ${mode === "login" ? `
            <label class="remember-toggle">
              <input type="checkbox" name="rememberPassword" ${state.rememberPassword ? "checked" : ""}>
              <span>Remember password on this device</span>
            </label>
          ` : ""}
          ${state.error ? `<div class="error">${state.error}</div>` : ""}
          <button class="btn" type="submit">${mode === "login" ? "Login" : "Create account"}</button>
        </form>
        <div class="auth-help">Demo users: admin@example.com or member@example.com. Password: password123.</div>
      </div>
      <div class="auth-art">
        <div class="auth-visual">
          <img src="/teamwork-login.svg" alt="Teamwork illustration">
        </div>
        <div class="auth-copy">
          <h1>Bring every project back into focus.</h1>
          <p>Assign work, invite teammates, and track deadlines without losing the thread.</p>
          <div class="auth-badges"><span>Projects</span><span>Teams</span><span>Deadlines</span></div>
        </div>
      </div>
    </section>
  `;
  document.querySelectorAll("[data-remember-email]").forEach((button) => {
    button.addEventListener("click", () => {
      const user = state.rememberedUsers.find((item) => item.email === button.dataset.rememberEmail);
      state.lastEmail = user?.email || "";
      state.lastPassword = user?.rememberPassword ? user.password : "";
      state.rememberPassword = Boolean(user?.rememberPassword);
      localStorage.setItem("ttm_last_email", state.lastEmail);
      localStorage.setItem("ttm_remember_password", String(state.rememberPassword));
      if (state.rememberPassword) {
        localStorage.setItem("ttm_last_password", state.lastPassword);
      } else {
        localStorage.removeItem("ttm_last_password");
      }
      renderAuth("login");
      const nextField = state.lastPassword ? document.querySelector("button[type='submit']") : document.querySelector("input[name='password']");
      nextField.focus();
    });
  });
  document.querySelectorAll("[data-forget-email]").forEach((button) => {
    button.addEventListener("click", () => {
      removeRememberedUser(button.dataset.forgetEmail);
      renderAuth("login");
    });
  });
  document.querySelectorAll("[data-auth-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      setMessage("", "");
      renderAuth(button.dataset.authTab);
    });
  });
  document.querySelector("#authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.target));
    setMessage("", "");
    try {
      const data = await request(`/api/auth/${mode}`, { method: "POST", body: JSON.stringify(form) });
      saveSession(data.user, data.token, form);
      await loadData();
      renderApp();
    } catch (error) {
      if (mode === "signup" && error.message.includes("already exists")) {
        state.lastEmail = form.email;
        localStorage.setItem("ttm_last_email", state.lastEmail);
        setMessage("error", "This account already exists. Log in with the same email instead.");
        return renderAuth("login");
      }
      setMessage("error", error.message);
      renderAuth(mode);
    }
  });
}

function renderShell(content) {
  app.innerHTML = `
    <header class="topbar">
      <div class="brand" style="margin:0"><span class="mark">${icon("check")}</span><span>Team Task Manager</span></div>
      <div class="toolbar" style="margin:0">
        <span class="pill">${state.user.role}</span>
        <span class="small">${state.user.name}</span>
        <button class="btn secondary" id="logout" title="Log out">${icon("logout")}</button>
      </div>
    </header>
    <section class="layout">
      <aside class="side">
        <nav class="nav">
          ${navButton("dashboard", "Dashboard", "dashboard")}
          ${navButton("projects", "Projects", "folder")}
          ${navButton("tasks", "Tasks", "check")}
          ${navButton("team", "Team", "users")}
        </nav>
        <div class="side-note">
          <span class="small">Signed in as</span>
          <div class="user-line" style="margin-top:10px">
            <span class="avatar">${initials(state.user.name)}</span>
            <div><b>${escapeHtml(state.user.name)}</b><br><span class="small">${escapeHtml(state.user.email)}</span></div>
          </div>
        </div>
      </aside>
      <section class="content">
        ${state.notice ? `<div class="notice">${state.notice}</div><br>` : ""}
        ${state.error ? `<div class="error">${state.error}</div><br>` : ""}
        ${content}
      </section>
    </section>
    <div id="modalRoot"></div>
  `;
  document.querySelector("#logout").addEventListener("click", () => {
    clearSession();
    renderAuth();
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      setMessage("", "");
      renderApp();
    });
  });
}

function navButton(view, label, iconName) {
  return `<button data-view="${view}" class="${state.view === view ? "active" : ""}">${icon(iconName)} ${label}</button>`;
}

function renderApp() {
  if (!state.user) return renderAuth();
  const views = {
    dashboard: renderDashboard,
    projects: renderProjects,
    tasks: renderTasks,
    team: renderTeam
  };
  renderShell(views[state.view]());
  bindViewEvents();
}

function renderDashboard() {
  const d = state.data.dashboard || { totals: {}, byStatus: [], urgent: [], activity: [] };
  const totalTasks = d.totals.tasks || 0;
  const completion = d.totals.completion || 0;
  const openTasks = state.data.tasks.filter((task) => task.status !== "done").length;
  const reviewTasks = state.data.tasks.filter((task) => task.status === "review").length;
  const projectWithMostTasks = [...state.data.projects].sort((a, b) => b.tasks.length - a.tasks.length)[0];
  return `
    <section class="hero-panel">
      <div>
        <span class="small">Workspace overview</span>
        <h2>Good ${greeting()}, ${escapeHtml(state.user.name)}.</h2>
        <p>${completion}% of visible work is complete. ${openTasks} open task${openTasks === 1 ? "" : "s"} still need attention.</p>
      </div>
      <div class="hero-actions">
        ${state.user.role === "admin" ? `<button class="btn" data-modal="project">${icon("plus")} Project</button><button class="btn secondary" data-modal="task">${icon("check")} Task</button>` : `<span class="pill">Member workspace</span>`}
      </div>
    </section>
    <div class="page-head">
      <div><h2>Dashboard</h2><p>Track progress, ownership, and overdue work across accessible projects.</p></div>
      ${state.user.role === "admin" ? `<button class="btn" data-modal="task">${icon("plus")} Task</button>` : ""}
    </div>
    <div class="grid stats">
      ${stat("Projects", d.totals.projects || 0, "folder")}
      ${stat("Tasks", totalTasks, "check")}
      ${stat("Overdue", d.totals.overdue || 0, "alert")}
      ${stat("Assigned to me", d.totals.assignedToMe || 0, "target")}
      ${stat("Complete", `${completion}%`, "chart")}
    </div>
    <br>
    <div class="grid three">
      <div class="card quick-card">
        <span class="pill">Focus</span>
        <strong>${d.totals.overdue ? "Clear overdue work" : "Keep the momentum"}</strong>
        <span class="small">${d.totals.overdue ? `${d.totals.overdue} task${d.totals.overdue === 1 ? "" : "s"} past due.` : "No overdue tasks right now."}</span>
      </div>
      <div class="card quick-card">
        <span class="pill review">Review queue</span>
        <strong>${reviewTasks} task${reviewTasks === 1 ? "" : "s"}</strong>
        <span class="small">Work waiting for a final look before completion.</span>
      </div>
      <div class="card quick-card">
        <span class="pill done">Busiest project</span>
        <strong>${escapeHtml(projectWithMostTasks?.name || "No projects")}</strong>
        <span class="small">${projectWithMostTasks ? `${projectWithMostTasks.tasks.length} linked task${projectWithMostTasks.tasks.length === 1 ? "" : "s"}.` : "Create a project to begin."}</span>
      </div>
    </div>
    <br>
    <div class="grid dashboard-grid">
      <div class="card">
        <div class="card-head"><div><h3>Status breakdown</h3><span class="small">A quick read on where work sits.</span></div><span class="pill">${totalTasks} total</span></div>
        <div class="list">${d.byStatus.map((row) => statusProgress(row, totalTasks)).join("")}</div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Activity</h3><span class="small">Recent changes in your workspace.</span></div>${icon("clock")}</div>
        <div class="list">${d.activity.length ? d.activity.map((a) => `<div class="item"><b>${a.message}</b><span class="small">${new Date(a.createdAt).toLocaleString()}</span></div>`).join("") : `<div class="empty">No activity yet.</div>`}</div>
      </div>
    </div>
    <br>
    <div class="grid dashboard-grid">
      <div class="card">
        <div class="card-head"><div><h3>Upcoming and overdue</h3><span class="small">The next tasks by due date.</span></div><span class="pill ${d.totals.overdue ? "overdue" : "done"}">${d.totals.overdue || 0} overdue</span></div>
        <div class="list">${d.urgent.length ? d.urgent.map(taskCard).join("") : `<div class="empty">No open tasks.</div>`}</div>
      </div>
      <div class="card">
        <div class="card-head"><div><h3>Project health</h3><span class="small">Open and complete work by project.</span></div>${icon("folder")}</div>
        <div class="list">${state.data.projects.length ? state.data.projects.map(projectHealth).join("") : `<div class="empty">No projects yet.</div>`}</div>
      </div>
    </div>
  `;
}

function stat(label, value, iconName) {
  return `<div class="stat"><span class="stat-icon">${icon(iconName)}</span><span>${label}</span><b>${value}</b></div>`;
}

function statusProgress(row, total) {
  const percent = total ? Math.round((row.count / total) * 100) : 0;
  return `
    <div class="status-row">
      <span>${statusLabels[row.status]}</span>
      <div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div>
      <b>${row.count}</b>
    </div>
  `;
}

function projectHealth(project) {
  const done = project.tasks.filter((task) => task.status === "done").length;
  const percent = project.tasks.length ? Math.round((done / project.tasks.length) * 100) : 0;
  return `
    <div class="item">
      <div class="item-row"><b>${escapeHtml(project.name)}</b><span class="small">${percent}% complete</span></div>
      <div class="progress-track"><div class="progress-fill" style="width:${percent}%"></div></div>
      <span class="small">${project.members.length} member${project.members.length === 1 ? "" : "s"} - ${project.tasks.length} task${project.tasks.length === 1 ? "" : "s"}</span>
    </div>
  `;
}

function renderProjects() {
  return `
    <div class="page-head">
      <div><h2>Projects</h2><p>Create projects, manage team membership, and keep related tasks together.</p></div>
      ${state.user.role === "admin" ? `<button class="btn" data-modal="project">${icon("plus")} Project</button>` : ""}
    </div>
    <div class="grid two">
      ${state.data.projects.map((project) => `
        <div class="card">
          <div class="item-row"><h3>${escapeHtml(project.name)}</h3><span class="pill">${project.tasks.length} tasks</span></div>
          <p>${escapeHtml(project.description || "No description")}</p>
          <div class="toolbar">${project.members.map((member) => `<span class="pill">${escapeHtml(member.name)}</span>`).join("")}</div>
          ${state.user.role === "admin" ? `<button class="btn secondary" data-modal="member" data-project="${project.id}">${icon("users")} Add member</button>` : ""}
        </div>
      `).join("") || `<div class="card"><p>No projects available.</p></div>`}
    </div>
  `;
}

function renderTasks() {
  const columns = ["todo", "in-progress", "review", "done"];
  return `
    <div class="page-head">
      <div><h2>Tasks</h2><p>Move work through the board and keep assignments visible.</p></div>
      ${state.user.role === "admin" ? `<button class="btn" data-modal="task">${icon("plus")} Task</button>` : ""}
    </div>
    <div class="kanban">
      ${columns.map((status) => {
        const tasks = state.data.tasks.filter((task) => task.status === status);
        return `<section class="column"><div class="column-head"><span>${statusLabels[status]}</span><span>${tasks.length}</span></div><div class="list">${tasks.map(taskCard).join("") || `<p class="small">No tasks</p>`}</div></section>`;
      }).join("")}
    </div>
  `;
}

function taskCard(task) {
  const overdue = task.status !== "done" && new Date(task.dueDate) < new Date(new Date().toISOString().slice(0, 10));
  return `
    <article class="item">
      <div class="item-row"><h3>${escapeHtml(task.title)}</h3><span class="pill ${task.priority}">${task.priority}</span></div>
      <span class="meta">${escapeHtml(task.projectName)} &middot; ${escapeHtml(task.assignee?.name || "Unassigned")}</span>
      ${task.description ? `<p>${escapeHtml(task.description)}</p>` : ""}
      <div class="toolbar">
        <span class="pill ${task.status === "done" ? "done" : task.status === "review" ? "review" : ""}">${statusLabels[task.status]}</span>
        <span class="pill ${overdue ? "overdue" : ""}">Due ${task.dueDate}</span>
      </div>
      <label>Status
        <select data-status-task="${task.id}">
          ${Object.entries(statusLabels).map(([value, label]) => `<option value="${value}" ${value === task.status ? "selected" : ""}>${label}</option>`).join("")}
        </select>
      </label>
    </article>
  `;
}

function renderTeam() {
  return `
    <div class="page-head">
      <div><h2>Team</h2><p>Admins can promote users or keep them as members for focused task updates.</p></div>
    </div>
    <div class="card">
      <div class="list">
        ${state.data.users.map((user) => `
          <div class="item-row item">
            <div><h3>${escapeHtml(user.name)}</h3><span class="meta">${escapeHtml(user.email)}</span></div>
            ${state.user.role === "admin" && user.id !== state.user.id ? `
              <select data-role-user="${user.id}">
                <option value="member" ${user.role === "member" ? "selected" : ""}>Member</option>
                <option value="admin" ${user.role === "admin" ? "selected" : ""}>Admin</option>
              </select>
            ` : `<span class="pill">${user.role}</span>`}
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function bindViewEvents() {
  document.querySelectorAll("[data-modal]").forEach((button) => {
    button.addEventListener("click", () => openModal(button.dataset.modal, button.dataset.project));
  });
  document.querySelectorAll("[data-status-task]").forEach((select) => {
    select.addEventListener("change", async () => {
      await updateTask(select.dataset.statusTask, { status: select.value });
    });
  });
  document.querySelectorAll("[data-role-user]").forEach((select) => {
    select.addEventListener("change", async () => {
      try {
        await request("/api/users/role", { method: "PATCH", body: JSON.stringify({ userId: select.dataset.roleUser, role: select.value }) });
        setMessage("notice", "Role updated.");
        await loadData();
        renderApp();
      } catch (error) {
        setMessage("error", error.message);
        renderApp();
      }
    });
  });
}

async function updateTask(taskId, patch) {
  try {
    await request(`/api/tasks/${taskId}`, { method: "PATCH", body: JSON.stringify(patch) });
    setMessage("notice", "Task updated.");
    await loadData();
    renderApp();
  } catch (error) {
    setMessage("error", error.message);
    renderApp();
  }
}

function openModal(type, projectId) {
  const modalRoot = document.querySelector("#modalRoot");
  const forms = {
    project: projectForm(),
    task: taskForm(),
    member: memberForm(projectId)
  };
  modalRoot.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal">
        <div class="page-head"><h2>${type === "project" ? "New project" : type === "task" ? "New task" : "Add member"}</h2><button class="btn secondary" data-close>Close</button></div>
        ${forms[type]}
      </div>
    </div>
  `;
  modalRoot.querySelector("[data-close]").addEventListener("click", () => modalRoot.innerHTML = "");
  if (type === "task") bindTaskProjectSelect(modalRoot);
  modalRoot.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.target));
    try {
      if (type === "project") {
        const selected = Array.from(event.target.querySelectorAll("input[name='memberIds']:checked")).map((input) => input.value);
        await request("/api/projects", { method: "POST", body: JSON.stringify({ ...form, memberIds: selected }) });
      }
      if (type === "task") await request("/api/tasks", { method: "POST", body: JSON.stringify(form) });
      if (type === "member") await request(`/api/projects/${projectId}/members`, { method: "POST", body: JSON.stringify(form) });
      modalRoot.innerHTML = "";
      setMessage("notice", "Saved successfully.");
      await loadData();
      renderApp();
    } catch (error) {
      setMessage("error", error.message);
      modalRoot.innerHTML = "";
      renderApp();
    }
  });
}

function projectForm() {
  const memberOptions = state.data.users
    .filter((user) => user.id !== state.user.id)
    .map((user) => `<label><input type="checkbox" name="memberIds" value="${user.id}"> ${escapeHtml(user.name)}</label>`)
    .join("");
  return `
    <form>
      <label>Name<input name="name" required maxlength="80"></label>
      <label>Description<textarea name="description" maxlength="400"></textarea></label>
      <div class="card"><h3>Team members</h3><br>${memberOptions || `<p>No other users yet.</p>`}</div>
      <button class="btn" type="submit">Create project</button>
    </form>
  `;
}

function taskForm() {
  const projects = state.data.projects;
  const firstProject = projects[0];
  const members = firstProject ? firstProject.members : state.data.users;
  return `
    <form>
      <label>Project
        <select name="projectId" required id="taskProject">
          ${projects.map((project) => `<option value="${project.id}">${escapeHtml(project.name)}</option>`).join("")}
        </select>
      </label>
      <label>Title<input name="title" required maxlength="100"></label>
      <label>Description<textarea name="description" maxlength="500"></textarea></label>
      <label>Assignee
        <select name="assigneeId" required id="taskAssignee">
          ${members.map((user) => `<option value="${user.id}">${escapeHtml(user.name)}</option>`).join("")}
        </select>
      </label>
      <label>Priority
        <select name="priority"><option>medium</option><option>high</option><option>low</option></select>
      </label>
      <label>Due date<input name="dueDate" type="date" required></label>
      <button class="btn" type="submit">Create task</button>
    </form>
  `;
}

function bindTaskProjectSelect(root) {
  const projectSelect = root.querySelector("#taskProject");
  const assigneeSelect = root.querySelector("#taskAssignee");
  if (!projectSelect || !assigneeSelect) return;
  const refreshAssignees = () => {
    const project = state.data.projects.find((item) => item.id === projectSelect.value);
    assigneeSelect.innerHTML = (project?.members || [])
      .map((user) => `<option value="${user.id}">${escapeHtml(user.name)}</option>`)
      .join("");
  };
  projectSelect.addEventListener("change", refreshAssignees);
  refreshAssignees();
}

function memberForm(projectId) {
  const project = state.data.projects.find((item) => item.id === projectId);
  const existing = new Set(project?.members.map((member) => member.id) || []);
  const users = state.data.users.filter((user) => !existing.has(user.id));
  return `
    <form>
      <label>User
        <select name="userId" required>
          ${users.map((user) => `<option value="${user.id}">${escapeHtml(user.name)} (${escapeHtml(user.email)})</option>`).join("")}
        </select>
      </label>
      <button class="btn" type="submit">Add member</button>
    </form>
  `;
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function safeJsonParse(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function normalizeRememberedUsers(users) {
  if (!Array.isArray(users)) return [];
  return users
    .filter((item) => item && item.email)
    .map((item) => ({
      id: item.id || "",
      name: item.name || item.email,
      email: item.email,
      role: item.role || "member",
      password: item.rememberPassword && typeof item.password === "string" ? item.password : "",
      rememberPassword: Boolean(item.rememberPassword && item.password)
    }))
    .slice(0, 5);
}

function initials(name) {
  return String(name || "U")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}

(async function boot() {
  if (!state.token) return renderAuth();
  try {
    await loadData();
    if (state.user) {
      updateRememberedUser(state.user, state.lastPassword, state.rememberPassword);
    }
    renderApp();
  } catch {
    clearSession();
    renderAuth();
  }
})();
