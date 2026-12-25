const $ = id => document.getElementById(id);

// Supabase connection (URL and public key are in config.js)
const sb = window.supabase.createClient(
  window.SUPABASE_URL,
  window.SUPABASE_ANON_KEY
);

let members = [];
let staff = [];
let plans = [];
let settings = { gymName: "7DaysFitness" };

let currentForm = "";
let editingId = null;

const pageInfo = {
  overview: ["Overview", "Your gym at a glance."],
  members: ["Members", "Manage your gym members."],
  staff: ["Staff", "Manage your trainers and team."],
  memberships: ["Memberships", "Manage membership plans."],
  settings: ["Settings", "Manage your gym information."]
};

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  })[ch]);
}

function money(value) {
  return "₹" + Number(value || 0).toLocaleString("en-IN");
}

function showError(message) {
  alert(message);
  console.error(message);
}

// ---------- Converting between app names and database names ----------

function memberFromDb(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email || "",
    plan: row.plan || "",
    joinDate: row.join_date || "",
    expiryDate: row.expiry_date || "",
    status: row.status || "Active"
  };
}

function memberToDb(values) {
  return {
    name: values.name,
    phone: values.phone,
    email: values.email || null,
    plan: values.plan || null,
    join_date: values.joinDate || null,
    expiry_date: values.expiryDate || null,
    status: values.status || "Active"
  };
}

function staffFromDb(row) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email || "",
    role: row.role || "Staff",
    salary: row.salary ?? ""
  };
}

function staffToDb(values) {
  return {
    name: values.name,
    phone: values.phone,
    email: values.email || null,
    role: values.role || null,
    salary: values.salary === "" || values.salary == null ? null : Number(values.salary)
  };
}

function planFromDb(row) {
  return {
    id: row.id,
    name: row.name,
    price: Number(row.price || 0),
    duration: row.duration || 30
  };
}

function planToDb(values) {
  return {
    name: values.name,
    price: Number(values.price || 0),
    duration: Number(values.duration || 30)
  };
}

// ---------- Loading and saving data ----------

async function loadAll() {
  const [m, s, p, g] = await Promise.all([
    sb.from("members").select("*").order("created_at", { ascending: true }),
    sb.from("staff").select("*").order("created_at", { ascending: true }),
    sb.from("plans").select("*").order("created_at", { ascending: true }),
    sb.from("settings").select("*").eq("id", 1).maybeSingle()
  ]);

  const failed = [m, s, p, g].find(result => result.error);
  if (failed) {
    showError("Could not load data: " + failed.error.message);
    return;
  }

  members = m.data.map(memberFromDb);
  staff = s.data.map(staffFromDb);
  plans = p.data.map(planFromDb);
  settings.gymName = g.data?.gym_name || "7DaysFitness";

  $("gymNameInput").value = settings.gymName;
  document.querySelector(".brand strong").textContent = settings.gymName;
  render();
}

