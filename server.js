const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, "data", "documents.json");
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_CONTENT_LENGTH = 200_000;
const USERS = [
  { id: "maya", name: "Maya Chen", email: "maya@ajaia.test" },
  { id: "alex", name: "Alex Rivera", email: "alex@ajaia.test" },
  { id: "sam", name: "Sam Patel", email: "sam@ajaia.test" }
];
const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml"
};

function jsonResponse(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Request body is too large"), { status: 413 }));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(Object.assign(new Error("Request must contain valid JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

const SHARE_ROLES = ["viewer", "commenter", "editor"];
const MAX_VERSIONS = 20;

function permissionFor(document, userId) {
  if (document.ownerId === userId) return "owner";
  return document.permissions[userId] || (document.sharedWith.includes(userId) ? "viewer" : null);
}

function visibleTo(document, userId) {
  return permissionFor(document, userId) !== null;
}

function canEdit(document, userId) {
  return ["owner", "editor"].includes(permissionFor(document, userId));
}

function canComment(document, userId) {
  return ["owner", "editor", "commenter"].includes(permissionFor(document, userId));
}

function recordVersion(document, userId) {
  document.versions.unshift({
    id: randomUUID(),
    title: document.title,
    content: document.content,
    authorId: userId,
    createdAt: new Date().toISOString()
  });
  document.versions = document.versions.slice(0, MAX_VERSIONS);
}

function createServer({ dataFile = DATA_FILE, users = USERS } = {}) {
  let writeQueue = Promise.resolve();
  let mutationQueue = Promise.resolve();
  const presence = new Map();

  async function loadDocuments() {
    try {
      const contents = await fs.readFile(dataFile, "utf8");
      const documents = JSON.parse(contents);
      if (!Array.isArray(documents)) throw new Error("Document data must be an array");
      for (const document of documents) {
        document.sharedWith = Array.isArray(document.sharedWith) ? document.sharedWith : [];
        document.permissions = document.permissions && typeof document.permissions === "object" ? document.permissions : {};
        for (const sharedUserId of document.sharedWith) {
          if (!document.permissions[sharedUserId]) document.permissions[sharedUserId] = "viewer";
        }
        document.comments = Array.isArray(document.comments) ? document.comments : [];
        document.versions = Array.isArray(document.versions) ? document.versions : [];
      }
      return documents;
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  }

  async function saveDocuments(documents) {
    writeQueue = writeQueue.then(async () => {
      await fs.mkdir(path.dirname(dataFile), { recursive: true });
      const temporaryFile = `${dataFile}.${randomUUID()}.tmp`;
      await fs.writeFile(temporaryFile, JSON.stringify(documents, null, 2), "utf8");
      await fs.rename(temporaryFile, dataFile);
    });
    return writeQueue;
  }

  async function mutateDocuments(update) {
    const operation = mutationQueue.then(async () => {
      const documents = await loadDocuments();
      const { result, changed = true } = await update(documents);
      if (changed) await saveDocuments(documents);
      return result;
    });
    mutationQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  async function handleApi(req, res, url) {
    const userId = req.headers["x-user-id"];
    const user = users.find((candidate) => candidate.id === userId);
    if (!user) {
      jsonResponse(res, 401, { error: "Choose a valid demo account to continue." });
      return;
    }

    if (url.pathname === "/api/me" && req.method === "GET") {
      jsonResponse(res, 200, { user, users });
      return;
    }

    if (url.pathname === "/api/documents" && req.method === "GET") {
      const documents = await loadDocuments();
      const visibleDocuments = documents
        .filter((document) => visibleTo(document, user.id))
        .map((document) => ({
          id: document.id,
          title: document.title,
          snippet: document.content.replace(/[#*_`+>-]/g, "").trim().replace(/\s+/g, " ").slice(0, 115),
          ownerId: document.ownerId,
          permission: permissionFor(document, user.id),
          updatedAt: document.updatedAt
        }))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      jsonResponse(res, 200, visibleDocuments);
      return;
    }

    if (url.pathname === "/api/documents" && req.method === "POST") {
      const input = await readBody(req);
      const title = typeof input.title === "string" ? input.title.trim() : "";
      const content = typeof input.content === "string" ? input.content : "";
      if (!title || title.length > 120 || content.length > MAX_CONTENT_LENGTH) {
        jsonResponse(res, 400, { error: "Title is required (up to 120 characters); content must be under 200 KB." });
        return;
      }
      const document = {
        id: randomUUID(),
        title,
        content,
        ownerId: user.id,
        sharedWith: [],
        permissions: {},
        comments: [],
        versions: [],
        updatedAt: new Date().toISOString()
      };
      await mutateDocuments((documents) => {
        documents.push(document);
        return { result: document };
      });
      jsonResponse(res, 201, document);
      return;
    }

    const documentMatch = url.pathname.match(/^\/api\/documents\/([0-9a-f-]+)(?:\/(.*))?$/i);
    if (!documentMatch) {
      jsonResponse(res, 404, { error: "Not found." });
      return;
    }
    const documentId = documentMatch[1];
    const subPath = documentMatch[2] || "";

    if (subPath === "share") {
      if (req.method !== "POST") {
        jsonResponse(res, 405, { error: "Method not allowed." });
        return;
      }
      const input = await readBody(req);
      const recipient = users.find((candidate) => candidate.email.toLowerCase() === String(input.email || "").trim().toLowerCase());
      if (!recipient || recipient.id === user.id) {
        jsonResponse(res, 400, { error: "Enter another seeded user's email address." });
        return;
      }
      const role = input.role || "viewer";
      if (!SHARE_ROLES.includes(role)) {
        jsonResponse(res, 400, { error: "Choose viewer, commenter, or editor access." });
        return;
      }
      const outcome = await mutateDocuments((documents) => {
        const document = documents.find((candidate) => candidate.id === documentId);
        if (!document || !visibleTo(document, user.id)) {
          return { result: { status: 404, error: "Document not found." }, changed: false };
        }
        if (document.ownerId !== user.id) {
          return { result: { status: 403, error: "Only the owner can change sharing access." }, changed: false };
        }
        const unchanged = document.permissions[recipient.id] === role;
        if (!document.sharedWith.includes(recipient.id)) document.sharedWith.push(recipient.id);
        document.permissions[recipient.id] = role;
        if (unchanged) return { result: { status: 200, document, recipient, role }, changed: false };
        document.updatedAt = new Date().toISOString();
        return { result: { status: 200, document, recipient, role } };
      });
      if (outcome.status !== 200) {
        jsonResponse(res, outcome.status, { error: outcome.error });
        return;
      }
      jsonResponse(res, outcome.status, { document: outcome.document, recipient: outcome.recipient, role: outcome.role });
      return;
    }

    const revokeMatch = subPath.match(/^share\/([a-z0-9_-]+)$/i);
    if (revokeMatch) {
      if (req.method !== "DELETE") {
        jsonResponse(res, 405, { error: "Method not allowed." });
        return;
      }
      const outcome = await mutateDocuments((documents) => {
        const document = documents.find((candidate) => candidate.id === documentId);
        if (!document || !visibleTo(document, user.id)) {
          return { result: { status: 404, error: "Document not found." }, changed: false };
        }
        if (document.ownerId !== user.id) {
          return { result: { status: 403, error: "Only the owner can remove sharing access." }, changed: false };
        }
        const recipientId = revokeMatch[1];
        if (!document.sharedWith.includes(recipientId)) {
          return { result: { status: 404, error: "That person does not have access." }, changed: false };
        }
        document.sharedWith = document.sharedWith.filter((sharedUserId) => sharedUserId !== recipientId);
        delete document.permissions[recipientId];
        document.updatedAt = new Date().toISOString();
        return { result: { status: 200, document } };
      });
      if (outcome.status !== 200) {
        jsonResponse(res, outcome.status, { error: outcome.error });
        return;
      }
      jsonResponse(res, 200, { document: outcome.document });
      return;
    }

    const commentsActionMatch = subPath.match(/^comments\/([0-9a-f-]+)\/(accept|resolve)$/i);
    if (commentsActionMatch) {
      if (req.method !== "POST") {
        jsonResponse(res, 405, { error: "Method not allowed." });
        return;
      }
      const [, commentId, action] = commentsActionMatch;
      const outcome = await mutateDocuments((documents) => {
        const document = documents.find((candidate) => candidate.id === documentId);
        if (!document || !visibleTo(document, user.id)) {
          return { result: { status: 404, error: "Document not found." }, changed: false };
        }
        const comment = document.comments.find((candidate) => candidate.id === commentId);
        if (!comment) return { result: { status: 404, error: "Comment not found." }, changed: false };
        if (comment.status !== "open") {
          return { result: { status: 409, error: "This item has already been resolved." }, changed: false };
        }
        if (action === "accept") {
          if (!canEdit(document, user.id)) {
            return { result: { status: 403, error: "Only an editor can accept a suggestion." }, changed: false };
          }
          if (comment.kind !== "suggestion") {
            return { result: { status: 400, error: "Only suggestions can be accepted." }, changed: false };
          }
          if (comment.quote && !document.content.includes(comment.quote)) {
            return { result: { status: 409, error: "The suggested text no longer matches. Review it and apply the change manually." }, changed: false };
          }
          recordVersion(document, user.id);
          if (comment.quote) {
            document.content = document.content.replace(comment.quote, comment.body);
          } else {
            document.content += `${document.content && !document.content.endsWith("\n") ? "\n\n" : ""}${comment.body}`;
          }
          comment.status = "accepted";
          comment.resolvedAt = new Date().toISOString();
          document.updatedAt = comment.resolvedAt;
          return { result: { status: 200, document: { ...document, permission: permissionFor(document, user.id) }, comment } };
        }
        if (comment.authorId !== user.id && !canEdit(document, user.id)) {
          return { result: { status: 403, error: "Only the author or an editor can resolve this item." }, changed: false };
        }
        comment.status = "resolved";
        comment.resolvedAt = new Date().toISOString();
        return { result: { status: 200, comment } };
      });
      if (outcome.status !== 200) {
        jsonResponse(res, outcome.status, { error: outcome.error });
        return;
      }
      jsonResponse(res, 200, outcome);
      return;
    }

    if (subPath === "comments") {
      const documents = await loadDocuments();
      const document = documents.find((candidate) => candidate.id === documentId);
      if (!document || !visibleTo(document, user.id)) {
        jsonResponse(res, 404, { error: "Document not found." });
        return;
      }
      if (req.method === "GET") {
        const comments = document.comments.map((comment) => ({
          ...comment,
          authorName: users.find((candidate) => candidate.id === comment.authorId)?.name || "Teammate"
        }));
        jsonResponse(res, 200, comments);
        return;
      }
      if (req.method !== "POST") {
        jsonResponse(res, 405, { error: "Method not allowed." });
        return;
      }
      if (!canComment(document, user.id)) {
        jsonResponse(res, 403, { error: "You have view-only access and cannot comment." });
        return;
      }
      const input = await readBody(req);
      const kind = input.kind === "suggestion" ? "suggestion" : input.kind === "comment" ? "comment" : "";
      const body = typeof input.body === "string" ? input.body.trim() : "";
      const quote = typeof input.quote === "string" ? input.quote.trim() : "";
      if (!kind || !body || body.length > 2000 || quote.length > 1000) {
        jsonResponse(res, 400, { error: "Provide a comment or suggestion up to 2,000 characters; quoted text must be under 1,000 characters." });
        return;
      }
      const comment = {
        id: randomUUID(),
        authorId: user.id,
        kind,
        body,
        quote,
        status: "open",
        createdAt: new Date().toISOString()
      };
      const outcome = await mutateDocuments((latestDocuments) => {
        const latest = latestDocuments.find((candidate) => candidate.id === documentId);
        if (!latest || !visibleTo(latest, user.id)) {
          return { result: { status: 404, error: "Document not found." }, changed: false };
        }
        if (!canComment(latest, user.id)) {
          return { result: { status: 403, error: "You have view-only access and cannot comment." }, changed: false };
        }
        latest.comments.push(comment);
        return { result: { status: 201, comment } };
      });
      if (outcome.status !== 201) {
        jsonResponse(res, outcome.status, { error: outcome.error });
        return;
      }
      jsonResponse(res, 201, { ...comment, authorName: user.name });
      return;
    }

    if (subPath === "versions") {
      const documents = await loadDocuments();
      const document = documents.find((candidate) => candidate.id === documentId);
      if (!document || !visibleTo(document, user.id)) {
        jsonResponse(res, 404, { error: "Document not found." });
        return;
      }
      if (req.method !== "GET") {
        jsonResponse(res, 405, { error: "Method not allowed." });
        return;
      }
      const versions = document.versions.map((version) => ({
        ...version,
        authorName: users.find((candidate) => candidate.id === version.authorId)?.name || "Teammate"
      }));
      jsonResponse(res, 200, versions);
      return;
    }

    const restoreMatch = subPath.match(/^versions\/([0-9a-f-]+)\/restore$/i);
    if (restoreMatch) {
      if (req.method !== "POST") {
        jsonResponse(res, 405, { error: "Method not allowed." });
        return;
      }
      const outcome = await mutateDocuments((documents) => {
        const document = documents.find((candidate) => candidate.id === documentId);
        if (!document || !visibleTo(document, user.id)) {
          return { result: { status: 404, error: "Document not found." }, changed: false };
        }
        if (!canEdit(document, user.id)) {
          return { result: { status: 403, error: "Only an editor can restore a version." }, changed: false };
        }
        const version = document.versions.find((candidate) => candidate.id === restoreMatch[1]);
        if (!version) return { result: { status: 404, error: "Version not found." }, changed: false };
        recordVersion(document, user.id);
        document.title = version.title;
        document.content = version.content;
        document.updatedAt = new Date().toISOString();
        return { result: { status: 200, document: { ...document, permission: permissionFor(document, user.id) } } };
      });
      if (outcome.status !== 200) {
        jsonResponse(res, outcome.status, { error: outcome.error });
        return;
      }
      jsonResponse(res, 200, outcome.document);
      return;
    }

    if (subPath === "presence") {
      const documents = await loadDocuments();
      const document = documents.find((candidate) => candidate.id === documentId);
      if (!document || !visibleTo(document, user.id)) {
        jsonResponse(res, 404, { error: "Document not found." });
        return;
      }
      let documentPresence = presence.get(documentId);
      if (!documentPresence) {
        documentPresence = new Map();
        presence.set(documentId, documentPresence);
      }
      const now = Date.now();
      for (const [activeUserId, lastSeen] of documentPresence) {
        if (now - lastSeen > 15000) documentPresence.delete(activeUserId);
      }
      if (req.method === "POST") {
        documentPresence.set(user.id, now);
        jsonResponse(res, 200, { ok: true });
        return;
      }
      if (req.method === "DELETE") {
        documentPresence.delete(user.id);
        jsonResponse(res, 200, { ok: true });
        return;
      }
      if (req.method === "GET") {
        const activeUsers = [...documentPresence.keys()]
          .filter((activeUserId) => activeUserId !== user.id)
          .map((activeUserId) => users.find((candidate) => candidate.id === activeUserId))
          .filter(Boolean)
          .map(({ id, name }) => ({ id, name }));
        jsonResponse(res, 200, { users: activeUsers });
        return;
      }
      jsonResponse(res, 405, { error: "Method not allowed." });
      return;
    }

    if (!subPath && req.method === "GET") {
      const documents = await loadDocuments();
      const document = documents.find((candidate) => candidate.id === documentId);
      if (!document || !visibleTo(document, user.id)) {
        jsonResponse(res, 404, { error: "Document not found." });
        return;
      }
      jsonResponse(res, 200, { ...document, permission: permissionFor(document, user.id) });
      return;
    }
    if (!subPath && req.method === "PUT") {
      const input = await readBody(req);
      const title = typeof input.title === "string" ? input.title.trim() : "";
      const content = typeof input.content === "string" ? input.content : "";
      if (!title || title.length > 120 || content.length > MAX_CONTENT_LENGTH) {
        jsonResponse(res, 400, { error: "Title is required (up to 120 characters); content must be under 200 KB." });
        return;
      }
      const outcome = await mutateDocuments((documents) => {
        const document = documents.find((candidate) => candidate.id === documentId);
        if (!document || !visibleTo(document, user.id)) {
          return { result: { status: 404, error: "Document not found." }, changed: false };
        }
        if (!canEdit(document, user.id)) {
          return { result: { status: 403, error: "You do not have edit access to this document." }, changed: false };
        }
        if (document.title === title && document.content === content) {
          return { result: { status: 200, document: { ...document, permission: permissionFor(document, user.id) } }, changed: false };
        }
        recordVersion(document, user.id);
        document.title = title;
        document.content = content;
        document.updatedAt = new Date().toISOString();
        return { result: { status: 200, document: { ...document, permission: permissionFor(document, user.id) } } };
      });
      if (outcome.status !== 200) {
        jsonResponse(res, outcome.status, { error: outcome.error });
        return;
      }
      jsonResponse(res, 200, outcome.document);
      return;
    }
    jsonResponse(res, 405, { error: "Method not allowed." });
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
        return;
      }
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405);
        res.end("Method not allowed");
        return;
      }
      const requestedPath = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
      const filePath = path.resolve(__dirname, "public", requestedPath);
      if (!filePath.startsWith(path.resolve(__dirname, "public") + path.sep)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const contents = await fs.readFile(filePath);
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff"
      });
      res.end(req.method === "HEAD" ? undefined : contents);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      const status = error.status || (error.code === "ENOENT" ? 404 : 500);
      jsonResponse(res, status, { error: status === 500 ? "Something went wrong. Please try again." : error.message });
      if (status === 500) console.error(error);
    }
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`Ajaia Docs is running at http://localhost:${PORT}`);
  });
}

module.exports = { createServer, USERS };
