const accountSelect = document.querySelector("#account-select");
const documentGrid = document.querySelector("#document-grid");
const emptyState = document.querySelector("#empty-state");
const libraryView = document.querySelector("#library-view");
const editorView = document.querySelector("#editor-view");
const titleInput = document.querySelector("#document-title");
const contentInput = document.querySelector("#document-content");
const preview = document.querySelector("#markdown-preview");
const toast = document.querySelector("#toast");
const shareDialog = document.querySelector("#share-dialog");
const commentsDialog = document.querySelector("#comments-dialog");
const historyDialog = document.querySelector("#history-dialog");
const savedState = document.querySelector("#saved-state");
const fileInput = document.querySelector("#file-input");
let currentUser = null;
let users = [];
let currentDocument = null;
let documents = [];
let showSharedOnly = false;
let saveTimer;
let toastTimer;
let saveQueue = Promise.resolve();
let hasUnsavedChanges = false;
let presenceInterval;
let presenceDocumentId = null;
let presencePollRunning = false;

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function inlineMarkdown(text) {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  html = html.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  html = html.replace(/_([^_]+)_/g, "<em>$1</em>");
  html = html.replace(/\+\+([^+]+)\+\+/g, "<u>$1</u>");
  return html;
}

function renderMarkdown(markdown) {
  const lines = markdown.split(/\r?\n/);
  const blocks = [];
  let paragraph = [];
  let listType = null;
  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(`<p>${paragraph.map(inlineMarkdown).join("<br>")}</p>`);
      paragraph = [];
    }
  };
  const closeList = () => {
    if (listType) {
      blocks.push(`</${listType}>`);
      listType = null;
    }
  };
  for (const line of lines) {
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    const unordered = line.match(/^\s*[-*+]\s+(.+)$/);
    const ordered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (heading) {
      flushParagraph(); closeList();
      const level = heading[1].length;
      blocks.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
    } else if (unordered || ordered) {
      flushParagraph();
      const nextType = unordered ? "ul" : "ol";
      if (listType !== nextType) { closeList(); blocks.push(`<${nextType}>`); listType = nextType; }
      blocks.push(`<li>${inlineMarkdown((unordered || ordered)[1])}</li>`);
    } else if (/^\s*>\s?/.test(line)) {
      flushParagraph(); closeList();
      blocks.push(`<blockquote>${inlineMarkdown(line.replace(/^\s*>\s?/, ""))}</blockquote>`);
    } else if (!line.trim()) {
      flushParagraph(); closeList();
    } else {
      closeList(); paragraph.push(line);
    }
  }
  flushParagraph(); closeList();
  return blocks.join("");
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-User-Id": currentUser.id,
      ...options.headers
    }
  });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(payload?.error || "Something went wrong. Please try again.");
  return payload;
}

function notify(message, error = false) {
  toast.textContent = message;
  toast.classList.toggle("error", error);
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 3000);
}