function showPage(page) {
  const target = $(page + "Page");
  if (!target) return;

  document.querySelectorAll(".page").forEach(section => {
    section.classList.add("hidden");
  });

  target.classList.remove("hidden");

  document.querySelectorAll(".nav-btn[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  $("breadcrumb").textContent = page.toUpperCase();
  $("pageTitle").textContent = pageInfo[page][0];

  render();
}

function openModal(title, html) {
  $("modalTitle").textContent = title;
  $("modalBody").innerHTML = html;
  $("modal").classList.remove("hidden");
}

function closeModal() {
  $("modal").classList.add("hidden");
  $("modalBody").innerHTML = "";
  currentForm = "";
  editingId = null;
}

function field(label, name, value = "", type = "text", required = true) {
  return `
    <label class="form-field">
      <span>${escapeHTML(label)}</span>
      <input name="${escapeHTML(name)}"
        type="${escapeHTML(type)}"
        value="${escapeHTML(value)}"
        ${required ? "required" : ""}
        ${type === "number" ? 'min="0"' : ""}>
    </label>`;
}

function selectField(label, name, options, selected) {
  return `
    <label class="form-field">
      <span>${escapeHTML(label)}</span>
      <select name="${escapeHTML(name)}" required>
        ${options.map(option => `
          <option value="${escapeHTML(option.value)}"
            ${String(option.value) === String(selected) ? "selected" : ""}>
            ${escapeHTML(option.label)}
          </option>
        `).join("")}
      </select>
    </label>`;
}

function openForm(type, record = null) {
  currentForm = type;
  editingId = record ? record.id : null;

  let title = "";
  let html = "";

  if (type === "staff") {
    title = record ? "Edit Staff Member" : "Add Staff Member";

    html = `
      <form id="recordForm" class="form-grid">
        ${field("Full name", "name", record?.name || "")}
        ${field("Phone number", "phone", record?.phone || "", "tel")}
        ${field("Email address", "email", record?.email || "", "email", false)}
        ${selectField("Role", "role", [
          {value:"Trainer",label:"Trainer"},
          {value:"Senior Trainer",label:"Senior Trainer"},
          {value:"Reception",label:"Reception"},
          {value:"Manager",label:"Manager"},
          {value:"Cleaning Staff",label:"Cleaning Staff"},
          {value:"Other",label:"Other"}
        ], record?.role || "Trainer")}
        ${field("Monthly salary (₹)", "salary", record?.salary ?? "", "number", false)}
        <div class="form-actions">
          <button type="button" class="btn" data-close-modal>Cancel</button>
          <button type="submit" class="btn btn-primary">
            ${record ? "Save Changes" : "Add Staff"}
          </button>
        </div>
      </form>`;
  }

  if (type === "member") {
    title = record ? "Edit Member" : "Add Member";

    const planOptions = plans.length
      ? plans.map(plan => ({value:plan.name,label:plan.name + " — " + money(plan.price)}))
      : [{value:"Standard",label:"Standard"}];

    html = `
      <form id="recordForm" class="form-grid">
        ${field("Full name", "name", record?.name || "")}
        ${field("Phone number", "phone", record?.phone || "", "tel")}
        ${field("Email address", "email", record?.email || "", "email", false)}
        ${selectField("Membership plan", "plan", planOptions, record?.plan || planOptions[0].value)}
        ${field("Join date", "joinDate", record?.joinDate || new Date().toISOString().slice(0,10), "date")}
        ${field("Expiry date", "expiryDate", record?.expiryDate || "", "date", false)}
        ${selectField("Status", "status", [
          {value:"Active",label:"Active"},
          {value:"Inactive",label:"Inactive"}
        ], record?.status || "Active")}
        <div class="form-actions">
          <button type="button" class="btn" data-close-modal>Cancel</button>
          <button type="submit" class="btn btn-primary">
            ${record ? "Save Changes" : "Add Member"}
          </button>
        </div>
      </form>`;
  }

  if (type === "plan") {
    title = record ? "Edit Membership Plan" : "Add Membership Plan";

    html = `
      <form id="recordForm" class="form-grid">
        ${field("Plan name", "name", record?.name || "")}
        ${field("Price (₹)", "price", record?.price ?? "", "number")}
        ${field("Duration (days)", "duration", record?.duration ?? 30, "number")}
        <div class="form-actions">
          <button type="button" class="btn" data-close-modal>Cancel</button>
          <button type="submit" class="btn btn-primary">
            ${record ? "Save Changes" : "Add Plan"}
          </button>
        </div>
      </form>`;
  }

  openModal(title, html);

  $("recordForm").addEventListener("submit", saveForm);
}

async function saveForm(event) {
  event.preventDefault();
  const submitButton = event.target.querySelector('button[type="submit"]');
  submitButton.disabled = true;

  const values = Object.fromEntries(new FormData(event.target).entries());

  const config = {
    staff: { table: "staff", list: () => staff, toDb: staffToDb, fromDb: staffFromDb },
    member: { table: "members", list: () => members, toDb: memberToDb, fromDb: memberFromDb },
    plan: { table: "plans", list: () => plans, toDb: planToDb, fromDb: planFromDb }
  }[currentForm];

  if (!config) return;

  const payload = config.toDb(values);
  const query = editingId
    ? sb.from(config.table).update(payload).eq("id", editingId).select().single()
    : sb.from(config.table).insert(payload).select().single();

  const { data, error } = await query;
  submitButton.disabled = false;

  if (error) {
    showError("Could not save: " + error.message);
    return;
  }

  // Refresh the list from the server so the screen matches the database
  await loadAll();
  closeModal();
}

async function deleteRecord(type, id, name) {
  if (!confirm("Delete " + (name || "this record") + "?")) return;

  const table = type === "staff" ? "staff" : type === "member" ? "members" : "plans";
  const { error } = await sb.from(table).delete().eq("id", id);

  if (error) {
    showError("Could not delete: " + error.message);
    return;
  }

  await loadAll();
}

// ---------- Drawing the screens ----------

function renderMembers() {
  const query = ($("memberSearch")?.value || "").toLowerCase();

  const filtered = members.filter(member =>
    [member.name, member.phone, member.email, member.plan]
      .some(value => String(value || "").toLowerCase().includes(query))
  );

  $("membersTableBody").innerHTML = filtered.length
    ? filtered.map(member => `
      <tr>
        <td>${escapeHTML(member.name)}</td>
        <td>${escapeHTML(member.phone)}</td>
        <td>${escapeHTML(member.plan || "—")}</td>
        <td>${escapeHTML(member.joinDate || "—")}</td>
        <td><span class="status ${member.status === "Inactive" ? "inactive" : ""}">
          ${escapeHTML(member.status || "Active")}
        </span></td>
        <td>
          <button class="btn btn-small" data-edit="member" data-id="${escapeHTML(member.id)}">Edit</button>
          <button class="btn btn-small btn-danger" data-delete="member" data-id="${escapeHTML(member.id)}">Delete</button>
        </td>
      </tr>`).join("")
    : `<tr><td colspan="6" class="empty-state">No members found. Tap + Add Member to get started.</td></tr>`;

  $("memberCount").textContent = members.length;
}

function renderStaff() {
  const query = ($("staffSearch")?.value || "").toLowerCase();

  const filtered = staff.filter(person =>
    [person.name, person.phone, person.email, person.role]
      .some(value => String(value || "").toLowerCase().includes(query))
  );

  $("staffTableBody").innerHTML = filtered.length
    ? filtered.map(person => `
      <tr>
        <td>${escapeHTML(person.name)}</td>
        <td>${escapeHTML(person.phone)}</td>
        <td>${escapeHTML(person.email || "—")}</td>
        <td>${escapeHTML(person.role || "Staff")}</td>
        <td>
          <button class="btn btn-small" data-edit="staff" data-id="${escapeHTML(person.id)}">Edit</button>
          <button class="btn btn-small btn-danger" data-delete="staff" data-id="${escapeHTML(person.id)}">Delete</button>
        </td>
      </tr>`).join("")
    : `<tr><td colspan="5" class="empty-state">No staff members yet. Tap + Add Staff to add your team.</td></tr>`;

  $("staffCount").textContent = staff.length;
}

function renderPlans() {
  $("plansTableBody").innerHTML = plans.length
    ? plans.map(plan => `
      <tr>
        <td>${escapeHTML(plan.name)}</td>
        <td>${money(plan.price)}</td>
        <td>${escapeHTML(plan.duration)} days</td>
        <td>
          <button class="btn btn-small" data-edit="plan" data-id="${escapeHTML(plan.id)}">Edit</button>
          <button class="btn btn-small btn-danger" data-delete="plan" data-id="${escapeHTML(plan.id)}">Delete</button>
        </td>
      </tr>`).join("")
    : `<tr><td colspan="4" class="empty-state">No plans yet. Tap + Add Plan to create one.</td></tr>`;

  $("planCount").textContent = plans.length + (plans.length === 1 ? " plan" : " plans");
}

function renderOverview() {
  $("overviewMembers").textContent = members.length;
  $("overviewActive").textContent = members.filter(m => m.status === "Active").length;
  $("overviewStaff").textContent = staff.length;

  const value = members
    .filter(member => member.status === "Active")
    .reduce((sum, member) => {
      const plan = plans.find(item => item.name === member.plan);
      return sum + Number(plan?.price || 0);
    }, 0);

  $("overviewRevenue").textContent = money(value);

  const recent = members.slice(-5).reverse();

  $("recentMembersBody").innerHTML = recent.length
    ? recent.map(member => `
      <tr>
        <td>${escapeHTML(member.name)}</td>
        <td>${escapeHTML(member.phone)}</td>
        <td>${escapeHTML(member.plan || "—")}</td>
        <td><span class="status ${member.status === "Inactive" ? "inactive" : ""}">
          ${escapeHTML(member.status || "Active")}
        </span></td>
      </tr>`).join("")
    : `<tr><td colspan="4" class="empty-state">Your latest members will appear here.</td></tr>`;
}

function render() {
  renderMembers();
  renderStaff();
  renderPlans();
  renderOverview();
}

// ---------- Clicks and buttons ----------

document.addEventListener("click", event => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) {
    showPage(pageButton.dataset.page);
    return;
  }

  const formButton = event.target.closest("[data-open-form]");
  if (formButton) {
    openForm(formButton.dataset.openForm);
    return;
  }

  if (event.target.closest("#addStaffBtn")) {
    openForm("staff");
    return;
  }

  if (event.target.closest("#modalClose") ||
      event.target.closest("[data-close-modal]")) {
    closeModal();
    return;
  }

  if (event.target.id === "modal") {
    closeModal();
    return;
  }

  const editButton = event.target.closest("[data-edit]");
  if (editButton) {
    const type = editButton.dataset.edit;
    const id = editButton.dataset.id;
    const collection = type === "staff" ? staff : type === "member" ? members : plans;
    const record = collection.find(item => item.id === id);
    if (record) openForm(type, record);
    return;
  }

  const deleteButton = event.target.closest("[data-delete]");
  if (deleteButton) {
    const type = deleteButton.dataset.delete;
    const id = deleteButton.dataset.id;
    const collection = type === "staff" ? staff : type === "member" ? members : plans;
    const record = collection.find(item => item.id === id);
    deleteRecord(type, id, record?.name);
  }
});

