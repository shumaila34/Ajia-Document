# Architecture and product decisions

## Product slice

The main workflow is deliberately short: create or import a draft, edit with visible formatting feedback, save, and share with a teammate. The library separates ownership from received shares, and demo account switching makes role boundaries easy to exercise without sign-up friction.

## System

- **Client:** Plain HTML, CSS, and browser JavaScript served from `public/`. Markdown is the stored content model; a small renderer escapes source text before adding only a limited set of formatting tags. This avoids an editor framework and keeps imported files portable.
- **API:** Node's built-in HTTP server exposes document CRUD, role-based sharing, comments/suggestions, version history, and ephemeral presence endpoints. The server checks identity and document permissions for each operation.
- **Persistence:** A JSON document array on disk, written through a serialized mutation queue and atomic temp-file/rename. This prevents concurrent in-process document mutations from overwriting one another, but is not a substitute for a transactional database in a multi-instance deployment.
- **Identity:** Three seeded users selected through a client dropdown and sent as an `X-User-Id` header. This is a demo affordance only, not a security boundary or production authentication mechanism.
- **Collaboration:** Presence is an in-memory five-second heartbeat with a 15-second expiry. Comments and suggestions are persisted with documents. Suggestion acceptance replaces the first exact matching quote or appends text if no quote is provided.
- **History:** Changed saves snapshot the previous title/content; the server caps stored history at 20 versions. Restores themselves create a new snapshot.
- **Validation:** Server-side title/content length and recipient checks, JSON parse errors, request-body size limits, supported file-type checks, and user-facing save/error states.
- **Tests:** Built-in Node test runner exercises account checks, validation, persistence, concurrent document creation, role enforcement, comments/suggestions, version restore, and presence over HTTP.

## Intentional tradeoffs / next steps

Prioritized working creation/edit/save/reopen, imports, and a demonstrable sharing boundary. Markdown keeps the editor and export portable. Presence signals who is viewing but does not synchronize simultaneous edits; suggestions use exact text rather than rich inline anchors. Next, replace mock identity with real authentication, use a managed database, and add collaborative editing if the product needs it.

## Deployment

The server can run on a Node host with persistent disk and `PORT` configuration. Hosts with ephemeral filesystems or multiple instances need a shared database before use. No cloud deployment is claimed in this submission: hosting requires an external account and durable storage configuration.
