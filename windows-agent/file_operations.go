package main

import (
 "crypto/sha256"
 "errors"
 "fmt"
 "io"
 "os"
 "path/filepath"
 "sort"
 "strings"
)

func listFileFolder(path string)(string,error){
 entries,err:=os.ReadDir(path);if err!=nil{return "",err}
 lines:=[]string{}
 for i,e:=range entries{
  if i>=100{lines=append(lines,"… additional entries omitted");break}
  if protectedFileParts[strings.ToLower(e.Name())]{continue}
  kind:="FILE";size:=int64(0)
  if e.IsDir(){kind="FOLDER"}else if info,x:=e.Info();x==nil{size=info.Size()}
  lines=append(lines,fmt.Sprintf("%s · %s · %s",kind,e.Name(),humanBytes(size)))
 }
 if len(lines)==0{return "Folder is empty or contains only protected entries: "+path,nil}
 return "Contents of "+path+":\n"+strings.Join(lines,"\n"),nil
}

func scanFileFolder(path string)(string,error){
 info,err:=os.Stat(path);if err!=nil{return "",err};if !info.IsDir(){return "",errors.New("scan target must be a folder")}
 type fileInfo struct{path string;size int64}
 files:=[]fileInfo{};var total int64;folders,skipped:=0,0
 err=filepath.WalkDir(path,func(p string,d os.DirEntry,walkErr error)error{
  if walkErr!=nil{skipped++;return nil}
  if d.Type()&os.ModeSymlink!=0{skipped++;if d.IsDir(){return filepath.SkipDir};return nil}
  if d.IsDir()&&p!=path&&protectedFileParts[strings.ToLower(d.Name())]{skipped++;return filepath.SkipDir}
  if d.IsDir(){folders++;return nil}
  item,e:=d.Info();if e!=nil{skipped++;return nil}
  total+=item.Size()
  if len(files)<2000{files=append(files,fileInfo{p,item.Size()})}
  if len(files)>=2000{return filepath.SkipAll}
  return nil
 })
 if err!=nil&&err!=filepath.SkipAll{return "",err}
 sort.Slice(files,func(i,j int)bool{return files[i].size>files[j].size})
 hashes:=map[[32]byte][]string{};checked:=0
 for _,f:=range files{
  if f.size>100*1024*1024||checked>=500{continue}
  file,e:=os.Open(f.path);if e!=nil{skipped++;continue}
  h:=sha256.New();_,e=io.Copy(h,io.LimitReader(file,100*1024*1024+1));_ = file.Close()
  if e!=nil{skipped++;continue}
  var sum [32]byte;copy(sum[:],h.Sum(nil));hashes[sum]=append(hashes[sum],f.path);checked++
 }
 duplicates:=0;for _,group:=range hashes{if len(group)>1{duplicates+=len(group)-1}}
 lines:=[]string{
  "Storage inspection: "+path,
  fmt.Sprintf("Folders: %d · Files inspected: %d · Total size: %s · Skipped: %d",folders,len(files),humanBytes(total),skipped),
  fmt.Sprintf("Exact duplicate files (SHA-256): %d · Files hashed: %d",duplicates,checked),
 }
 if len(files)>0{lines=append(lines,"Largest files:");for i:=0;i<len(files)&&i<5;i++{lines=append(lines,humanBytes(files[i].size)+" · "+files[i].path)}}
 return strings.Join(lines,"\n"),nil
}

func executeFileOperation(command remoteEnvelope)(string,error){
 c:=command.Command.Command
 if c.Type=="file_list"&&strings.TrimSpace(c.App)==""{
  return "Personal folders and detected drives:\n"+strings.Join(discoverFileRoots(),"\n"),nil
 }
 path,err:=resolveFilePath(c.App);if err!=nil{return "",err}
 switch c.Type{
 case "file_list":
  info,e:=os.Stat(path);if e!=nil{return "",e};if !info.IsDir(){return "",errors.New("list target must be a folder")}
  return listFileFolder(path)
 case "file_scan":return scanFileFolder(path)
 case "file_mkdir":
  if isDriveRoot(path){return "",errors.New("cannot create a folder at a drive root")}
  if _,err:=os.Stat(path);err==nil{return "",errors.New("a file or folder already exists at that path")}
  if e:=os.MkdirAll(path,0700);e!=nil{return "",e};return "Created folder: "+path,nil
 case "file_move":
  destination,err:=resolveFilePath(c.Site);if err!=nil{return "",err}
  if isDriveRoot(path)||isDriveRoot(destination){return "",errors.New("drive roots cannot be moved")}
  if _,err=os.Lstat(path);err!=nil{return "",err}
  if _,err=os.Lstat(destination);err==nil{return "",errors.New("destination exists; refusing to overwrite")}
  if err=os.Rename(path,destination);err!=nil{return "",err}
  return "Moved "+path+" → "+destination,nil
 case "file_rename":
  name:=strings.TrimSpace(c.Query)
  if name==""||name=="."||name==".."||filepath.Base(name)!=name||strings.ContainsAny(name,"/\\:"){return "",errors.New("new name must be a single file or folder name")}
  if isDriveRoot(path){return "",errors.New("drive roots cannot be renamed")}
  destination:=filepath.Join(filepath.Dir(path),name)
  if _,err=os.Lstat(destination);err==nil{return "",errors.New("another item already uses that name")}
  if e=os.Rename(path,destination);e!=nil{return "",e}
  return "Renamed "+path+" → "+destination,nil
 case "file_delete":
  if isDriveRoot(path){return "",errors.New("drive roots cannot be deleted")}
  if _,err=os.Lstat(path);err!=nil{return "",err}
  if err=moveToRecycleBin(path);err!=nil{return "",err}
  return "Moved to Windows Recycle Bin: "+path,nil
 default:return "",errors.New("unsupported file command")
 }
}
