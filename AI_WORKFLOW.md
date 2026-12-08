# AI workflow note

- **Tool used:** GitHub Copilot SDK in VS Code (AI coding assistant).
- **Where it helped:** Turning the open-ended prompt into a narrow product slice, scaffolding the client/server/test structure, and drafting first-pass copy and documentation.
- **What I reviewed or changed:** I kept the implementation dependency-free, chose Markdown over a heavy WYSIWYG framework, and reviewed the API permission model and persistence flow directly. I rejected the assumption that a local JSON file plus mocked identity would count as production deployment; both are documented as demo-only limitations. I also made document previews use text-safe DOM updates for titles and snippets rather than interpolating user-controlled values as HTML.
- **Verification:** Ran the built-in HTTP integration tests and syntax checks, then browser-tested import/reopen, save-to-library, role changes and revocation, comments and suggestion acceptance, version restore, and presence. The browser check exposed a client/server response-shape mismatch in version restore, which I fixed and retested. The export action is implemented as a Markdown download; confirm the download in a normal browser before presenting. The project makes no claim to a hosted URL until deployment is performed with an account and durable storage.

AI output is a starting point, not evidence that the implementation is correct; tests and review of the actual behavior remain necessary.
