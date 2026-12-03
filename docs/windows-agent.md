# ANUBIS Windows Agent (preview)

The agent is a portable, user-level Windows executable. It does not install a service, driver, browser extension, scheduled task, or administrator-level component.

## Build and run
1. Download the `ANUBIS-Windows-Agent` artifact from the repository's GitHub Actions run.
2. Extract `ANUBIS-Agent.exe` and run it as your normal Windows user.
3. It creates `Documents\\ANUBIS Workspace` (or the folder in `ANUBIS_WORKSPACE`) and listens only on `127.0.0.1:17840`.
4. It prints a random one-session token. Keep the token private and close the process when finished.

## Security limits
- The HTTP server binds to loopback only.
- Browser requests are accepted only from the ANUBIS GitHub Pages origin and require the session token.
- File paths are restricted to the ANUBIS workspace. No shell or arbitrary command execution exists.
- File writes require an explicit `confirm: true` request.
- File read/write payloads are limited to 1 MB.
- The launch endpoint accepts only fixed application IDs: Spotify, default browser, Chrome, Edge, YouTube, Notepad, Calculator, File Explorer and VS Code. It never accepts arbitrary shell commands or executable paths.
- The browser-to-agent pairing token is generated at agent startup, displayed once in the terminal, and should be treated like a password. It is held in the current browser tab only.
- This is a preview bridge, not yet wired into Gemini tool-calling in the web app. Do not place company or customer data in the workspace until your organization approves its use.
