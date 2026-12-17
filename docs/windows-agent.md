# ANUBIS Windows Remote Agent

The portable Windows agent connects your laptop to ANUBIS through an outbound HTTPS connection to Supabase. No inbound firewall rule, router port-forwarding, administrator installation, VPN, or public IP is required.

## Pair from your iPhone

1. Open the ANUBIS PWA and sign in.
2. Open **Settings → Remote Desktop**.
3. Select **Generate one-time pairing code**. The code expires after 10 minutes and can only be used once.
4. Download the latest **ANUBIS-Windows-Agent** artifact from [GitHub Actions](https://github.com/aarontanofficial/aarontanofficial-anubis-ai/actions/workflows/windows-agent.yml).
5. Extract `ANUBIS-Agent.exe` to a folder on the Windows laptop.
6. Open PowerShell in that folder and run the command shown by ANUBIS, replacing the example code:
   ```powershell
   .\ANUBIS-Agent.exe --pair YOUR_ONE_TIME_CODE
   ```
7. After pairing, the agent saves its per-device credential under the current Windows user's application-data folder. Keep the agent window open.\n8. Optional: keep the executable in a permanent folder, then run `.\ANUBIS-Agent.exe --install-startup` to start it automatically at the next Windows sign-in. This writes a user-level Startup entry and does not require administrator access. Run `.\ANUBIS-Agent.exe --remove-startup` to undo it.

The pairing code is not the long-term device credential. The agent stores the credential locally; it is never displayed in the browser or sent back to the PWA. If you lose the laptop or want to disconnect it, select **Revoke** beside that device in ANUBIS.

## Double-clap voice activation (laptop browser)\n\n1. Open the ANUBIS PWA in Edge or Chrome on the Windows laptop itself.\n2. Find **Voice Activation → Double-clap trigger** in the dashboard and select **Enable**.\n3. Allow microphone access when the browser asks.\n4. Keep the PWA tab open. Two sharp claps within roughly 700 ms activate one-shot voice input.\n5. Disable the trigger from the same card when you do not want clap detection.\n\nThe browser analyzes microphone levels locally; audio is not uploaded for clap detection. This is a browser feature, not a Windows-wide hotword service: it will not work when the PWA is closed, when the laptop is asleep, or from the iPhone controlling the laptop remotely. Use the browser's site-permission controls to revoke microphone access at any time.\n\n## Voice commands from either device

With ANUBIS signed in on your iPhone or Windows browser, use the microphone / Talk to ANUBIS control and say a command such as:

- "Hoy, ANUBIS, open YouTube and search for Alam Ko Na by DENY."
- "Open YouTube and search for [song, artist, or topic]."
- "Search YouTube for [search terms]."
- "Open Edge on my laptop."
- "Open ChatGPT and Facebook."

For a YouTube search, ANUBIS extracts the search phrase and sends a structured, allowlisted YouTube command to the paired Windows agent. The agent opens Microsoft Edge directly to YouTube search results. Search text is URL-encoded; it is limited to 200 characters and is accepted only for YouTube. The agent does not click a video or start playback.

The same voice workflow works from the iPhone PWA or from the ANUBIS PWA in a Windows browser. On iPhone, tap **Talk to ANUBIS** / the microphone, speak, and stop the recording when finished. On Windows, use the microphone control or supported speech input. The PWA itself does not control the other device: it sends the command through the signed-in ANUBIS account to the paired Windows agent.

The command history shows pending, running, completed or failed status. The laptop checks the queue approximately every ten seconds. The laptop must be awake, online, and running ANUBIS-Agent.exe.


## File Commander

The Windows agent includes a scoped File Commander. Update to the latest **ANUBIS-Windows-Agent** artifact after this feature is deployed, replace the older executable, and restart the agent. No administrator access is required.

From **Settings → Remote Desktop → File Commander** in ANUBIS, you can:

- Inspect your Desktop, Downloads, Documents, Pictures, Videos and Music folders.
- Detect available drive roots, including removable drives when connected.
- List a selected folder (up to 100 entries).
- Scan a folder for total size, largest files and exact duplicate candidates using SHA-256 (up to 2,000 files discovered and 500 files hashed per scan).
- Create folders, organize files in a selected folder into type-based subfolders, move files (including across drives), rename items, and send selected files/folders to the Windows Recycle Bin.

Every queued file action requires explicit approval in ANUBIS. Deletion uses the Windows Recycle Bin rather than permanent deletion. Move operations refuse to overwrite an existing destination. Cross-drive moves copy the item, then place the original in the Recycle Bin. Use a full path for another drive, such as `D:\\Projects\\report.pdf`; relative folder names such as `Downloads` and `Documents` resolve to the matching user folder.

Protected paths and folder names are blocked, including Windows, Program Files, ProgramData, AppData, Recovery, the Recycle Bin and System Volume Information. Symbolic links are blocked. The agent runs with the current Windows user's permissions; it does not elevate or bypass Windows access controls. Drive discovery does not grant access to files that the current Windows account cannot access.

The File Commander is a file-management feature, not an unrestricted shell. It cannot execute arbitrary PowerShell or commands. Scans inspect file metadata and hash files for duplicate detection; they do not upload file contents to ANUBIS.

## Requirements and limitations

- Windows 10/11 x64, internet connection, and the agent process running.
- The laptop must be powered on and awake. Sleep, hibernation, shutdown, or loss of internet prevents command execution. The agent cannot power on or wake a sleeping laptop.
- The agent opens sites in Microsoft Edge and uses the existing Windows browser profile where Edge is already configured.
- Allowed applications: Edge, Chrome, Spotify, Notepad, Calculator, File Explorer and VS Code.
- Allowed websites: ChatGPT, Facebook, YouTube, Google and the ANUBIS Content Tracker.
- No arbitrary shell/PowerShell execution, file-content upload, remote desktop viewing, keystroke capture, microphone access, or unattended login is implemented. File Commander operations are limited to the approved file-operation set and protected-path rules.
- Commands only open the selected application or website. Opening the Content Tracker does not itself inspect its private data.
- Keep the laptop awake and plugged in if you need it reachable while away. Installing startup does not prevent Windows from sleeping. Windows power settings and company security policies remain in control.

## Security model

- A 128-bit, one-use pairing code expires after 10 minutes.
- The device receives a separate random 256-bit credential. Only its SHA-256 hash is stored in Supabase.
- The Windows agent initiates outbound HTTPS polling; no inbound listener is exposed to the internet.
- Each device is scoped to the ANUBIS account that paired it.
- The server validates every command against fixed app/site allowlists; the agent independently validates the same allowlists.
- Device revocation blocks subsequent polling and cancels pending commands.
- Remote commands and outcomes are recorded in the ANUBIS audit log.
