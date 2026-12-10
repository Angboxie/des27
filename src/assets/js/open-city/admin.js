// OPEN CITY organisers' dashboard. The database only answers these calls for
// email addresses listed in the oc_admins table; everyone else gets an error.

(() => {
  const { app, configured, sb, content, esc, categoryLabel, money, date, statusPill, STATUS, rpc, sendMail, downloadCsv } = window.OC;
  if (!app) return;

  let data = null;
  let tab = "overview";
  let filter = "";
  let paidFilter = "all";   // Participants tab: all / paid / unpaid
  let notice = null;

  const TABS = [["overview", "Overview"], ["participants", "Participants"], ["teams", "Teams"], ["payments", "Payments"], ["submissions", "Submissions"], ["email", "Email"], ["content", "Brief & settings"]];
  const count = (list, test) => list.filter(test).length;
  const matches = (...values) => !filter || values.join(" ").toLowerCase().includes(filter.toLowerCase());
  // how a participant takes part; being in a real team counts as "team"
  const PATH_LABELS = { solo: "Individual", team: "Has a team", looking: "Looking for teammates" };
  const pathOf = (p) => (p.team && !p.team.solo ? "team" : p.path);
  const yesNo = (ok, yes, no) => `<span class="oc-tick ${ok ? "is-ok" : ""}">${esc(ok ? yes : no)}</span>`;

  // "Waiting on payment" opens a Gmail draft to whoever in the entry hasn't paid yet.
  // /mail/u/<address>/ opens it in the DES account (followUpGmail in _data/opencity.json) when
  // that account is signed in to the browser; if it isn't, Gmail falls back to the default account.
  const DES_EMAIL = window.OC.config.followUpGmail || "";
  function gmailDraft(to, subject, body) {
    const query = new URLSearchParams({ view: "cm", fs: "1", to: to.join(","), su: subject, body });
    const account = DES_EMAIL ? "u/" + DES_EMAIL.replace(/[^a-z0-9@._+-]/gi, "") + "/" : "";
    return "https://mail.google.com/mail/" + account + "?" + query.toString();
  }
  // "Olivia", "Olivia and James", "Olivia, James and Sam"
  const joinNames = (names) => (names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1]);
  function paymentEmail(team, people) {
    const first = (name) => String(name || "").trim().split(/\s+/)[0] || "there";
    // someone entering alone: the date they registered; a team: the date it was set up
    const registered = team.solo && (data.participants.find((p) => people[0] && p.email === people[0].email) || {}).registered_at;
    const when = team.solo
      ? `You registered for OPEN CITY on ${date(registered || team.created_at)}`
      : `Your OPEN CITY team "${team.name}" (Team ID ${team.code}) was set up on ${date(team.created_at)}`;
    const price = data.settings && data.settings.price_cents ? `Each entry is ${money(data.settings.price_cents)}. ` : "";
    return [
      `Hi ${joinNames(people.map((m) => first(m.name)))},`,
      "",
      `${when}, but we haven't received payment for ${people.length > 1 ? "your entries" : "your entry"} yet, so ${team.solo ? "it" : "the team"} can't be approved.`,
      "",
      `${price}You can pay here:`,
      window.OC.link("portal"),
      "",
      "If you've already paid or have any questions, just reply to this email.",
      "",
      "Thanks,",
      "DES OPEN CITY team",
    ].join("\n");
  }
  function teamStatus(team, fallback) {
    if (team.status !== "pending_payment") return statusPill(team.status);
    const full = data.teams.find((t) => t.code === team.code) || team;
    const unpaid = (full.members || []).filter((m) => !m.paid && m.email);
    const people = unpaid.length ? unpaid : [fallback].filter((m) => m && m.email);
    const to = people.map((m) => m.email);
    return `<a class="oc-pill-link" href="${esc(gmailDraft(to, "DES OPEN CITY 2027: follow up on payment", paymentEmail(full, people)))}" target="_blank" rel="noopener"
      title="Email ${esc(to.join(", "))} in Gmail">${statusPill(team.status)}</a>`;
  }

  /* ---------- Tabs ---------- */

  function overview() {
    const { participants, teams, payments, unregistered, emails } = data;
    const live = teams.filter((t) => !["cancelled", "rejected"].includes(t.status));
    const validEntries = payments.flatMap((p) => p.entries).filter((e) => e.status === "valid");
    const tally = (items, key) => {
      const totals = {};
      items.forEach((item) => { totals[key(item)] = (totals[key(item)] || 0) + 1; });
      return Object.entries(totals).sort((a, b) => b[1] - a[1]);
    };
    const stat = (label, value, note) => `<div class="oc-stat"><strong>${esc(value)}</strong><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ""}</div>`;
    const table = (title, rows) => `
      <div class="oc-card"><h3>${esc(title)}</h3>
        <table class="oc-table"><tbody>${rows.map(([label, n]) => `<tr><td>${esc(label)}</td><td class="oc-num">${n}</td></tr>`).join("") || `<tr><td>Nothing yet</td><td></td></tr>`}</tbody></table>
      </div>`;

    return `
      <div class="oc-stats">
        ${stat("Paid participants", count(participants, (p) => p.paid), `${validEntries.length} valid entries sold`)}
        ${stat("Registrations complete", participants.length)}
        ${stat("Approved entries", count(live, (t) => t.status === "approved"))}
        ${stat("Waiting on something", count(live, (t) => t.status !== "approved"))}
        ${stat("Individual entries", count(live, (t) => t.solo))}
        ${stat("Teams of 2", count(live, (t) => !t.solo && t.size === 2))}
        ${stat("Teams of 3", count(live, (t) => !t.solo && t.size === 3))}
        ${stat("Looking for teammates", count(participants, (p) => !p.team && p.path === "looking"))}
      </div>
      <div class="oc-columns">
        ${table("Teams by status", tally(live, (t) => (STATUS[t.status] || [t.status])[0]))}
        ${table("Registrations by category", tally(participants, (p) => categoryLabel(p.category)))}
        ${table("Registrations by institution", tally(participants, (p) => p.institution))}
      </div>
      <div class="oc-card">
        <h3>Needs chasing</h3>
        <ul class="oc-plain">
          <li><strong>${unregistered.length}</strong> paid but haven't filled in the registration form${unregistered.length ? ": " + esc(unregistered.map((u) => u.email).join(", ")) : ""}</li>
          <li><strong>${count(participants, (p) => !p.paid)}</strong> registered without a paid entry</li>
          <li><strong>${count(participants, (p) => !p.team)}</strong> registered but not in any entry yet</li>
          <li><strong>${count(live, (t) => t.status === "pending_review")}</strong> teams held for review</li>
        </ul>
        <div class="oc-actions">
          <button class="oc-btn" type="button" data-action="reminders">Email reminders to everyone incomplete</button>
          <span class="oc-hint">Emails: ${emails.sent} sent, ${emails.waiting} waiting, ${emails.failed} failed.</span>
        </div>
      </div>`;
  }

  function participants() {
    const byPaid = { all: () => true, paid: (p) => p.paid, unpaid: (p) => !p.paid };
    const rows = data.participants
      .filter(byPaid[paidFilter])
      .filter((p) => matches(p.name, p.email, p.institution, p.discord, p.team && p.team.name, p.team && p.team.code));
    const paidButton = (id, label) => `<button type="button" data-paid-filter="${id}" aria-pressed="${paidFilter === id}">${esc(label)} <span>${count(data.participants, byPaid[id])}</span></button>`;
    return `
      <div class="oc-toolbar">
        <input type="search" placeholder="Search name, email, university, team" value="${esc(filter)}" data-filter aria-label="Search participants">
        <div class="oc-segmented" role="group" aria-label="Filter by payment">
          ${paidButton("all", "All")}${paidButton("paid", "Paid")}${paidButton("unpaid", "Not paid")}
        </div>
        <button class="oc-btn oc-btn--line" type="button" data-action="csv-participants">Download CSV</button>
      </div>
      <div class="oc-scroll"><table class="oc-table">
        <thead><tr><th>Name</th><th>Institution</th><th>Category</th><th>Discord</th><th>Payment</th><th>Entry</th><th>Registered</th><th><span class="visually-hidden">Actions</span></th></tr></thead>
        <tbody>${rows.map((p) => `<tr data-participant="${esc(p.user_id)}">
          <td><strong>${esc(p.name)}</strong><small>${esc(p.email)}${p.phone ? " &middot; " + esc(p.phone) : ""}</small></td>
          <td>${esc(p.institution)}</td>
          <td>${esc(categoryLabel(p.category))}</td>
          <td>${esc(p.discord)}</td>
          <td>${yesNo(p.paid, "Paid", "Not paid")}</td>
          <td>${p.team ? `${esc(p.team.solo ? "Individual" : p.team.name)} <small><code>${esc(p.team.code)}</code></small> ${teamStatus(p.team, p)}` : `<span class="oc-tick">${p.path === "looking" ? "Looking for teammates" : "No team yet"}</span>`}
            <label class="oc-pathpick"><span>Taking part</span>
              <select data-change-path data-name="${esc(p.name)}" data-was="${esc(pathOf(p))}" aria-label="How ${esc(p.name)} takes part">
                ${Object.entries(PATH_LABELS).map(([id, label]) => `<option value="${id}"${pathOf(p) === id ? " selected" : ""}>${esc(label)}</option>`).join("")}
              </select>
            </label></td>
          <td>${esc(date(p.registered_at))}</td>
          <td><button class="oc-link" type="button" data-action="remove-participant" data-name="${esc(p.name)}" data-team="${esc(p.team && !p.team.solo ? p.team.name : "")}">Remove</button><div class="oc-alert" data-alert hidden></div></td>
        </tr>`).join("") || `<tr><td colspan="8">No one matches.</td></tr>`}</tbody>
      </table></div>`;
  }

  function teams() {
    const rows = data.teams.filter((t) => matches(t.name, t.code, t.status, t.members.map((m) => m.name + " " + m.email).join(" ")));
    const closedCount = count(data.teams, (t) => ["cancelled", "rejected"].includes(t.status));
    return `
      <div class="oc-toolbar">
        <input type="search" placeholder="Search team, Team ID, member" value="${esc(filter)}" data-filter aria-label="Search teams">
        <button class="oc-btn oc-btn--line" type="button" data-action="csv-teams">Download CSV</button>
        ${closedCount ? `<button class="oc-btn oc-btn--line" type="button" data-action="delete-closed-teams">Delete all ${closedCount} cancelled / rejected</button>` : ""}
      </div>
      <div class="oc-alert" data-alert hidden></div>
      ${rows.map((t) => {
        const closed = ["cancelled", "rejected"].includes(t.status);
        return `
        <div class="oc-card oc-team" data-team="${esc(t.id)}">
          <div class="oc-card__head">
            <h3>${esc(t.name)} <small><code>${esc(t.code)}</code> &middot; ${esc(categoryLabel(t.category))} &middot; ${t.solo ? "individual" : "team of " + t.size}</small></h3>
            ${statusPill(t.status)}
          </div>
          ${t.review_reason ? `<p class="oc-alert" data-tone="hold">${esc(t.review_reason)}</p>` : ""}
          ${t.admin_note ? `<p class="oc-hint">Note: ${esc(t.admin_note)}</p>` : ""}
          <ul class="oc-list oc-members">${t.members.map((m) => `<li>
            <span><strong>${esc(m.name)}</strong><small>${esc(m.email)}${m.role === "leader" ? " &middot; leader" : ""}</small></span>
            <span class="oc-ticks">${yesNo(m.state === "accepted", "Confirmed", "Invited")}${yesNo(m.registered, "Registered", "Not registered")}${yesNo(m.paid, "Paid", "Not paid")}</span>
            ${m.role !== "leader" && !closed ? `<button class="oc-link" type="button" data-action="remove-member" data-id="${esc(m.id)}" data-name="${esc(m.name)}">Remove</button>` : ""}
          </li>`).join("")}</ul>
          ${closed ? `
            <div class="oc-actions">
              <button class="oc-btn oc-btn--line" type="button" data-action="delete-team" data-name="${esc(t.name)}">Delete team</button>
            </div>
            <div class="oc-alert" data-alert hidden></div>` : `
            <div class="oc-actions">
              ${t.status === "pending_review"
                ? `<button class="oc-btn" type="button" data-action="team" data-do="recheck">Clear hold and re-check</button>`
                : `<button class="oc-btn oc-btn--line" type="button" data-action="team" data-do="recheck">Re-check</button>
                   <button class="oc-btn oc-btn--line" type="button" data-action="team" data-do="hold">Hold for review</button>`}
              <button class="oc-btn oc-btn--line" type="button" data-action="team" data-do="reject">Reject</button>
              <button class="oc-btn oc-btn--line" type="button" data-action="team" data-do="cancel">Cancel</button>
              ${!t.solo && t.members.length < 3 ? `<button class="oc-btn oc-btn--line" type="button" data-action="add-member">Add member</button>` : ""}
            </div>
            <div class="oc-alert" data-alert hidden></div>`}
        </div>`;
      }).join("") || `<p class="oc-card">No teams match.</p>`}`;
  }

  function payments() {
    const rows = data.payments.filter((p) => matches(p.purchaser, p.reference, p.status, p.entries.map((e) => (e.holder || "") + " " + (e.holder_email || "") + " " + (e.assigned_email || "")).join(" ")));
    const tone = { paid: "ok", refunded: "bad", partially_refunded: "hold", disputed: "hold" };
    return `
      <div class="oc-toolbar">
        <input type="search" placeholder="Search buyer, holder, reference" value="${esc(filter)}" data-filter aria-label="Search payments">
      </div>
      <form class="oc-card oc-inline" data-form="grant">
        <label class="oc-field"><span>Grant an entry without Stripe (e.g. sponsored place)</span><input type="email" name="email" required placeholder="their email address"></label>
        <label class="oc-field"><span>Reason (kept on record)</span><input name="note" required maxlength="200"></label>
        <button class="oc-btn oc-btn--line" type="submit">Grant entry</button>
        <div class="oc-alert" data-alert hidden></div>
      </form>
      <div class="oc-scroll"><table class="oc-table">
        <thead><tr><th>Paid by</th><th>Amount</th><th>Status</th><th>Entries and who each one covers</th><th>Date</th></tr></thead>
        <tbody>${rows.map((p) => `<tr>
          <td><strong>${esc(p.purchaser)}</strong><small>${esc(p.provider === "manual" ? "Granted by DES: " + (p.note || "") : p.reference || "")}</small></td>
          <td class="oc-num">${esc(money(p.amount_cents))}${p.refunded_cents ? `<small>refunded ${esc(money(p.refunded_cents))}</small>` : ""}<small>${p.quantity} &times;</small></td>
          <td><span class="oc-pill oc-pill--${tone[p.status] || "wait"}">${esc(p.status.replace("_", " "))}</span></td>
          <td><ul class="oc-plain">${p.entries.map((e) => `<li>
              ${e.status === "void" ? `<s>${esc(e.holder || e.holder_email || e.assigned_email || "unassigned")}</s> <span class="oc-tick">void</span>`
                : e.holder_email ? `${esc(e.holder || "Not registered yet")} <small>${esc(e.holder_email)}</small>`
                : e.assigned_email ? `<span class="oc-tick">set aside for ${esc(e.assigned_email)}</span>`
                : `<span class="oc-tick">not assigned to anyone yet</span>`}
              ${e.status === "valid" ? `<button class="oc-link" type="button" data-action="void-entry" data-id="${esc(e.id)}">Void</button>` : ""}
            </li>`).join("")}</ul></td>
          <td>${esc(date(p.created_at))}</td>
        </tr>`).join("") || `<tr><td colspan="5">No payments yet.</td></tr>`}</tbody>
      </table></div>`;
  }

  function submissions() {
    const rows = data.submissions.filter((s) => matches(s.anon_code, s.team, s.team_code, s.category));
    return `
      <p class="oc-card oc-alert" data-tone="hold">Confidential. This table links anonymous codes to teams. Give judges the judging sheet instead: it has the code, category and work only.</p>
      <div class="oc-toolbar">
        <input type="search" placeholder="Search code or team" value="${esc(filter)}" data-filter aria-label="Search submissions">
        <button class="oc-btn" type="button" data-action="csv-judging">Download judging sheet (anonymous)</button>
        <button class="oc-btn oc-btn--line" type="button" data-action="csv-key">Download code key (confidential)</button>
      </div>
      <div class="oc-scroll"><table class="oc-table">
        <thead><tr><th>Anonymous code</th><th>Category</th><th>Team</th><th>Entry status</th><th>Submission</th></tr></thead>
        <tbody>${rows.map((s) => `<tr>
          <td><code>${esc(s.anon_code)}</code></td>
          <td>${esc(categoryLabel(s.category))}</td>
          <td>${esc(s.team)} <small><code>${esc(s.team_code)}</code></small></td>
          <td>${statusPill(s.status)}</td>
          <td>${/^https:\/\//.test(s.link || "") ? `<a href="${esc(s.link)}" target="_blank" rel="noopener">Open</a> <small>${esc(date(s.submitted_at))}${s.notes ? " &middot; " + esc(s.notes) : ""}</small>` : `<span class="oc-tick">Not lodged</span>`}</td>
        </tr>`).join("") || `<tr><td colspan="5">Codes are issued when an entry is approved.</td></tr>`}</tbody>
      </table></div>`;
  }

  function contentTab() {
    const s = data.settings;
    const toggle = (key, label, help) => `
      <label class="oc-check"><input type="checkbox" data-setting="${key}" ${s[key] === true ? "checked" : ""}><span><strong>${esc(label)}</strong><small>${esc(help)}</small></span></label>`;
    const KINDS = [["brief", "Brief"], ["challenge", "Category challenge"], ["rules", "Rules and guidelines"], ["submission", "Submission requirements"], ["resource", "Resource"]];
    const resourceForm = (r) => `
      <form class="oc-card oc-resource" data-form="resource" data-id="${esc(r.id || "")}">
        <div class="oc-grid">
          <label class="oc-field"><span>Title</span><input name="title" required value="${esc(r.title)}"></label>
          <label class="oc-field"><span>Type</span><select name="kind">${KINDS.map(([id, label]) => `<option value="${id}"${id === (r.kind || "resource") ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></label>
          <label class="oc-field"><span>Category</span><select name="category"><option value="">All categories</option>${(content.categories || []).map((c) => `<option value="${esc(c.id)}"${c.id === r.category ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</select></label>
          <label class="oc-field"><span>Order</span><input name="sort" type="number" value="${esc(r.sort == null ? 50 : r.sort)}"></label>
        </div>
        <label class="oc-field"><span>Text (leave a blank line between paragraphs)</span><textarea name="body" rows="5">${esc(r.body)}</textarea></label>
        <label class="oc-field"><span>Link, e.g. a PDF <em>(optional, https://)</em></span><input name="url" type="url" value="${esc(r.url)}"></label>
        <label class="oc-check"><input type="checkbox" name="published" ${r.published === false ? "" : "checked"}><span>Visible to paid participants</span></label>
        <div class="oc-alert" data-alert hidden></div>
        <div class="oc-actions">
          <button class="oc-btn" type="submit">${r.id ? "Save" : "Add"}</button>
          ${r.id ? `<button class="oc-link" type="button" data-action="delete-resource" data-id="${esc(r.id)}">Delete</button>` : ""}
        </div>
      </form>`;

    return `
      <div class="oc-card" data-settings>
        <h3>Switches</h3>
        ${toggle("registration_open", "Registration is open", "People can register and pay.")}
        ${toggle("team_changes_open", "Team changes are open", "Participants can create, join, leave and change teams. Turn off at the team deadline.")}
        ${toggle("submissions_open", "Submissions are open", "Leaders of approved entries can lodge their submission link.")}
        <form class="oc-inline" data-form="settings">
          <label class="oc-field"><span>Price per entry (AUD)</span><input name="price" type="number" min="1" step="0.5" required value="${esc(Number(s.price_cents) / 100)}"></label>
          <label class="oc-field"><span>Discord invitation link</span><input name="discord_invite" type="url" placeholder="https://discord.gg/..." value="${esc(s.discord_invite)}"></label>
          <label class="oc-field"><span>Team-finder forum link</span><input name="team_finder_url" type="url" placeholder="https://discord.com/channels/..." value="${esc(s.team_finder_url)}"></label>
          <button class="oc-btn oc-btn--line" type="submit">Save</button>
        </form>
        <div class="oc-alert" data-alert hidden></div>
        <p class="oc-hint">Organisers with access: ${esc(data.admins.join(", "))}. Add or remove organisers in Supabase (table oc_admins).</p>
      </div>
      <h3 class="oc-subhead">Paid-only material</h3>
      <p class="oc-hint">Only participants with a verified payment can read these. They are never part of the public website.</p>
      ${data.resources.map(resourceForm).join("")}
      <h3 class="oc-subhead">Add something</h3>
      ${resourceForm({})}`;
  }

  /* ---------- Email tab: write to everyone, or to one group ---------- */

  const AUDIENCES = [
    ["all", "Everyone registered"],
    ["paid", "Paid entrants"],
    ["unpaid", "Registered but not paid"],
    ["confirmed", "Confirmed entries"],
    ["unconfirmed", "Not confirmed yet"],
    ["leaders", "Team leaders"],
    ["solo", "Individual entrants"],
    ["looking", "Looking for teammates"],
  ];
  const audienceLabel = (id, category) =>
    ((AUDIENCES.find(([key]) => key === id) || [])[1] || id) + (category ? ", " + categoryLabel(category) : "");

  // what the organiser is writing; kept here so it survives the page being redrawn
  let draft = { audience: "paid", category: "", subject: "", body: "" };
  let group = null;     // who the chosen group is: { key, count, recipients } once loaded
  let sentLog = null;   // earlier emails

  const groupKey = () => draft.audience + "|" + draft.category;

  async function loadGroup() {
    const key = groupKey();
    group = { key, loading: true };
    try {
      const found = await rpc("oc_admin_broadcast_preview", { p_audience: draft.audience, p_category: draft.category || null });
      if (key === groupKey()) group = { key, ...found };
    } catch (error) {
      if (key === groupKey()) group = { key, error: error.message };
    }
    if (tab === "email") render();
  }

  async function loadSentLog() {
    sentLog = [];
    try { sentLog = await rpc("oc_admin_broadcasts"); } catch (error) { /* shown through the group error */ }
    if (tab === "email") render();
  }

  function emailTab() {
    if (!group || group.key !== groupKey()) loadGroup();
    if (!sentLog) loadSentLog();
    const ready = group && group.key === groupKey() && !group.loading && !group.error;
    const n = ready ? group.count : null;
    const people = (count) => `${count} ${count === 1 ? "person" : "people"}`;
    const option = (list, value) => list.map(([id, label]) => `<option value="${esc(id)}"${id === value ? " selected" : ""}>${esc(label)}</option>`).join("");
    const { emails } = data;

    return `
      <form class="oc-card" data-form="broadcast">
        <div class="oc-card__head"><h2>Email participants</h2></div>
        <p class="oc-hint">Sends one email to each person in the group, from the DES address. Only people who have filled in the registration form can be emailed.</p>
        <div class="oc-grid">
          <label class="oc-field"><span>Send to</span>
            <select name="audience" data-draft="audience">${option(AUDIENCES, draft.audience)}</select>
          </label>
          <label class="oc-field"><span>Category</span>
            <select name="category" data-draft="category">${option([["", "All categories"], ...(content.categories || []).map((c) => [c.id, c.label])], draft.category)}</select>
          </label>
        </div>
        ${group && group.error ? `
          <p class="oc-alert" data-tone="bad">${esc(group.error)}</p>
          <p class="oc-hint">If this is the first time the Email tab is used, the database needs a one-off update: run <code>supabase/migrations/20261207000000_broadcast.sql</code> in Supabase's SQL editor, then press Refresh.</p>` : `
          <details class="oc-doc">
            <summary><span>${ready ? people(n) + " will get this email" : "Counting&hellip;"}</span><small>${esc(audienceLabel(draft.audience, draft.category))} &middot; show who</small></summary>
            ${ready && n ? `<ul class="oc-plain">${group.recipients.map((r) => `<li>${esc(r.name)} <small>${esc(r.email)}</small></li>`).join("")}</ul>` : `<p class="oc-hint">Nobody is in this group yet.</p>`}
          </details>`}
        <label class="oc-field"><span>Subject</span>
          <input name="subject" data-draft="subject" required maxlength="150" placeholder="OPEN CITY 2027: " value="${esc(draft.subject)}">
        </label>
        <label class="oc-field"><span>Message</span>
          <textarea name="body" data-draft="body" required rows="10" maxlength="8000" placeholder="Write the message here.">${esc(draft.body)}</textarea>
        </label>
        <p class="oc-hint">Each email opens with &ldquo;Dear (their name),&rdquo; and ends with a button to their OPEN CITY page, so leave both out. Leave a blank line between paragraphs. Links are sent as plain text: paste the full address.</p>
        <div class="oc-alert" data-alert hidden></div>
        <div class="oc-actions">
          <button class="oc-btn" type="submit" ${ready && n ? "" : "disabled"}>${ready && n ? "Send to " + people(n) : "Send"}</button>
          <button class="oc-btn oc-btn--line" type="button" data-action="broadcast-test" ${group && group.error ? "disabled" : ""}>Send a test to me first</button>
          <span class="oc-hint">Emails: ${emails.sent} sent, ${emails.waiting} waiting, ${emails.failed} failed.</span>
        </div>
      </form>
      <div class="oc-card">
        <h3>Sent before</h3>
        ${sentLog && sentLog.length ? `
          <div class="oc-scroll"><table class="oc-table">
            <thead><tr><th>Sent</th><th>Subject</th><th>To</th><th class="oc-num">People</th><th>By</th></tr></thead>
            <tbody>${sentLog.map((b) => `<tr>
              <td>${esc(date(b.created_at))}</td>
              <td><details><summary>${esc(b.subject)}</summary>${esc(b.body).replace(/\n/g, "<br>")}</details></td>
              <td>${esc(audienceLabel(b.audience, b.category))}</td>
              <td class="oc-num">${esc(b.recipients)}</td>
              <td>${esc(b.sent_by)}</td>
            </tr>`).join("")}</tbody>
          </table></div>` : `<p class="oc-hint">Nothing has been sent from here yet.</p>`}
      </div>`;
  }

  // A big send goes out in batches: keep nudging the mailer until the queue is empty or stops moving
  async function sendWaitingEmails() {
    for (let round = 0; round < 12 && data.emails.waiting; round++) {
      const before = data.emails.waiting;
      try { await sb.functions.invoke("oc-mail"); } catch (error) { break; }
      await load();
      if (data.emails.waiting >= before) break;
    }
    notice = data.emails.waiting
      ? [`${data.emails.waiting} emails are still waiting. They are retried automatically: press Refresh in a few minutes to check.`, "hold"]
      : data.emails.failed
        ? [`Sent. ${data.emails.failed} emails in total have failed for good (usually a mistyped address).`, "hold"]
        : ["All emails have been sent.", "ok"];
    render();
  }

  function sendBroadcast(scope, test) {
    const args = { p_audience: draft.audience, p_category: draft.category || null, p_subject: draft.subject, p_body: draft.body, p_test: test };
    return act(scope, async () => {
      const queued = await rpc("oc_admin_broadcast", args);
      if (test) return `Test sent to ${data.me}. Check how it reads, then send it to the group.`;
      draft = { ...draft, subject: "", body: "" };
      sentLog = null;
      setTimeout(sendWaitingEmails, 0);   // after the dashboard has reloaded
      return `Queued for ${queued} ${queued === 1 ? "person" : "people"}. Sending now: keep this page open.`;
    });
  }

  /* ---------- Drawing ---------- */

  function render() {
    const views = { overview, participants, teams, payments, submissions, email: emailTab, content: contentTab };
    app.innerHTML = `
      <div class="oc-bar">
        <span>Organiser: <strong>${esc(data.me)}</strong></span>
        <span><a class="oc-link" href="${esc(window.OC.link("portal"))}">My own entry</a> &middot; <button class="oc-link" type="button" data-action="signout">Sign out</button></span>
      </div>
      <div class="oc-tabs" role="tablist">
        ${TABS.map(([id, label]) => `<button type="button" role="tab" aria-selected="${id === tab}" data-tab="${id}">${esc(label)}</button>`).join("")}
        <button class="oc-link" type="button" data-action="reload">Refresh</button>
      </div>
      ${notice ? `<p class="oc-alert" data-tone="${esc(notice[1])}" role="status">${esc(notice[0])}</p>` : ""}
      <div role="tabpanel">${views[tab]()}</div>`;
  }

  async function load() {
    const [email, all] = await Promise.all([rpc("oc_me").then((me) => me.email), rpc("oc_admin_data")]);
    data = { ...all, me: email };
    render();
  }

  async function act(scope, work, done) {
    window.OC.setBusy(scope, true);
    try {
      const said = await work();
      sendMail();
      notice = done ? [done, "ok"] : typeof said === "string" ? [said, "ok"] : null;
      await load();
    } catch (error) {
      window.OC.setBusy(scope, false);
      window.OC.alertIn(scope, error.message);
    }
  }

  /* ---------- Actions ---------- */

  const exportsCsv = {
    "csv-participants": () => downloadCsv("open-city-participants.csv", [
      ["Name", "Email", "Phone", "Institution", "Category", "Discord", "Taking part", "Paid", "Team", "Team ID", "Team status", "Registered", "Heard from"],
      ...data.participants.map((p) => [p.name, p.email, p.phone, p.institution, categoryLabel(p.category), p.discord, p.path, p.paid ? "yes" : "no", p.team ? p.team.name : "", p.team ? p.team.code : "", p.team ? p.team.status : "", p.registered_at, p.heard_from]),
    ]),
    "csv-teams": () => downloadCsv("open-city-teams.csv", [
      ["Team ID", "Team", "Category", "Type", "Size", "Status", "Member", "Email", "Role", "Confirmed", "Registered", "Paid"],
      ...data.teams.flatMap((t) => t.members.map((m) => [t.code, t.name, categoryLabel(t.category), t.solo ? "individual" : "team", t.size, t.status, m.name, m.email, m.role, m.state === "accepted" ? "yes" : "no", m.registered ? "yes" : "no", m.paid ? "yes" : "no"])),
    ]),
    "csv-key": () => downloadCsv("open-city-code-key-CONFIDENTIAL.csv", [
      ["Anonymous code", "Team ID", "Team", "Category", "Status", "Link"],
      ...data.submissions.map((s) => [s.anon_code, s.team_code, s.team, categoryLabel(s.category), s.status, s.link]),
    ]),
    "csv-judging": async () => {
      const sheet = await rpc("oc_admin_judging_sheet");
      downloadCsv("open-city-judging-sheet.csv", [["Code", "Category", "Submission", "Notes"], ...sheet.map((s) => [s.anon_code, categoryLabel(s.category), s.link, s.notes])]);
    },
  };

  const actions = {
    ...exportsCsv,
    reload() { notice = null; load(); },
    async signout() { await sb.auth.signOut(); window.location.reload(); },
    "broadcast-test"(button) {
      const form = button.closest("form");
      if (!form.reportValidity()) return;
      sendBroadcast(form, true);
    },
    reminders(button) {
      if (!window.confirm("Email a reminder to everyone whose registration or team is incomplete?")) return;
      act(button.closest(".oc-card"), async () => `${await rpc("oc_admin_send_reminders")} reminders queued.`);
    },
    team(button) {
      const card = button.closest("[data-team]");
      const action = button.dataset.do;
      let note = null;
      if (action !== "recheck") {
        note = window.prompt({ hold: "Why is this team being held? (Shown to the team.)", reject: "Why is this team rejected? (Emailed to the team.)", cancel: "Reason for cancelling? (Emailed to the team.)" }[action]);
        if (note === null) return;
      }
      act(card, () => rpc("oc_admin_set_team", { p_team: card.dataset.team, p_action: action, p_note: note }), "Team updated.");
    },
    "add-member"(button) {
      const card = button.closest("[data-team]");
      const email = window.prompt("Email address of the person to add (they still have to accept):");
      if (!email) return;
      const name = window.prompt("Their name:") || email;
      act(card, () => { window.OC.checkEmails(email); return rpc("oc_admin_add_member", { p_team: card.dataset.team, p_name: name, p_email: email }); }, "Invitation sent.");
    },
    "remove-participant"(button) {
      const { name, team } = button.dataset;
      const fromTeam = team ? ` They will be taken out of team "${team}", which is re-checked.` : "";
      if (!window.confirm(`Remove ${name}?${fromTeam} Their registration is deleted; any payment and entry are kept (void the entry in Payments if they shouldn't take part).`)) return;
      act(button.closest("tr"), () => rpc("oc_admin_remove_participant", { p_user: button.closest("tr").dataset.participant }), `${name} removed.`);
    },
    "delete-team"(button) {
      const card = button.closest("[data-team]");
      if (!window.confirm(`Delete "${button.dataset.name}" for good? It is already closed; this only removes it from the list. Payments are kept.`)) return;
      act(card, () => rpc("oc_admin_delete_team", { p_team: card.dataset.team }), "Team deleted.");
    },
    "delete-closed-teams"(button) {
      const closed = data.teams.filter((t) => ["cancelled", "rejected"].includes(t.status));
      if (!window.confirm(`Delete all ${closed.length} cancelled or rejected teams for good? Payments are kept.`)) return;
      act(button.closest(".oc-toolbar").parentElement, async () => {
        for (const t of closed) await rpc("oc_admin_delete_team", { p_team: t.id });
      }, `${closed.length} closed teams deleted.`);
    },
    "remove-member"(button) {
      if (!window.confirm(`Remove ${button.dataset.name} from this team?`)) return;
      act(button.closest("[data-team]"), () => rpc("oc_admin_remove_member", { p_member: button.dataset.id }), "Member removed.");
    },
    "void-entry"(button) {
      if (!window.confirm("Void this entry? The person it covers loses access and their team is re-checked.")) return;
      act(button.closest("tr"), () => rpc("oc_admin_void_entry", { p_entry: button.dataset.id }), "Entry voided.");
    },
    "delete-resource"(button) {
      if (!window.confirm("Delete this item?")) return;
      act(button.closest("form"), () => rpc("oc_admin_delete_resource", { p_id: button.dataset.id }), "Deleted.");
    },
  };

  const forms = {
    async signin(form) {
      window.OC.setBusy(form, true);
      try {
        await window.OC.signIn(form.email.value.trim());
        window.OC.showEmailSent(form, form.email.value.trim());
      } catch (error) {
        window.OC.setBusy(form, false);
        window.OC.alertIn(form, error.message);
      }
    },
    broadcast(form) {
      const n = group && group.count;
      if (!n) return;
      if (!window.confirm(`Send "${draft.subject}" to ${n} ${n === 1 ? "person" : "people"} (${audienceLabel(draft.audience, draft.category)})? It can't be recalled once sent.`)) return;
      sendBroadcast(form, false);
    },
    grant(form) {
      act(form, () => { window.OC.checkEmails(form.email.value); return rpc("oc_admin_grant_entry", { p_email: form.email.value, p_note: form.note.value }); }, "Entry granted.");
    },
    settings(form) {
      act(form.closest("[data-settings]"), async () => {
        await rpc("oc_admin_set_setting", { p_key: "price_cents", p_value: Math.round(Number(form.price.value) * 100) });
        await rpc("oc_admin_set_setting", { p_key: "discord_invite", p_value: form.discord_invite.value.trim() || null });
        await rpc("oc_admin_set_setting", { p_key: "team_finder_url", p_value: form.team_finder_url.value.trim() || null });
      }, "Settings saved.");
    },
    resource(form) {
      const values = Object.fromEntries(new FormData(form));
      values.id = form.dataset.id || null;
      values.published = form.published.checked;
      act(form, () => rpc("oc_admin_save_resource", { p: values }), "Saved.");
    },
  };

  app.addEventListener("click", (event) => {
    const tabButton = event.target.closest("[data-tab]");
    if (tabButton) { tab = tabButton.dataset.tab; filter = ""; paidFilter = "all"; notice = null; return render(); }
    const paidButton = event.target.closest("[data-paid-filter]");
    if (paidButton) { paidFilter = paidButton.dataset.paidFilter; return render(); }
    const button = event.target.closest("[data-action]");
    if (button && actions[button.dataset.action]) actions[button.dataset.action](button);
  });

  app.addEventListener("submit", (event) => {
    const form = event.target.closest("[data-form]");
    if (!form || !forms[form.dataset.form]) return;
    event.preventDefault();
    forms[form.dataset.form](form);
  });

  app.addEventListener("change", (event) => {
    const choice = event.target.closest("select[data-draft]");
    if (choice) { draft[choice.dataset.draft] = choice.value; return render(); }

    const box = event.target.closest("[data-setting]");
    if (box) act(box.closest("[data-settings]"), () => rpc("oc_admin_set_setting", { p_key: box.dataset.setting, p_value: box.checked }), "Saved.");

    // Participants tab: switch someone between individual / team / looking
    const pick = event.target.closest("[data-change-path]");
    if (pick) {
      const row = pick.closest("tr");
      const person = data.participants.find((p) => p.user_id === row.dataset.participant);
      const to = pick.value;
      const effect = person && person.team && !person.team.solo
        ? ` They will leave team "${person.team.name}": it is re-checked and its leader is emailed. (If they lead it, cancel the team in the Teams tab first.)`
        : person && person.team && person.team.solo ? " Their individual entry (and any submission) is withdrawn." : "";
      const sets = to === "solo" ? " An individual entry is set up for them." : "";
      if (!window.confirm(`Change ${pick.dataset.name} to "${PATH_LABELS[to]}"?${effect}${sets} Their payment is kept.`)) {
        pick.value = pick.dataset.was;
        return;
      }
      act(row, () => rpc("oc_admin_set_path", { p_user: row.dataset.participant, p_path: to }), `${pick.dataset.name}: now "${PATH_LABELS[to]}".`);
    }
  });

  // Search boxes: redraw, then put the cursor back where it was
  app.addEventListener("input", (event) => {
    if (event.target.matches("input[data-draft], textarea[data-draft]")) { draft[event.target.dataset.draft] = event.target.value; return; }
    if (!event.target.matches("[data-filter]")) return;
    filter = event.target.value;
    render();
    const input = app.querySelector("[data-filter]");
    input.focus();
    input.setSelectionRange(filter.length, filter.length);
  });

  async function start() {
    if (!configured) { app.innerHTML = window.OC.notOpenCard(); return; }
    const { data: auth } = await sb.auth.getSession();
    if (!auth.session) {
      app.innerHTML = window.OC.signInCard("Organiser sign-in", "Sign in with your DES organiser email address.");
      return;
    }
    try {
      await load();
      sendMail();   // send any emails still waiting
    } catch (error) {
      app.innerHTML = `<div class="oc-card"><p class="oc-alert" data-tone="bad">${esc(error.message)}</p><p><a class="oc-btn oc-btn--line" href="${esc(window.OC.link("portal"))}">Go to my entry</a> <button class="oc-link" type="button" data-action="signout">Sign out</button></p></div>`;
    }
  }

  start();
})();
