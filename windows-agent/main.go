package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const appOrigin = "https://aarontanofficial.github.io"
const listenAddr = "127.0.0.1:17840"
const supabaseURL = "https://rebbskllhdyuolbqpety.supabase.co"
const supabasePublishableKey = "sb_publishable_14J0kXlUa2jGjNgQpCu0CA_-6nFgORQ"

type request struct {
	Path string `json:"path"`
	Content string `json:"content"`
	Confirm bool `json:"confirm"`
}
type remoteConfig struct {
	DeviceToken string `json:"device_token"`
	DeviceName string `json:"device_name"`
}
type remoteEnvelope struct {
	Command *struct {
		ID string `json:"id"`
		Command struct {
			Type string `json:"type"`
			App string `json:"app"`
			Site string `json:"site"`
			Query string `json:"query"`
		} `json:"command"`
	} `json:"command"`
	Error string `json:"error"`
}
func workspace() string {
	if v := os.Getenv("ANUBIS_WORKSPACE"); v != "" { return v }
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Documents", "ANUBIS Workspace")
}
func configPath() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil { return "", err }
	dir := filepath.Join(base, "ANUBIS")
	if err := os.MkdirAll(dir, 0700); err != nil { return "", err }
	return filepath.Join(dir, "remote-device.json"), nil
}
func loadConfig() (remoteConfig, error) {
	path, err := configPath(); if err != nil { return remoteConfig{}, err }
	data, err := os.ReadFile(path); if err != nil { return remoteConfig{}, err }
	var cfg remoteConfig
	err = json.Unmarshal(data, &cfg)
	if err == nil && len(cfg.DeviceToken) != 64 { err = errors.New("stored device token is invalid") }
	return cfg, err
}
func saveConfig(cfg remoteConfig) error {
	path, err := configPath(); if err != nil { return err }
	data, err := json.MarshalIndent(cfg, "", "  "); if err != nil { return err }
	return os.WriteFile(path, data, 0600)
}
func remoteRequest(action string, body any, deviceToken string) ([]byte, error) {
	payload := map[string]any{"action": action}
	if body != nil {
		raw, _ := json.Marshal(body)
		var values map[string]any
		_ = json.Unmarshal(raw, &values)
		for k, v := range values { payload[k] = v }
	}
	data, err := json.Marshal(payload); if err != nil { return nil, err }
	req, err := http.NewRequest(http.MethodPost, supabaseURL+"/functions/v1/anubis-remote", bytes.NewReader(data))
	if err != nil { return nil, err }
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("apikey", supabasePublishableKey)
	if deviceToken != "" { req.Header.Set("x-anubis-device-token", deviceToken) }
	client := &http.Client{Timeout: 15 * time.Second}
	res, err := client.Do(req); if err != nil { return nil, err }
	defer res.Body.Close()
	out, _ := io.ReadAll(io.LimitReader(res.Body, 64*1024))
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		var detail map[string]any; _ = json.Unmarshal(out, &detail)
		if message, ok := detail["error"].(string); ok { return nil, errors.New(message) }
		return nil, fmt.Errorf("remote service returned HTTP %d", res.StatusCode)
	}
	return out, nil
}
func pairDevice(code string) (remoteConfig, error) {
	host, _ := os.Hostname()
	out, err := remoteRequest("pair", map[string]any{"code": strings.ToLower(strings.TrimSpace(code)), "device_name": host}, "")
	if err != nil { return remoteConfig{}, err }
	var result struct {
		Paired bool `json:"paired"`
		DeviceToken string `json:"device_token"`
		Device struct { Name string `json:"device_name"` } `json:"device"`
	}
	if err := json.Unmarshal(out, &result); err != nil { return remoteConfig{}, err }
	if !result.Paired || len(result.DeviceToken) != 64 { return remoteConfig{}, errors.New("pairing service did not return a valid device credential") }
	cfg := remoteConfig{DeviceToken: result.DeviceToken, DeviceName: result.Device.Name}
	if err := saveConfig(cfg); err != nil { return remoteConfig{}, err }
	return cfg, nil
}
func safePath(rel string) (string, error) {
	root, err := filepath.Abs(workspace()); if err != nil { return "", err }; if resolved, e := filepath.EvalSymlinks(root); e == nil { root = resolved }
	clean := filepath.Clean(filepath.FromSlash(rel))
	if clean == "." { clean = "" }
	if filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(os.PathSeparator)) { return "", errors.New("path must stay inside the ANUBIS workspace") }
	full, err := filepath.Abs(filepath.Join(root, clean)); if err != nil { return "", err }
	current := root
	for _, part := range strings.Split(clean, string(os.PathSeparator)) { if part == "" { continue }; current = filepath.Join(current, part); if info, e := os.Lstat(current); e == nil && info.Mode()&os.ModeSymlink != 0 { return "", errors.New("symbolic links are not allowed in the workspace") } }
	relative, err := filepath.Rel(root, full); if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) { return "", errors.New("path escapes the ANUBIS workspace") }
	return full, nil
}
func launchApp(app string) error {
	if runtime.GOOS != "windows" { return errors.New("application launching is supported on Windows only") }
	targets := map[string]string{
		"spotify": "spotify:", "browser": "https://www.google.com",
		"chrome": "chrome", "edge": "msedge", "notepad": "notepad.exe",
		"calculator": "calc.exe", "explorer": "explorer.exe", "vscode": "code",
	}
	target, ok := targets[strings.ToLower(strings.TrimSpace(app))]
	if !ok { return errors.New("application is not on the approved launch list") }
	cmd := exec.Command("cmd.exe", "/c", "start", "", target)
	if err := cmd.Start(); err != nil { return errors.New("Windows could not start the approved application") }
	_ = cmd.Process.Release()
	return nil
}
func openSite(site, query string) error {
	if runtime.GOOS != "windows" { return errors.New("website launching is supported on Windows only") }
	sites := map[string]string{
		"chatgpt": "https://chatgpt.com/",
		"sky_posting_chat": "https://chatgpt.com/g/g-p-6ac4a33773408191a8f32e0070906907-for-facebook-post/c/6b039529-3ca8-83ec-ac0a-066d14d71d4e",
		"facebook": "https://www.facebook.com/",
		"content_tracker": "https://aarontanofficial.github.io/content-operations-tracker/",
		"youtube": "https://www.youtube.com/",
		"google": "https://www.google.com/",
	}
	targetURL, ok := sites[strings.ToLower(strings.TrimSpace(site))]
	if !ok { return errors.New("website is not on the approved site list") }
	if strings.TrimSpace(query) != "" {
		if strings.ToLower(strings.TrimSpace(site)) != "youtube" { return errors.New("search terms are only supported for YouTube") }
		cleanQuery := strings.TrimSpace(query)
		if len(cleanQuery) > 200 { return errors.New("YouTube search query is too long") }
		targetURL = "https://www.youtube.com/results?search_query=" + url.QueryEscape(cleanQuery)
	}
	cmd := exec.Command("cmd.exe", "/c", "start", "", "msedge", targetURL)
	if err := cmd.Start(); err != nil { return errors.New("Microsoft Edge could not open the approved website") }
	_ = cmd.Process.Release()
	return nil
}
func executeRemote(command remoteEnvelope) (bool, string) {
	if command.Command == nil { return false, "empty command" }
	var err error
	switch command.Command.Command.Type {
	case "launch_app":
		err = launchApp(command.Command.Command.App)
	case "open_site":
		err = openSite(command.Command.Command.Site, command.Command.Command.Query)
	case "file_list", "file_scan", "file_organize", "file_mkdir", "file_move", "file_rename", "file_delete":
		message, fileErr := executeFileOperation(command)
		if fileErr != nil { return false, fileErr.Error() }
		return true, message
	default:
		err = errors.New("unsupported remote command type")
	}
	if err != nil { return false, err.Error() }
	return true, "Executed "+command.Command.Command.Type
}
func pollRemote(cfg remoteConfig) {
	client := &http.Client{Timeout: 15 * time.Second}
	_ = client
	for {
		out, err := remoteRequest("poll", nil, cfg.DeviceToken)
		if err != nil {
			log.Printf("Remote connection unavailable: %v", err)
			time.Sleep(8 * time.Second)
			continue
		}
		var envelope remoteEnvelope
		if err := json.Unmarshal(out, &envelope); err != nil {
			log.Printf("Could not read remote queue response: %v", err)
			time.Sleep(5 * time.Second)
			continue
		}
		if envelope.Command == nil {
			time.Sleep(10 * time.Second)
			continue
		}
		ok, message := executeRemote(envelope)
		log.Printf("Remote command %s: %s", envelope.Command.ID, message)
		_, err = remoteRequest("result", map[string]any{
			"command_id": envelope.Command.ID, "success": ok, "message": message,
		}, cfg.DeviceToken)
		if err != nil { log.Printf("Could not report command result: %v", err) }
	}
}
func startupScriptPath() (string, error) {
	appData := os.Getenv("APPDATA")
	if appData == "" { return "", errors.New("Windows APPDATA folder is unavailable") }
	dir := filepath.Join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Startup")
	if err := os.MkdirAll(dir, 0700); err != nil { return "", err }
	return filepath.Join(dir, "ANUBIS-Agent.vbs"), nil
}
func installStartup() error {
	exe, err := os.Executable(); if err != nil { return err }
	path, err := startupScriptPath(); if err != nil { return err }
	line := "CreateObject(\"WScript.Shell\").Run Chr(34) & \"" + strings.ReplaceAll(exe, "\"", "") + "\" & Chr(34), 0, False\r\n"
	return os.WriteFile(path, []byte(line), 0600)
}
func removeStartup() error {
	path, err := startupScriptPath(); if err != nil { return err }
	err = os.Remove(path)
	if errors.Is(err, os.ErrNotExist) { return nil }
	return err
}
func main() {
	if err := os.MkdirAll(workspace(), 0700); err != nil { log.Fatal(err) }
	if runtime.GOOS != "windows" { log.Fatal("This desktop agent is intended for Windows.") }
	var cfg remoteConfig
	if len(os.Args) >= 3 && os.Args[1] == "--pair" {
		var err error
		cfg, err = pairDevice(os.Args[2])
		if err != nil { log.Fatalf("Pairing failed: %v", err) }
		fmt.Println("ANUBIS paired this Windows PC successfully.")
		fmt.Println("Device:", cfg.DeviceName)
		fmt.Println("The device credential is stored in your Windows user profile.")
	} else {
		var err error
		cfg, err = loadConfig()
		if err != nil {
			fmt.Println("This PC is not paired yet.")
			fmt.Println("1. Open ANUBIS on your iPhone and go to Settings > Remote Desktop.")
			fmt.Println("2. Generate a one-time pairing code.")
			fmt.Println("3. Run: ANUBIS-Agent.exe --pair YOUR_CODE")
			fmt.Println("Pairing codes expire after 10 minutes.")
			fmt.Println("No administrator access is required.")
			return
		}
	}
	fmt.Println("ANUBIS Remote Desktop Agent is running.")
	fmt.Println("Device:", cfg.DeviceName)
	fmt.Println("Keep this window running. The laptop must stay awake and online to receive commands.")
	fmt.Println("Only allowlisted app/site actions and approved personal-folder file operations are available remotely.")
	fmt.Println("Local workspace:", workspace())

	key := make([]byte, 32); if _, err := rand.Read(key); err != nil { log.Fatal(err) }
	token := hex.EncodeToString(key)
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		cors(w, r); if r.Method == "OPTIONS" { return }
		writeJSON(w, 200, map[string]any{"status":"online","remote":"paired","device":cfg.DeviceName,"workspace":workspace(),"scope":"personal-folders-and-detected-drives"})
	})
	auth := func(w http.ResponseWriter, r *http.Request) bool {
		cors(w, r); if r.Method == "OPTIONS" { return false }
		if r.Header.Get("Origin") != appOrigin { http.Error(w, "origin not allowed", http.StatusForbidden); return false }
		if r.Header.Get("X-ANUBIS-Token") != token { http.Error(w, "unauthorized", http.StatusUnauthorized); return false }
		return true
	}
	mux.HandleFunc("/api/launch", func(w http.ResponseWriter, r *http.Request) {
		if !auth(w, r) { return }
		if r.Method != http.MethodPost { writeJSON(w, 405, map[string]string{"error":"POST required"}); return }
		var q struct { App string `json:"app"` }
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&q); err != nil { writeJSON(w, 400, map[string]string{"error":"invalid request"}); return }
		if err := launchApp(q.App); err != nil { writeJSON(w, 400, map[string]string{"error":err.Error()}); return }
		writeJSON(w, 200, map[string]any{"launched":true,"app":strings.ToLower(strings.TrimSpace(q.App))})
	})
	mux.HandleFunc("/api/list", func(w http.ResponseWriter, r *http.Request) {
		if !auth(w, r) { return }; var q request; _ = json.NewDecoder(r.Body).Decode(&q)
		dir, err := safePath(q.Path); if err != nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }
		entries, err := os.ReadDir(dir); if err != nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }
		out := make([]map[string]any,0,len(entries))
		for _, e := range entries { info,_:=e.Info(); item:=map[string]any{"name":e.Name(),"directory":e.IsDir()}; if info!=nil { item["size"]=info.Size() }; out=append(out,item) }
		writeJSON(w,200,map[string]any{"path":q.Path,"entries":out})
	})
	mux.HandleFunc("/api/read", func(w http.ResponseWriter, r *http.Request) {
		if !auth(w,r) { return }; var q request
		if err:=json.NewDecoder(io.LimitReader(r.Body,4096)).Decode(&q); err!=nil { writeJSON(w,400,map[string]string{"error":"invalid request"}); return }
		p,err:=safePath(q.Path); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }
		info,err:=os.Stat(p); if err!=nil || info.IsDir() || info.Size()>1_000_000 { writeJSON(w,400,map[string]string{"error":"file unavailable, is a folder, or exceeds 1 MB"}); return }
		b,err:=os.ReadFile(p); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }
		writeJSON(w,200,map[string]string{"path":q.Path,"content":string(b)})
	})
	mux.HandleFunc("/api/write", func(w http.ResponseWriter, r *http.Request) {
		if !auth(w,r) { return }; var q request
		if err:=json.NewDecoder(io.LimitReader(r.Body,1_100_000)).Decode(&q); err!=nil { writeJSON(w,400,map[string]string{"error":"invalid request"}); return }
		if !q.Confirm { writeJSON(w,403,map[string]string{"error":"explicit confirmation is required"}); return }
		if len(q.Content)>1_000_000 { writeJSON(w,413,map[string]string{"error":"file exceeds 1 MB"}); return }
		p,err:=safePath(q.Path); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }
		if err=os.MkdirAll(filepath.Dir(p),0700); err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }
		if err=os.WriteFile(p,[]byte(q.Content),0600); err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }
		writeJSON(w,200,map[string]any{"saved":true,"path":q.Path})
	})
	server := &http.Server{Addr:listenAddr, Handler:mux}
	ln, err := net.Listen("tcp4", listenAddr); if err != nil { log.Fatal(err) }
	go func() { if err := server.Serve(ln); err != nil && err != http.ErrServerClosed { log.Printf("Local bridge stopped: %v", err) } }()
	go pollRemote(cfg)
	select {}
}
func cors(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Origin") == appOrigin { w.Header().Set("Access-Control-Allow-Origin", appOrigin); w.Header().Set("Vary","Origin") }
	w.Header().Set("Access-Control-Allow-Methods","GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers","Content-Type, X-ANUBIS-Token")
	if r.Header.Get("Access-Control-Request-Private-Network") == "true" { w.Header().Set("Access-Control-Allow-Private-Network", "true") }
	w.Header().Set("Content-Type","application/json")
}
func writeJSON(w http.ResponseWriter, status int, v any) { w.WriteHeader(status); _ = json.NewEncoder(w).Encode(v) }
