# ANUBIS Desktop - portable Windows build

## What this build is

ANUBIS Desktop is a dedicated Windows x64 Electron application. It opens the existing live ANUBIS workspace in its own native desktop window, switches on the widescreen command-centre layout, and retains the current Three.js animated guardian, account, conversations, projects, reports, reminders, voice UI and remote-agent integration. The PWA remains separate and continues to serve iPhone and browser use.

The portable build is a single EXE that can be run without a system-wide installation or administrator rights. It is not an offline AI runtime: the current release loads the deployed GitHub Pages application and needs internet access for authentication and cloud-backed services.

## Build and download

1. Open the repository's Actions tab and select Build ANUBIS Portable Windows Desktop.
2. Download the ANUBIS-Desktop-Windows-x64-Portable artifact from a successful run.
3. Extract the artifact if GitHub downloads it as a ZIP, then run the ANUBIS-Desktop executable.
4. Keep the Windows agent running separately if you want ANUBIS to send commands to applications on this PC. The desktop shell itself is not a replacement for the paired agent.

Build locally on Windows with npm install, npm run build, and npx electron-builder --win portable --x64. The executable is written to release/.

## First sign-in

The desktop app uses the same Supabase account as the ANUBIS PWA. It registers the anubis://auth/callback URI scheme as a per-user Windows URL association so a magic link opened from an email client can return the authentication result to ANUBIS Desktop. This is a user-level registry association, not a machine-wide installation; launching the portable executable again refreshes the association if you move the file.

Before desktop sign-in, add this exact URL to Supabase Dashboard, Authentication, URL Configuration, Redirect URLs:

anubis://auth/callback

The app accepts only the anubis://auth/callback host/path and forwards only the Supabase auth result fields needed for the browser session. It does not expose Node integration to the page or allow arbitrary local commands.

## Desktop permissions and limitations

- The Chromium permission handler allows audio-only microphone access for the ANUBIS GitHub Pages origin and denies camera access.
- Web notifications are permitted for that origin. Windows may still apply its own notification and Focus Assist settings.
- Other HTTPS and mail links open in the system browser.
- Application, project, AI and report actions remain subject to the existing ANUBIS backend and Windows-agent allowlists.
- The shell does not run arbitrary PowerShell, read the Windows desktop screen, wake a sleeping PC, or bypass Windows policies.
- This build is unsigned unless a trusted code-signing certificate is added to CI. Windows SmartScreen may show an unfamiliar-app warning.
- The portable executable needs internet access and is not guaranteed to work on locked-down corporate devices where Electron binaries or GitHub Pages are blocked by policy.
