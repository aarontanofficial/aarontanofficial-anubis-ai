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

## Requirements and limitations

- Windows 10/11 x64, internet connection, and the agent process running.
- The laptop must be powered on and awake. Sleep, hibernation, shutdown, or loss of internet prevents command execution. The agent cannot power on or wake a sleeping laptop.
- The agent opens sites in Microsoft Edge and uses the existing Windows browser profile where Edge is already configured.
- Allowed applications: Edge, Chrome, Spotify, Notepad, Calculator, File Explorer and VS Code.
- Allowed websites: ChatGPT, Facebook, YouTube, Google and the ANUBIS Content Tracker.
- No arbitrary shell/PowerShell execution, file transfer, remote desktop viewing, keystroke capture, microphone access, or unattended login is implemented.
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
