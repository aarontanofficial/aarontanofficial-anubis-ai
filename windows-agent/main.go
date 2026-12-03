package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"path/filepath"
	"strings"
)

const appOrigin = "https://aarontanofficial.github.io"
const listenAddr = "127.0.0.1:17840"

type request struct {
	Path string `json:"path"`
	Content string `json:"content"`
	Confirm bool `json:"confirm"`
}
func workspace() string {
	if v := os.Getenv("ANUBIS_WORKSPACE"); v != "" { return v }
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Documents", "ANUBIS Workspace")
}
func safePath(rel string) (string, error) {
	root, err := filepath.Abs(workspace()); if err != nil { return "", err }; if resolved, e := filepath.EvalSymlinks(root); e == nil { root = resolved }
	clean := filepath.Clean(filepath.FromSlash(rel))
	if clean == "." { clean = "" }
	if filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(os.PathSeparator)) { return "", errors.New("path must stay inside the ANUBIS workspace") }
	full, err := filepath.Abs(filepath.Join(root, clean)); if err != nil { return "", err }
	// Reject existing symlink components so a workspace link cannot escape the sandbox.
	current := root
	for _, part := range strings.Split(clean, string(os.PathSeparator)) { if part == "" { continue }; current = filepath.Join(current, part); if info, e := os.Lstat(current); e == nil && info.Mode()&os.ModeSymlink != 0 { return "", errors.New("symbolic links are not allowed in the workspace") } }
	relative, err := filepath.Rel(root, full); if err != nil || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) { return "", errors.New("path escapes the ANUBIS workspace") }
	return full, nil
}
func main() {
	if err := os.MkdirAll(workspace(), 0700); err != nil { log.Fatal(err) }
	key := make([]byte, 32); if _, err := rand.Read(key); err != nil { log.Fatal(err) }
	token := hex.EncodeToString(key)
	fmt.Println("ANUBIS local agent is running.")
	fmt.Println("Workspace:", workspace())
	fmt.Println("One-session access token (enter this in ANUBIS settings when local bridge UI is available):", token)
	fmt.Println("Listening only on 127.0.0.1:17840. Press Ctrl+C to stop.")
	mux := http.NewServeMux()
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) { cors(w,r); if r.Method=="OPTIONS" { return }; writeJSON(w,200,map[string]any{"status":"online","workspace":workspace(),"scope":"workspace-only"}) })
	auth := func(w http.ResponseWriter,r *http.Request) bool {
		cors(w,r); if r.Method=="OPTIONS" { return false }
		if r.Header.Get("Origin") != appOrigin { http.Error(w,"origin not allowed",http.StatusForbidden); return false }
		if r.Header.Get("X-ANUBIS-Token") != token { http.Error(w,"unauthorized",http.StatusUnauthorized); return false }
		return true
	}
	mux.HandleFunc("/api/launch", func(w http.ResponseWriter, r *http.Request) {
		if !auth(w, r) { return }
		if r.Method != http.MethodPost { writeJSON(w, 405, map[string]string{"error":"POST required"}); return }
		var q struct { App string `json:"app"` }
		if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&q); err != nil { writeJSON(w, 400, map[string]string{"error":"invalid request"}); return }
		if runtime.GOOS != "windows" { writeJSON(w, 501, map[string]string{"error":"application launching is currently supported on Windows only"}); return }
		// Fixed allowlist: user input is never interpreted as a shell command or executable path.
		targets := map[string]string{
			"spotify": "spotify:",
			"browser": "https://www.google.com",
			"chrome": "chrome",
			"edge": "msedge",
			"youtube": "https://www.youtube.com",
			"notepad": "notepad.exe",
			"calculator": "calc.exe",
			"explorer": "explorer.exe",
			"vscode": "code",
		}
		target, ok := targets[strings.ToLower(strings.TrimSpace(q.App))]
		if !ok { writeJSON(w, 400, map[string]string{"error":"app is not on the approved launch list"}); return }
		cmd := exec.Command("cmd.exe", "/c", "start", "", target)
		if err := cmd.Start(); err != nil { writeJSON(w, 500, map[string]string{"error":"Windows could not start the requested application"}); return }
		_ = cmd.Process.Release()
		writeJSON(w, 200, map[string]any{"launched":true,"app":strings.ToLower(strings.TrimSpace(q.App))})
	})
	mux.HandleFunc("/api/list",func(w http.ResponseWriter,r *http.Request){ if !auth(w,r) { return }; var q request; _=json.NewDecoder(r.Body).Decode(&q); dir,err:=safePath(q.Path); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }; entries,err:=os.ReadDir(dir); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }; out:=make([]map[string]any,0,len(entries)); for _,e:=range entries { info,_:=e.Info(); item:=map[string]any{"name":e.Name(),"directory":e.IsDir()}; if info!=nil { item["size"]=info.Size() }; out=append(out,item) }; writeJSON(w,200,map[string]any{"path":q.Path,"entries":out}) })
	mux.HandleFunc("/api/read",func(w http.ResponseWriter,r *http.Request){ if !auth(w,r) { return }; var q request; if err:=json.NewDecoder(io.LimitReader(r.Body,4096)).Decode(&q); err!=nil { writeJSON(w,400,map[string]string{"error":"invalid request"}); return }; p,err:=safePath(q.Path); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }; info,err:=os.Stat(p); if err!=nil || info.IsDir() || info.Size()>1_000_000 { writeJSON(w,400,map[string]string{"error":"file unavailable, is a folder, or exceeds 1 MB"}); return }; b,err:=os.ReadFile(p); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }; writeJSON(w,200,map[string]string{"path":q.Path,"content":string(b)}) })
	mux.HandleFunc("/api/write",func(w http.ResponseWriter,r *http.Request){ if !auth(w,r) { return }; var q request; if err:=json.NewDecoder(io.LimitReader(r.Body,1_100_000)).Decode(&q); err!=nil { writeJSON(w,400,map[string]string{"error":"invalid request"}); return }; if !q.Confirm { writeJSON(w,403,map[string]string{"error":"explicit confirmation is required"}); return }; if len(q.Content)>1_000_000 { writeJSON(w,413,map[string]string{"error":"file exceeds 1 MB"}); return }; p,err:=safePath(q.Path); if err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }; if err=os.MkdirAll(filepath.Dir(p),0700); err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }; if err=os.WriteFile(p,[]byte(q.Content),0600); err!=nil { writeJSON(w,400,map[string]string{"error":err.Error()}); return }; writeJSON(w,200,map[string]any{"saved":true,"path":q.Path}) })
	server:=&http.Server{Addr:listenAddr,Handler:mux}
	ln,err:=net.Listen("tcp4",listenAddr); if err!=nil { log.Fatal(err) }; log.Fatal(server.Serve(ln))
}
func cors(w http.ResponseWriter,r *http.Request) {
	if r.Header.Get("Origin")==appOrigin { w.Header().Set("Access-Control-Allow-Origin",appOrigin); w.Header().Set("Vary","Origin") }
	w.Header().Set("Access-Control-Allow-Methods","GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers","Content-Type, X-ANUBIS-Token")
	if r.Header.Get("Access-Control-Request-Private-Network") == "true" { w.Header().Set("Access-Control-Allow-Private-Network", "true") }
	w.Header().Set("Content-Type","application/json")
}
func writeJSON(w http.ResponseWriter,status int,v any) { w.WriteHeader(status); _=json.NewEncoder(w).Encode(v) }