function timeAgo(value) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function shortText(markdown) {
  return markdown.replace(/[#*_`+>-]/g, "").trim().replace(/\s+/g, " ").slice(0, 115) || "An empty page, ready for an idea.";
}

function ownerFor(document) {
  return users.find((user) => user.id === document.ownerId);
}

function renderDocuments() {
  const query = document.querySelector("#search-input").value.trim().toLowerCase();
  const visible = documents.filter((document) => {
    const shared = document.ownerId !== currentUser.id;
    return (!showSharedOnly || shared) && document.title.toLowerCase().includes(query);
  });
  document.querySelector("#document-count").textContent = String(documents.length);
  document.querySelector("#list-total").textContent = String(visible.length);
  document.querySelector("#list-heading").textContent = showSharedOnly ? "Shared with me" : "Recent documents";
  if (!editorView || editorView.classList.contains("hidden")) {
    document.querySelector("#topbar-title").textContent = showSharedOnly ? "Shared with me" : "All documents";
  }
  document.querySelector("#page-title").textContent = showSharedOnly ? "Good work, together." : "Good work starts here.";
  document.querySelector("#page-description").textContent = showSharedOnly
    ? "Thoughtful work your teammates have shared with you."
    : "A calm space for the thoughts worth keeping.";
  document.querySelector("#shared-filter").classList.toggle("active", showSharedOnly);
  document.querySelector("#all-documents").classList.toggle("active", !showSharedOnly);
  documentGrid.replaceChildren();
  for (const doc of visible) {
    const owner = ownerFor(doc);
    const isShared = doc.ownerId !== currentUser.id;
    const card = document.createElement("button");
    card.className = "document-card";
    card.type = "button";
    card.innerHTML = `
      <div class="card-top"><span class="file-icon">▤</span>${isShared ? '<span class="shared-label">SHARED</span>' : ""}</div>
      <strong class="card-title"></strong><p class="card-snippet"></p>
      <div class="card-footer"><span class="owner-label"><span class="mini-avatar"></span><span></span></span><span>${timeAgo(doc.updatedAt)}</span></div>`;
    card.querySelector(".card-title").textContent = doc.title;
    card.querySelector(".card-snippet").textContent = doc.snippet || "An empty page, ready for an idea.";
    card.querySelector(".mini-avatar").textContent = (owner?.name || "U").charAt(0);
    card.querySelector(".owner-label span:last-child").textContent = isShared ? owner?.name || "Teammate" : "You";
    card.addEventListener("click", () => openDocument(doc.id));
    documentGrid.append(card);
  }
  const upload = document.createElement("button");
  upload.className = "document-card upload-card";
  upload.type = "button";
  upload.innerHTML = '<span class="upload-symbol">↑</span><strong>Bring a file in</strong><span>Import .md or .txt</span>';
  upload.addEventListener("click", () => fileInput.click());
  documentGrid.append(upload);
  const noDocs = visible.length === 0;
  emptyState.classList.toggle("hidden", !noDocs);
  documentGrid.classList.toggle("hidden", noDocs);
  document.querySelector("#empty-title").textContent = showSharedOnly ? "Nothing shared with you yet." : query ? "No documents found." : "Your next good idea starts here.";
  document.querySelector("#empty-description").textContent = showSharedOnly
    ? "When someone shares a document, you'll find it here."
    : query ? "Try another search, or make something new." : "Create a document or bring in a Markdown or text file.";
  document.querySelector("#empty-create").classList.toggle("hidden", showSharedOnly || Boolean(query));
  document.querySelector("#empty-import").classList.toggle("hidden", showSharedOnly || Boolean(query));
}

async function loadDocuments() {
  documents = await request("/api/documents");
  renderDocuments();
}

async function openDocument(id) {
  try {
    await stopPresence();
    currentDocument = await request(`/api/documents/${id}`);
    libraryView.classList.add("hidden");
    editorView.classList.remove("hidden");
    document.querySelector(".writing-pane").classList.remove("hidden");
    document.querySelector(".preview-pane").classList.remove("hidden");
    document.querySelector("#writing-layout").classList.remove("preview-only");
    document.querySelector("#preview-toggle").textContent = "Preview";
    document.querySelector("#topbar-title").textContent = currentDocument.title;
    const owner = ownerFor(currentDocument);
    const permissionLabel = currentDocument.permission === "owner"
      ? "Created by you"
      : `Shared by ${owner?.name || "a teammate"} · ${currentDocument.permission}`;
    document.querySelector("#document-meta").textContent = currentDocument.permission === "owner"
      ? `Created by you · Updated ${timeAgo(currentDocument.updatedAt)}`
      : `${permissionLabel} · Updated ${timeAgo(currentDocument.updatedAt)}`;
    const canEditDocument = ["owner", "editor"].includes(currentDocument.permission);
    const canManageSharing = currentDocument.permission === "owner";
    titleInput.value = currentDocument.title;
    titleInput.disabled = !canEditDocument;
    contentInput.value = currentDocument.content || "";
    contentInput.disabled = !canEditDocument;
    hasUnsavedChanges = false;
    const permissionPill = document.querySelector("#permission-pill");
    permissionPill.textContent = currentDocument.permission.toUpperCase();
    permissionPill.classList.toggle("hidden", currentDocument.permission === "owner");
    document.querySelector("#save-button").classList.toggle("hidden", !canEditDocument);
    document.querySelector("#history-button").classList.toggle("hidden", !canEditDocument);
    document.querySelector("#share-button").classList.toggle("hidden", !canManageSharing);
    document.querySelectorAll("#format-toolbar button[data-format]").forEach((button) => { button.disabled = !canEditDocument; });
    document.querySelector("#preview-toggle").disabled = !canEditDocument;
    updatePreview();
    savedState.innerHTML = '<span class="saved-dot"></span> All changes saved';
    startPresence();
  } catch (error) {
    notify(error.message, true);
  }
}

function updatePreview() {
  preview.innerHTML = renderMarkdown(contentInput.value);
}

function startPresence() {
  clearInterval(presenceInterval);
  presenceDocumentId = currentDocument.id;
  const indicator = document.querySelector("#presence-indicator");
  indicator.textContent = "You’re the only one here";
  refreshPresence();
  presenceInterval = setInterval(refreshPresence, 5000);
}

async function refreshPresence() {
  if (!presenceDocumentId || presencePollRunning) return;
  presencePollRunning = true;
  const documentId = presenceDocumentId;
  const indicator = document.querySelector("#presence-indicator");
  try {
    await request(`/api/documents/${documentId}/presence`, { method: "POST" });
    const presence = await request(`/api/documents/${documentId}/presence`);
    if (presenceDocumentId !== documentId) return;
    const names = presence.users.map((activeUser) => activeUser.name);
    indicator.textContent = names.length
      ? `${names.join(", ")} ${names.length === 1 ? "is" : "are"} here now`
      : "You’re the only one here";
  } catch {
    if (presenceDocumentId === documentId) indicator.textContent = "Presence unavailable";
  } finally {
    presencePollRunning = false;
  }
}

async function stopPresence() {
  clearInterval(presenceInterval);
  presenceInterval = null;
  const documentId = presenceDocumentId;
  presenceDocumentId = null;
  if (!documentId || !currentUser) return;
  try {
    await request(`/api/documents/${documentId}/presence`, { method: "DELETE" });
  } catch {
    document.querySelector("#presence-indicator").textContent = "Presence will expire shortly";
  }
}

function saveCurrentDocument() {
  const operation = saveQueue.then(async () => {
    if (!currentDocument || !["owner", "editor"].includes(currentDocument.permission) || !hasUnsavedChanges) return true;
    const documentId = currentDocument.id;
    const title = titleInput.value;
    const content = contentInput.value;
    hasUnsavedChanges = false;
    savedState.innerHTML = '<span class="saved-dot" style="background:#d6a64f"></span> Saving…';
    try {
      const saved = await request(`/api/documents/${documentId}`, {
        method: "PUT",
        body: JSON.stringify({ title, content })
      });
      if (!currentDocument || currentDocument.id !== documentId) return true;
      currentDocument = saved;
      document.querySelector("#topbar-title").textContent = currentDocument.title;
      const owner = ownerFor(currentDocument);
      document.querySelector("#document-meta").textContent = currentDocument.permission === "owner"
        ? `Created by you · Updated ${timeAgo(currentDocument.updatedAt)}`
        : `Shared by ${owner?.name || "a teammate"} · editor · Updated ${timeAgo(currentDocument.updatedAt)}`;
      savedState.innerHTML = hasUnsavedChanges
        ? '<span class="saved-dot" style="background:#d6a64f"></span> Unsaved changes'
        : '<span class="saved-dot"></span> All changes saved';
      await loadDocuments();
      return true;
    } catch (error) {
      hasUnsavedChanges = true;
      savedState.innerHTML = '<span class="saved-dot" style="background:#c66"></span> Could not save';
      notify(error.message, true);
      return false;
    }
  });
  saveQueue = operation.then(() => undefined, () => undefined);
  return operation;
}

async function flushPendingSave() {
  clearTimeout(saveTimer);
  while (hasUnsavedChanges) {
    if (!await saveCurrentDocument()) return false;
  }
  await saveQueue;
  return true;
}

async function saveAndReturnToLibrary() {
  const saveButton = document.querySelector("#save-button");
  saveButton.disabled = true;
  try {
    if (!await flushPendingSave()) return;
    showSharedOnly = currentDocument?.permission !== "owner";
    await loadDocuments();
    await stopPresence();
    currentDocument = null;
    editorView.classList.add("hidden");
    libraryView.classList.remove("hidden");
    renderDocuments();
    notify("Saved to your documents.");
  } catch (error) {
    notify(error.message, true);
  } finally {
    saveButton.disabled = false;
  }
}

function scheduleSave() {
  hasUnsavedChanges = true;
  updatePreview();
  savedState.innerHTML = '<span class="saved-dot" style="background:#d6a64f"></span> Unsaved changes';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCurrentDocument, 600);
}

async function createDocument(title = "Untitled document", content = "") {
  try {
    if (!await flushPendingSave()) return;
    await stopPresence();
    const created = await request("/api/documents", {
      method: "POST",
      body: JSON.stringify({ title, content })
    });
    await loadDocuments();
    await openDocument(created.id);
    titleInput.focus();
    titleInput.select();
  } catch (error) {
    notify(error.message, true);
  }
}

function insertFormatting(format) {
  const start = contentInput.selectionStart;
  const end = contentInput.selectionEnd;
  const selected = contentInput.value.slice(start, end);
  const lineStart = contentInput.value.lastIndexOf("\n", start - 1) + 1;
  const lineEndIndex = contentInput.value.indexOf("\n", end);
  const lineEnd = lineEndIndex === -1 ? contentInput.value.length : lineEndIndex;
  let replacement;
  let selectionStart = start;
  let replaceStart = start;
  let replaceEnd = end;
  let selectionEnd;
  if (format === "bold" || format === "italic" || format === "underline") {
    const wrapper = format === "bold" ? "**" : format === "italic" ? "*" : "++";
    replacement = selected ? `${wrapper}${selected}${wrapper}` : `${wrapper}text${wrapper}`;
    if (!selected) { selectionStart = start + wrapper.length; selectionEnd = selectionStart + 4; }
  } else if (format === "heading") {
    const line = contentInput.value.slice(lineStart, lineEnd);
    replacement = `${line.match(/^#{1,3}\s/) ? "" : "# "}${line}`;
    replaceStart = lineStart;
    replaceEnd = lineEnd;
    selectionStart = lineStart;
  } else if (format === "bullets" || format === "numbered") {
    const lines = contentInput.value.slice(lineStart, lineEnd).split("\n");
    const prefix = format === "bullets" ? "- " : "1. ";
    replacement = lines.map((line) => `${prefix}${line.replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, "")}`).join("\n");
    replaceStart = lineStart;
    replaceEnd = lineEnd;
    selectionStart = lineStart;
  }
  if (selectionEnd === undefined) selectionEnd = selectionStart + replacement.length;
  contentInput.setRangeText(replacement, replaceStart, replaceEnd, "select");
  if (selectionStart !== replaceStart || selectionEnd !== selectionStart + replacement.length) {
    contentInput.setSelectionRange(selectionStart, selectionEnd);
  }
  contentInput.focus();
  scheduleSave();
}

async function changeUser(userId) {
  try {
    if (!await flushPendingSave()) {
      accountSelect.value = currentUser.id;
      return;
    }
    await stopPresence();
    currentUser = users.find((user) => user.id === userId);
    if (!currentUser) throw new Error("That demo account is unavailable.");
    document.querySelector("#profile-name").textContent = currentUser.name;
    document.querySelector("#profile-avatar").textContent = currentUser.name.charAt(0);
    currentDocument = null;
    editorView.classList.add("hidden");
    libraryView.classList.remove("hidden");
    await loadDocuments();
  } catch (error) {
    notify(error.message, true);
  }
}

async function openShareDialog() {
  if (!currentDocument) return;
  if (!await flushPendingSave()) return;
  document.querySelector("#share-email").value = "";
  document.querySelector("#share-role").value = "viewer";
  const recipientIds = currentDocument.sharedWith || [];
  const sharedList = document.querySelector("#shared-list");
  sharedList.replaceChildren();
  for (const user of users.filter((candidate) => recipientIds.includes(candidate.id))) {
    const row = document.createElement("div");
    row.className = "shared-person";
    row.innerHTML = '<span class="mini-avatar"></span><strong></strong><select aria-label="Access role"></select><button type="button" class="remove-share" aria-label="Remove access">×</button>';
    row.querySelector(".mini-avatar").textContent = user.name.charAt(0);
    row.querySelector("strong").textContent = user.name;
    const roleSelect = row.querySelector("select");
    roleSelect.setAttribute("aria-label", `${user.name} access role`);
    for (const [value, label] of [["viewer", "Can view"], ["commenter", "Can comment"], ["editor", "Can edit"]]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      option.selected = (currentDocument.permissions?.[user.id] || "viewer") === value;
      roleSelect.append(option);
    }
    roleSelect.addEventListener("change", () => updateShareAccess(user, roleSelect.value));
    row.querySelector(".remove-share").addEventListener("click", () => removeShareAccess(user));
    sharedList.append(row);
  }
  if (!shareDialog.open) shareDialog.showModal();
}

async function updateShareAccess(user, role) {
  try {
    const result = await request(`/api/documents/${currentDocument.id}/share`, {
      method: "POST",
      body: JSON.stringify({ email: user.email, role })
    });
    currentDocument = result.document;
    await loadDocuments();
    await openShareDialog();
    notify(`${user.name} can ${role === "editor" ? "edit" : role === "commenter" ? "comment on" : "view"} this document.`);
  } catch (error) {
    notify(error.message, true);
    await openShareDialog();
  }
}

async function removeShareAccess(user) {
  try {
    const result = await request(`/api/documents/${currentDocument.id}/share/${user.id}`, { method: "DELETE" });
    currentDocument = result.document;
    await loadDocuments();
    await openShareDialog();
    notify(`Removed ${user.name}'s access.`);
  } catch (error) {
    notify(error.message, true);
  }
}

function canEditCurrentDocument() {
  return ["owner", "editor"].includes(currentDocument?.permission);
}

function canCommentOnCurrentDocument() {
  return ["owner", "editor", "commenter"].includes(currentDocument?.permission);
}

function renderComments(comments) {
  const list = document.querySelector("#comments-list");
  list.replaceChildren();
  if (!comments.length) {
    const empty = document.createElement("p");
    empty.className = "form-hint";
    empty.textContent = "No comments yet. Start the conversation.";
    list.append(empty);
    return;
  }
  for (const comment of comments) {
    const card = document.createElement("article");
    card.className = "comment-card";
    const header = document.createElement("div");
    header.className = "comment-header";
    const author = document.createElement("strong");
    author.textContent = comment.authorName;
    const badge = document.createElement("span");
    badge.textContent = comment.kind === "suggestion" ? "SUGGESTION" : "COMMENT";
    const timestamp = document.createElement("time");
    timestamp.textContent = timeAgo(comment.createdAt);
    header.append(author, badge, timestamp);
    card.append(header);
    if (comment.quote) {
      const quote = document.createElement("blockquote");
      quote.textContent = comment.quote;
      card.append(quote);
    }
    const body = document.createElement("p");
    body.className = "comment-text";
    body.textContent = comment.body;
    card.append(body);
    if (comment.status !== "open") {
      const status = document.createElement("span");
      status.className = "comment-status";
      status.textContent = comment.status;
      card.append(status);
    } else {
      const actions = document.createElement("div");
      actions.className = "comment-actions";
      if (comment.kind === "suggestion" && canEditCurrentDocument()) {
        const accept = document.createElement("button");
        accept.className = "primary-button";
        accept.type = "button";
        accept.textContent = "Accept suggestion";
        accept.addEventListener("click", () => handleCommentAction(comment, "accept"));
        actions.append(accept);
      }
      if (comment.authorId === currentUser.id || canEditCurrentDocument()) {
        const resolve = document.createElement("button");
        resolve.className = "secondary-button";
        resolve.type = "button";
        resolve.textContent = comment.kind === "suggestion" ? "Dismiss" : "Resolve";
        resolve.addEventListener("click", () => handleCommentAction(comment, "resolve"));
        actions.append(resolve);
      }
      if (actions.childElementCount) card.append(actions);
    }
    list.append(card);
  }
}

async function openCommentsDialog() {
  if (!currentDocument || !await flushPendingSave()) return;
  try {
    const comments = await request(`/api/documents/${currentDocument.id}/comments`);
    renderComments(comments);
    const allowed = canCommentOnCurrentDocument();
    document.querySelector("#comment-form").classList.toggle("hidden", !allowed);
    if (!commentsDialog.open) commentsDialog.showModal();
  } catch (error) {
    notify(error.message, true);
  }
}

async function handleCommentAction(comment, action) {
  try {
    const result = await request(`/api/documents/${currentDocument.id}/comments/${comment.id}/${action}`, { method: "POST" });
    if (result.document) {
      currentDocument = result.document;
      titleInput.value = currentDocument.title;
      contentInput.value = currentDocument.content;
      hasUnsavedChanges = false;
      document.querySelector("#topbar-title").textContent = currentDocument.title;
      document.querySelector("#document-meta").textContent = currentDocument.permission === "owner"
        ? `Created by you · Updated ${timeAgo(currentDocument.updatedAt)}`
        : `Shared by ${ownerFor(currentDocument)?.name || "a teammate"} · editor · Updated ${timeAgo(currentDocument.updatedAt)}`;
      updatePreview();
      savedState.innerHTML = '<span class="saved-dot"></span> All changes saved';
      await loadDocuments();
    }
    const comments = await request(`/api/documents/${currentDocument.id}/comments`);
    renderComments(comments);
    notify(action === "accept" ? "Suggestion accepted and saved." : "Comment updated.");
  } catch (error) {
    notify(error.message, true);
  }
}

async function openHistoryDialog() {
  if (!currentDocument || !await flushPendingSave()) return;
  try {
    const versions = await request(`/api/documents/${currentDocument.id}/versions`);
    const list = document.querySelector("#history-list");
    list.replaceChildren();
    if (!versions.length) {
      const empty = document.createElement("p");
      empty.className = "form-hint";
      empty.textContent = "A new version is created when you save a change.";
      list.append(empty);
    }
    for (const version of versions) {
      const item = document.createElement("article");
      item.className = "history-item";
      const details = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = version.title;
      const meta = document.createElement("p");
      meta.textContent = `${version.authorName} · ${timeAgo(version.createdAt)}`;
      details.append(title, meta);
      item.append(details);
      if (canEditCurrentDocument()) {
        const restore = document.createElement("button");
        restore.className = "secondary-button";
        restore.type = "button";
        restore.textContent = "Restore";
        restore.addEventListener("click", () => restoreVersion(version.id));
        item.append(restore);
      }
      list.append(item);
    }
    if (!historyDialog.open) historyDialog.showModal();
  } catch (error) {
    notify(error.message, true);
  }
}

async function restoreVersion(versionId) {
  try {
    const result = await request(`/api/documents/${currentDocument.id}/versions/${versionId}/restore`, { method: "POST" });
    currentDocument = result;
    titleInput.value = currentDocument.title;
    contentInput.value = currentDocument.content;
    hasUnsavedChanges = false;
    document.querySelector("#topbar-title").textContent = currentDocument.title;
    document.querySelector("#document-meta").textContent = currentDocument.permission === "owner"
      ? `Created by you · Updated ${timeAgo(currentDocument.updatedAt)}`
      : `Shared by ${ownerFor(currentDocument)?.name || "a teammate"} · editor · Updated ${timeAgo(currentDocument.updatedAt)}`;
    updatePreview();
    savedState.innerHTML = '<span class="saved-dot"></span> All changes saved';
    await loadDocuments();
    historyDialog.close();
    notify("Earlier version restored.");
  } catch (error) {
    notify(error.message, true);
  }
}

async function importFile(file) {
  const extension = file.name.split(".").pop().toLowerCase();
  if (!["txt", "md"].includes(extension)) {
    notify("For now, import a .txt or .md file.", true);
    return;
  }
  if (file.size > 200_000) {
    notify("That file is over the 200 KB import limit.", true);
    return;
  }
  try {
    const content = await file.text();
    await createDocument(file.name.replace(/\.(txt|md)$/i, "").slice(0, 120) || "Imported document", content);
    notify("File imported as a new document.");
  } catch (error) {
    notify(error.message, true);
  }
}

function exportMarkdown() {
  if (!currentDocument) return;
  const title = titleInput.value.trim() || currentDocument.title || "document";
  const safeFilename = title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/[. ]+$/g, "")
    .slice(0, 120) || "document";
  const blob = new Blob([contentInput.value], { type: "text/markdown;charset=utf-8" });
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = `${safeFilename}.md`;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
}

