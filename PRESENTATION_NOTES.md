# Walkthrough and interview notes

Use this as a prompt, not a claim that a public deployment or video already exists. The app is a local demo; be clear about the remaining delivery gaps.

## 3–5 minute walkthrough script

**Opening**

"I built Ajaia Docs as a focused document workflow rather than trying to recreate all of Google Docs. The main path is draft, edit, save, and share."

**Show the document library and editor**

"I can create a document, rename it here, and write in Markdown. The toolbar inserts bold, italic, underline, heading, and list syntax, and the preview shows the formatted result. Changes auto-save, and I can use Save to return to the documents list, where the saved document appears at the top."

**Show file import**

"I can import a Markdown or plain-text file as a new document. I limited imports to `.md` and `.txt` up to 200 KB rather than attempting an unreliable DOCX conversion."

**Show sharing**

"The account switcher represents three seeded demo users. As Maya, I can give Alex viewer, commenter, or editor access, change that role, or remove access. Commenters can leave notes and text suggestions; editors can edit and restore versions. The API checks each permission, not just the client UI."

**Explain the engineering choices**

"The client is plain browser JavaScript and the server is Node's built-in HTTP server, so setup has no paid services or package installation. Markdown is the stored content format and can be exported. A local JSON file keeps documents across refreshes and server restarts on the same filesystem. Mutations are serialized to avoid concurrent local requests overwriting one another. The tests cover persistence, roles, suggestions, history restore, presence, validation, and concurrent document creation."

**Close with tradeoffs**

"The presence indicator is not live document synchronization, and suggestions use exact-text matching rather than inline anchors. I also deferred real authentication, cloud storage, DOCX, and deployment. This isn't deployed publicly yet: the demo identity and local filesystem aren't production-ready. Next I'd deploy behind real authentication with durable shared storage and improve inline suggestions."

## Short answers to likely questions

**Why Markdown instead of a WYSIWYG editor?**

"It gave me a small, portable content model and let me spend the time on the end-to-end create, save, import, and share flow. The tradeoff is that formatting is not a full rich-text editing experience."

**How is access enforced?**

"The demo sends a seeded user ID on API requests. The server grants viewer, commenter, or editor capabilities and checks the role before editing, commenting, restoring versions, or managing shares. The header is mocked identity, not authentication."

**What persists, and what are the limits?**

"Documents, roles, comments, and versions persist in a JSON file on the server. Presence is temporary and lives in server memory. The JSON file suits a local demo but not ephemeral or multi-instance hosting; production needs a shared database."

**How did you use AI?**

"I used Copilot to speed up scaffolding and first drafts. I reviewed the permission and persistence flows, exercised the UI in a browser, fixed issues the browser check exposed, and ran the integration tests. I treated generated code as a draft, not proof."

**What would you do next?**

"Replace mock accounts with real authentication, move persistence to a managed database, and deploy. Then I'd improve anchored suggestions and, if user research supports it, add live collaborative editing."

## Be transparent about delivery

Do not describe `http://localhost:3000` as a public live deployment. A public URL, Drive folder, and recorded walkthrough still need to be created and uploaded.
