const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createServer, USERS } = require("../server");

test("documents persist and shared users receive read-only access", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ajaia-docs-"));
  const server = createServer({ dataFile: path.join(directory, "documents.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const call = (userId, route, options = {}) => fetch(`${baseUrl}${route}`, {
    ...options,
    headers: { "X-User-Id": userId, "Content-Type": "application/json", ...options.headers }
  });

  const create = await call("maya", "/api/documents", {
    method: "POST",
    body: JSON.stringify({ title: "Sprint notes", content: "# Decisions\n- Ship a focused slice" })
  });
  assert.equal(create.status, 201);
  const created = await create.json();

  const share = await call("maya", `/api/documents/${created.id}/share`, {
    method: "POST",
    body: JSON.stringify({ email: USERS.find((user) => user.id === "alex").email })
  });
  assert.equal(share.status, 200);

  const list = await call("alex", "/api/documents");
  assert.equal((await list.json()).length, 1);
  const sharedDocument = await call("alex", `/api/documents/${created.id}`);
  assert.equal((await sharedDocument.json()).permission, "viewer");

  const forbiddenEdit = await call("alex", `/api/documents/${created.id}`, {
    method: "PUT",
    body: JSON.stringify({ title: "Changed", content: "Not allowed" })
  });
  assert.equal(forbiddenEdit.status, 403);

  const savedEdit = await call("maya", `/api/documents/${created.id}`, {
    method: "PUT",
    body: JSON.stringify({ title: "Sprint notes updated", content: "## Decision\n**Ship**" })
  });
  assert.equal(savedEdit.status, 200);

  const restartedServer = createServer({ dataFile: path.join(directory, "documents.json") });
  await new Promise((resolve) => restartedServer.listen(0, "127.0.0.1", resolve));
  const reopened = await fetch(`http://127.0.0.1:${restartedServer.address().port}/api/documents/${created.id}`, {
    headers: { "X-User-Id": "maya" }
  });
  assert.equal((await reopened.json()).content, "## Decision\n**Ship**");
  await new Promise((resolve, reject) => restartedServer.close((error) => error ? reject(error) : resolve()));
});

test("validates requests and preserves simultaneous document creation", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ajaia-docs-"));
  const server = createServer({ dataFile: path.join(directory, "documents.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const unauthenticated = await fetch(`${baseUrl}/api/documents`);
  assert.equal(unauthenticated.status, 401);
  const invalid = await fetch(`${baseUrl}/api/documents`, {
    method: "POST",
    headers: { "X-User-Id": "maya", "Content-Type": "application/json" },
    body: JSON.stringify({ title: " ", content: "" })
  });
  assert.equal(invalid.status, 400);

  const simultaneousCreates = await Promise.all(["First draft", "Second draft"].map((title) =>
    fetch(`${baseUrl}/api/documents`, {
      method: "POST",
      headers: { "X-User-Id": "maya", "Content-Type": "application/json" },
      body: JSON.stringify({ title, content: "" })
    })
  ));
  assert.deepEqual(simultaneousCreates.map((response) => response.status), [201, 201]);
  const list = await fetch(`${baseUrl}/api/documents`, { headers: { "X-User-Id": "maya" } });
  assert.equal((await list.json()).length, 2);
});

test("supports role-based editing, comments, suggestions, history, and presence", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "ajaia-features-"));
  const server = createServer({ dataFile: path.join(directory, "documents.json") });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const call = (userId, route, options = {}) => fetch(`${baseUrl}${route}`, {
    ...options,
    headers: { "X-User-Id": userId, "Content-Type": "application/json", ...options.headers }
  });
  const create = await call("maya", "/api/documents", {
    method: "POST",
    body: JSON.stringify({ title: "Review draft", content: "Draft sentence" })
  });
  const document = await create.json();

  const share = (email, role) => call("maya", `/api/documents/${document.id}/share`, {
    method: "POST",
    body: JSON.stringify({ email, role })
  });
  assert.equal((await share("alex@ajaia.test", "commenter")).status, 200);
  assert.equal((await share("sam@ajaia.test", "editor")).status, 200);

  const comment = await call("alex", `/api/documents/${document.id}/comments`, {
    method: "POST",
    body: JSON.stringify({ kind: "comment", body: "Could we make this clearer?" })
  });
  assert.equal(comment.status, 201);
  const suggestion = await call("alex", `/api/documents/${document.id}/comments`, {
    method: "POST",
    body: JSON.stringify({ kind: "suggestion", quote: "sentence", body: "proposal" })
  });
  const suggestionResult = await suggestion.json();
  assert.equal(suggestion.status, 201);

  const commenterEdit = await call("alex", `/api/documents/${document.id}`, {
    method: "PUT",
    body: JSON.stringify({ title: "Not allowed", content: "No edit access" })
  });
  assert.equal(commenterEdit.status, 403);
  const commenterAccept = await call("alex", `/api/documents/${document.id}/comments/${suggestionResult.id}/accept`, {
    method: "POST"
  });
  assert.equal(commenterAccept.status, 403);

  const accepted = await call("maya", `/api/documents/${document.id}/comments/${suggestionResult.id}/accept`, {
    method: "POST"
  });
  assert.equal((await accepted.json()).document.content, "Draft proposal");
  const beforeEdit = await call("maya", `/api/documents/${document.id}/versions`);
  const originalVersion = (await beforeEdit.json())[0];

  const editorUpdate = await call("sam", `/api/documents/${document.id}`, {
    method: "PUT",
    body: JSON.stringify({ title: "Final review", content: "Final draft" })
  });
  assert.equal(editorUpdate.status, 200);
  const history = await call("maya", `/api/documents/${document.id}/versions`);
  assert.ok((await history.json()).length >= 2);

  await call("maya", `/api/documents/${document.id}/presence`, { method: "POST" });
  const activeUsers = await call("sam", `/api/documents/${document.id}/presence`);
  assert.equal((await activeUsers.json()).users[0].id, "maya");

  const restore = await call("sam", `/api/documents/${document.id}/versions/${originalVersion.id}/restore`, {
    method: "POST"
  });
  const restored = await restore.json();
  assert.equal(restore.status, 200, JSON.stringify(restored));
  assert.equal(restored.content, "Draft sentence");
  const revoke = await call("maya", `/api/documents/${document.id}/share/alex`, { method: "DELETE" });
  assert.equal(revoke.status, 200);
  const afterRevoke = await call("alex", `/api/documents/${document.id}`);
  assert.equal(afterRevoke.status, 404);
});