document.querySelector("#create-button").addEventListener("click", () => createDocument());
document.querySelector("#hero-create").addEventListener("click", () => createDocument());
document.querySelector("#empty-create").addEventListener("click", () => createDocument());
document.querySelector("#empty-import").addEventListener("click", () => fileInput.click());
document.querySelector("#all-documents").addEventListener("click", () => { showSharedOnly = false; renderDocuments(); });
document.querySelector("#shared-filter").addEventListener("click", () => { showSharedOnly = true; renderDocuments(); });
document.querySelector("#search-input").addEventListener("input", renderDocuments);
document.querySelector("#back-button").addEventListener("click", async () => {
  if (!await flushPendingSave()) return;
  await stopPresence();
  currentDocument = null;
  editorView.classList.add("hidden");
  libraryView.classList.remove("hidden");
  renderDocuments();
});
document.querySelector("#save-button").addEventListener("click", saveAndReturnToLibrary);
document.querySelector("#export-button").addEventListener("click", exportMarkdown);
document.querySelector("#share-button").addEventListener("click", openShareDialog);
document.querySelector("#comments-button").addEventListener("click", openCommentsDialog);
document.querySelector("#history-button").addEventListener("click", openHistoryDialog);
document.querySelector("#share-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const result = await request(`/api/documents/${currentDocument.id}/share`, {
      method: "POST",
      body: JSON.stringify({
        email: document.querySelector("#share-email").value,
        role: document.querySelector("#share-role").value
      })
    });
    currentDocument = result.document;
    notify(`Shared with ${result.recipient.name} as ${result.role}.`);
    await openShareDialog();
    await loadDocuments();
  } catch (error) {
    notify(error.message, true);
  }
});
document.querySelector("#comment-kind").addEventListener("change", () => {
  const isSuggestion = document.querySelector("#comment-kind").value === "suggestion";
  document.querySelector("#comment-quote-label").classList.toggle("hidden", !isSuggestion);
  document.querySelector("#comment-quote").classList.toggle("hidden", !isSuggestion);
  document.querySelector("#comment-body-label").textContent = isSuggestion ? "Suggested replacement text" : "Your comment";
  document.querySelector("#comment-body").placeholder = isSuggestion ? "Enter the text you suggest instead..." : "Add a thoughtful note...";
  document.querySelector("#comment-hint").textContent = isSuggestion
    ? "If you provide exact text to replace, an editor can accept it directly. Otherwise the suggestion is added to the end."
    : "Comments are visible to everyone with document access.";
  document.querySelector("#comment-submit").textContent = isSuggestion ? "Add suggestion" : "Add comment";
});
document.querySelector("#comment-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentDocument) return;
  const kind = document.querySelector("#comment-kind").value;
  try {
    await request(`/api/documents/${currentDocument.id}/comments`, {
      method: "POST",
      body: JSON.stringify({
        kind,
        body: document.querySelector("#comment-body").value,
        quote: kind === "suggestion" ? document.querySelector("#comment-quote").value : ""
      })
    });
    document.querySelector("#comment-body").value = "";
    document.querySelector("#comment-quote").value = "";
    document.querySelector("#comment-kind").value = "comment";
    document.querySelector("#comment-kind").dispatchEvent(new Event("change"));
    notify(kind === "suggestion" ? "Suggestion added." : "Comment added.");
    await openCommentsDialog();
  } catch (error) {
    notify(error.message, true);
  }
});
document.querySelector("#format-toolbar").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-format]");
  if (button && !button.disabled) insertFormatting(button.dataset.format);
});
document.querySelector("#preview-toggle").addEventListener("click", () => {
  document.querySelector("#writing-layout").classList.toggle("preview-only");
  const previewOnly = document.querySelector("#writing-layout").classList.contains("preview-only");
  document.querySelector(".writing-pane").classList.toggle("hidden", previewOnly);
  document.querySelector(".preview-pane").classList.toggle("hidden", !previewOnly);
  document.querySelector("#preview-toggle").textContent = previewOnly ? "Edit" : "Preview";
});
titleInput.addEventListener("input", scheduleSave);
contentInput.addEventListener("input", scheduleSave);
contentInput.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && ["b", "i"].includes(event.key.toLowerCase())) {
    event.preventDefault();
    insertFormatting(event.key.toLowerCase() === "b" ? "bold" : "italic");
  }
});
fileInput.addEventListener("change", () => {
  if (fileInput.files[0]) importFile(fileInput.files[0]);
  fileInput.value = "";
});
accountSelect.addEventListener("change", () => changeUser(accountSelect.value));
document.querySelector("#help-button").addEventListener("click", () => document.querySelector("#about-dialog").showModal());
document.querySelector("#about-done").addEventListener("click", () => document.querySelector("#about-dialog").close());

async function start() {
  try {
    const response = await fetch("/api/me", { headers: { "X-User-Id": "maya" } });
    if (!response.ok) throw new Error("The document service is unavailable.");
    const payload = await response.json();
    users = payload.users;
    currentUser = payload.user;
    for (const user of users) {
      const option = document.createElement("option");
      option.value = user.id;
      option.textContent = user.name;
      option.selected = user.id === currentUser.id;
      accountSelect.append(option);
    }
    document.querySelector("#profile-name").textContent = currentUser.name;
    document.querySelector("#profile-avatar").textContent = currentUser.name.charAt(0);
    await loadDocuments();
  } catch (error) {
    notify(error.message, true);
  }
}

start();
