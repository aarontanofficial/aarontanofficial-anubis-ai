//go:build windows

package main

import (
 "errors"
 "syscall"
 "unsafe"
)

type shellFileOperation struct {
 hwnd uintptr
 operation uint32
 from *uint16
 to *uint16
 flags uint16
 aborted int32
 mappings uintptr
 progressTitle *uint16
}

func moveToRecycleBin(path string) error {
 from,err:=syscall.UTF16FromString(path)
 if err == nil { from = append(from,0) }
 if err!=nil{return err}
 op:=shellFileOperation{
  operation:3,
  from:&from[0],
  flags:0x0040|0x0010|0x0004|0x0400,
 }
 shell:=syscall.NewLazyDLL("shell32.dll")
 proc:=shell.NewProc("SHFileOperationW")
 result,_,callErr:=proc.Call(uintptr(unsafe.Pointer(&op)))
 if result!=0{return errors.New("Windows could not move the item to the Recycle Bin")}
 if op.aborted!=0{return errors.New("Recycle Bin operation was cancelled")}
 if callErr!=syscall.Errno(0) && callErr!=nil { /* SHFileOperation reports success through its return value. */ }
 return nil
}
