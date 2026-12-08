---
title: Ajaia Docs
emoji: 📝
colorFrom: blue
colorTo: purple
sdk: docker
app_port: 7860
---

# Ajaia Docs

A lightweight collaborative document editor: create and rename documents, write and format Markdown with a live preview, import/export Markdown and text, and share documents with viewer, commenter, or editor access.

## Deploy on Hugging Face Spaces

Create a **public Space** using the **Docker** SDK and **CPU Basic** hardware. This repository includes the Dockerfile and Space metadata; push the project files to the Space's Git repository to trigger its build. The app serves its UI and API together on port `7860`.

The demo stores documents in a JSON file inside the container. That file is not durable storage and can be reset when the Space rebuilds or restarts.

## Run locally

Requirements: Node.js 20 or newer. No paid services, database setup, or package installation are needed.

```sh
npm start
```

Open [http://localhost:3000](http://localhost:3000). Set `PORT` to change the port and `DATA_FILE` to choose a different JSON persistence file. The default data file is created automatically at `data/documents.json` and is intentionally excluded from source control.

Run the automated API tests:

```sh
npm test
```

## Try the sharing flow

Choose a demo account from the profile selector in the lower-left corner.

| Name | Email |
| --- | --- |
| Maya Chen | `maya@ajaia.test` |
| Alex Rivera | `alex@ajaia.test` |
| Sam Patel | `sam@ajaia.test` |

Create a document as Maya, choose **Share**, pick a role, and invite Alex by email. Switch to Alex to see the document under **Shared with me**. The owner can change a collaborator's role or remove access. Editors can edit and restore versions; commenters can add comments and suggestions; viewers can read and export.

## Editing and imports

The editor uses Markdown as its compact, portable document format. The formatting toolbar inserts Markdown for bold, italic, underline, headings, and lists; the adjacent preview renders it live. `Ctrl/Cmd+B` and `Ctrl/Cmd+I` are supported. Changes are saved automatically, and **Save** saves pending edits and returns to the documents list, where the document appears at the top.

Import accepts `.md` and `.txt` files up to 200 KB and creates a new editable document. Use **Export .md** in the editor to download the current Markdown content; the document title is used as the filename. Other import types, including `.docx`, are not supported.

## Collaboration tools

- **Presence:** The editor shows other seeded accounts active in that document. Presence heartbeats expire after 15 seconds and are stored in server memory.
- **Comments and suggestions:** Commenters and editors can add comments. A suggestion can optionally quote exact text; an editor can accept it to replace the first matching occurrence, or append the suggestion when no quote is given. A stale quote is rejected for manual review.
- **Version history:** Each changed save records the previous title and content; up to 20 versions are kept. Owners and editors can restore a version.
- **Export:** Export the current Markdown body as a `.md` file at any time.

## Scope and limitations

- The account selector is mocked identity for demonstration, not authentication. Never expose this setup as a public production service.
- Documents are stored as JSON on the server's local filesystem. This suits a no-service local demo, not horizontally scaled or ephemeral hosting.
- Presence is an indicator only; edits are not synchronized live and simultaneous edits are not merged. Presence is local to one server process.
- Suggestions use exact-text matching rather than anchored inline edits; repeated text replaces its first occurrence.
- Rich formatting is Markdown-based rather than a WYSIWYG editor.
- A production deployment needs durable shared storage, real authentication, rate limiting, and deployment-specific configuration.

See [ARCHITECTURE.md](./ARCHITECTURE.md), [AI_WORKFLOW.md](./AI_WORKFLOW.md), [PRESENTATION_NOTES.md](./PRESENTATION_NOTES.md), and [SUBMISSION.md](./SUBMISSION.md) for design choices, review answers, and delivery status.
