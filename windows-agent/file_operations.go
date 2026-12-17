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


func copyPathForMove(source,destination string) error {
 info,err:=os.Lstat(source);if err!=nil{return err}
 if info.Mode()&os.ModeSymlink!=0{return errors.New("symbolic links cannot be moved")}
 if info.IsDir(){
  if err=os.Mkdir(destination,0700);err!=nil{return err}
  return filepath.WalkDir(source,func(current string,entry os.DirEntry,walkErr error)error{
   if walkErr!=nil{return walkErr}
   if entry.Type()&os.ModeSymlink!=0{return errors.New("symbolic links cannot be moved")}
   relative,e:=filepath.Rel(source,current);if e!=nil{return e}
   target:=filepath.Join(destination,relative)
   if entry.IsDir(){if current!=source{return os.Mkdir(target,0700)};return nil}
   return copySingleFile(current,target)
  })
 }
 return copySingleFile(source,destination)
}
func copySingleFile(source,destination string) error {
 in,err:=os.Open(source);if err!=nil{return err};defer in.Close()
 info,err:=in.Stat();if err!=nil{return err}
 out,err:=os.OpenFile(destination,os.O_CREATE|os.O_EXCL|os.O_WRONLY,info.Mode().Perm());if err!=nil{return err}
 _,copyErr:=io.Copy(out,in);closeErr:=out.Close()
 if copyErr!=nil{_ = os.Remove(destination);return copyErr};if closeErr!=nil{_ = os.Remove(destination);return closeErr}
 _ = os.Chtimes(destination,info.ModTime(),info.ModTime())
 return nil
}
func moveAcrossDrives(source,destination string) error {
 if err:=copyPathForMove(source,destination);err!=nil{_ = os.RemoveAll(destination);return err}
 if err:=moveToRecycleBin(source);err!=nil{_ = os.RemoveAll(destination);return fmt.Errorf("copy completed but original could not be moved to Recycle Bin: %w",err)}
 return nil
}
func organizeFileFolder(path string)(string,error){
 info,err:=os.Stat(path);if err!=nil{return "",err};if !info.IsDir(){return "",errors.New("organize target must be a folder")}
 categories:=map[string]string{
  ".pdf":"PDFs",".doc":"Documents",".docx":"Documents",".txt":"Documents",".rtf":"Documents",".odt":"Documents",
  ".xls":"Spreadsheets",".xlsx":"Spreadsheets",".csv":"Spreadsheets",
  ".ppt":"Presentations",".pptx":"Presentations",
  ".jpg":"Images",".jpeg":"Images",".png":"Images",".gif":"Images",".webp":"Images",".bmp":"Images",".svg":"Images",
  ".mp4":"Videos",".mov":"Videos",".mkv":"Videos",".avi":"Videos",
  ".mp3":"Audio",".wav":"Audio",".m4a":"Audio",".flac":"Audio",
  ".zip":"Archives",".7z":"Archives",".rar":"Archives",".tar":"Archives",".gz":"Archives",
  ".exe":"Installers",".msi":"Installers",".msix":"Installers",
 }
 entries,err:=os.ReadDir(path);if err!=nil{return "",err}
 moved:=0;skipped:=0;created:=map[string]bool{}
 for _,entry:=range entries{
  if entry.IsDir()||entry.Type()&os.ModeSymlink!=0{continue}
  ext:=strings.ToLower(filepath.Ext(entry.Name()));category:=categories[ext];if category==""{category="Other"}
  targetDir:=filepath.Join(path,category)
  if !created[category]{if err:=os.MkdirAll(targetDir,0700);err!=nil{return "",err};created[category]=true}
  destination:=filepath.Join(targetDir,entry.Name())
  if _,err:=os.Lstat(destination);err==nil{skipped++;continue}
  if err:=os.Rename(filepath.Join(path,entry.Name()),destination);err!=nil{skipped++;continue}
  moved++
 }
 return fmt.Sprintf("Organized %d files into %d categories in %s. Skipped: %d (folders, links or conflicts).",moved,len(created),path,skipped),nil
}


func validateMovableTree(path string) error {
 info,err:=os.Lstat(path);if err!=nil{return err}
 if info.Mode()&os.ModeSymlink!=0{return errors.New("symbolic links cannot be moved, renamed or deleted")}
 if !info.IsDir(){return nil}
 return filepath.WalkDir(path,func(current string,entry os.DirEntry,walkErr error)error{
  if walkErr!=nil{return walkErr}
  if current==path{return nil}
  if entry.Type()&os.ModeSymlink!=0{return errors.New("folder contains a symbolic link; operation blocked")}
  if entry.IsDir()&&protectedFileParts[strings.ToLower(entry.Name())]{return errors.New("folder contains a protected Windows or application directory; operation blocked")}
  return nil
 })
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
 case "file_organize":return organizeFileFolder(path)
 case "file_mkdir":
  if isDriveRoot(path){return "",errors.New("cannot create a folder at a drive root")}
  if _,err:=os.Stat(path);err==nil{return "",errors.New("a file or folder already exists at that path")}
  if e:=os.MkdirAll(path,0700);e!=nil{return "",e};return "Created folder: "+path,nil
 case "file_move":
  destination,err:=resolveFilePath(c.Site);if err!=nil{return "",err}
  if isDriveRoot(path)||isDriveRoot(destination){return "",errors.New("drive roots cannot be moved")}
  if err=validateMovableTree(path);err!=nil{return "",err}
  if _,err=os.Lstat(destination);err==nil{return "",errors.New("destination exists; refusing to overwrite")}
  if !strings.EqualFold(filepath.VolumeName(path),filepath.VolumeName(destination)) {
   if err=moveAcrossDrives(path,destination);err!=nil{return "",err}
  } else if err=os.Rename(path,destination);err!=nil{return "",err}
  return "Moved "+path+" → "+destination,nil
 case "file_rename":
  name:=strings.TrimSpace(c.Query)
  if name==""||name=="."||name==".."||filepath.Base(name)!=name||strings.ContainsAny(name,"/\\:"){return "",errors.New("new name must be a single file or folder name")}
  if isDriveRoot(path){return "",errors.New("drive roots cannot be renamed")}
  if err=validateMovableTree(path);err!=nil{return "",err}
  destination:=filepath.Join(filepath.Dir(path),name)
  if _,err=os.Lstat(destination);err==nil{return "",errors.New("another item already uses that name")}
  if err=os.Rename(path,destination);err!=nil{return "",err}
  return "Renamed "+path+" → "+destination,nil
 case "file_delete":
  if isDriveRoot(path){return "",errors.New("drive roots cannot be deleted")}
  if err=validateMovableTree(path);err!=nil{return "",err}
  if err=moveToRecycleBin(path);err!=nil{return "",err}
  return "Moved to Windows Recycle Bin: "+path,nil
 default:return "",errors.New("unsupported file command")
 }
}
