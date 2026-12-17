package main

import (
 "errors"
 "fmt"
 "os"
 "path/filepath"
 "strings"
)

var protectedFileParts = map[string]bool{
 "windows":true, "program files":true, "program files (x86)":true,
 "programdata":true, "appdata":true, "$recycle.bin":true,
 "system volume information":true, "recovery":true,
}

func discoverFileRoots() []string {
 home, _ := os.UserHomeDir()
 roots := []string{}
 for _, name := range []string{"Desktop","Downloads","Documents","Pictures","Videos","Music"} {
  path := filepath.Join(home,name)
  if info, err := os.Stat(path); err == nil && info.IsDir() { roots = append(roots,path) }
 }
 roots = append(roots,workspace())
 for letter := 'A'; letter <= 'Z'; letter++ {
  path := string(letter)+":"+string(os.PathSeparator)
  if info, err := os.Stat(path); err == nil && info.IsDir() { roots = append(roots,path) }
 }
 seen := map[string]bool{}
 result := []string{}
 for _, path := range roots {
  key := strings.ToLower(filepath.Clean(path))
  if !seen[key] { seen[key]=true; result=append(result,filepath.Clean(path)) }
 }
 return result
}

func resolveFilePath(raw string) (string,error) {
 raw = strings.TrimSpace(strings.Trim(raw,"\""))
 if raw == "" { return "",errors.New("a file or folder path is required") }
 home,_ := os.UserHomeDir()
 path := filepath.Clean(filepath.FromSlash(raw))
 if !filepath.IsAbs(path) {
  first := strings.ToLower(strings.Split(path,string(os.PathSeparator))[0])
  switch first {
  case "desktop","downloads","documents","pictures","videos","music":
   path = filepath.Join(home,path)
  case "workspace","anubis workspace":
   path = filepath.Join(workspace(),strings.TrimLeft(path,string(os.PathSeparator)))
  default:
   path = filepath.Join(workspace(),path)
  }
 }
 full,err := filepath.Abs(path)
 if err != nil { return "",err }
 volume := filepath.VolumeName(full)
 if volume == "" { return "",errors.New("path must be on a local Windows drive") }
 relative := strings.TrimPrefix(full,volume)
 for _,part := range strings.Split(strings.Trim(relative,string(os.PathSeparator)),string(os.PathSeparator)) {
  if protectedFileParts[strings.ToLower(part)] { return "",errors.New("protected Windows and application folders are not accessible") }
 }
 current := volume+string(os.PathSeparator)
 for _,part := range strings.Split(strings.Trim(relative,string(os.PathSeparator)),string(os.PathSeparator)) {
  if part == "" || part == "." { continue }
  current = filepath.Join(current,part)
  if info,e := os.Lstat(current); e == nil && info.Mode()&os.ModeSymlink != 0 { return "",errors.New("symbolic links are blocked for file operations") }
 }
 return full,nil
}

func isDriveRoot(path string) bool {
 clean := filepath.Clean(path)
 return strings.EqualFold(clean,filepath.VolumeName(clean)+string(os.PathSeparator))
}

func humanBytes(size int64) string {
 if size < 1024 { return fmt.Sprintf("%d B",size) }
 value := float64(size)
 for _,unit := range []string{"KB","MB","GB","TB"} {
  value /= 1024
  if value < 1024 { return fmt.Sprintf("%.1f %s",value,unit) }
 }
 return fmt.Sprintf("%.1f PB",value)
}