$("memberSearch").addEventListener("input", renderMembers);
$("staffSearch").addEventListener("input", renderStaff);
$("modalClose").addEventListener("click", closeModal);

$("settingsForm").addEventListener("submit", async event => {
  event.preventDefault();
  const gymName = $("gymNameInput").value.trim() || "7DaysFitness";

  const { error } = await sb
    .from("settings")
    .upsert({ id: 1, gym_name: gymName });

  if (error) {
    showError("Could not save settings: " + error.message);
    return;
  }

  settings.gymName = gymName;
  document.querySelector(".brand strong").textContent = gymName;
  alert("Gym settings saved.");
});

// ---------- Sign in and sign out ----------

function showSignedIn(isSignedIn) {
  $("loginScreen").classList.toggle("hidden", isSignedIn);
  $("appShell").classList.toggle("hidden", !isSignedIn);
}

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  const { email, password } = Object.fromEntries(new FormData(event.target).entries());

  $("loginBtn").disabled = true;
  $("loginError").classList.add("hidden");

  const { error } = await sb.auth.signInWithPassword({ email, password });

  $("loginBtn").disabled = false;

  if (error) {
    $("loginError").textContent = "Sign-in failed. Check the email and password.";
    $("loginError").classList.remove("hidden");
  }
});

$("signOutBtn").addEventListener("click", async () => {
  await sb.auth.signOut();
});

sb.auth.onAuthStateChange(async (_event, session) => {
  showSignedIn(Boolean(session));
  if (session) await loadAll();
});

sb.auth.getSession();
