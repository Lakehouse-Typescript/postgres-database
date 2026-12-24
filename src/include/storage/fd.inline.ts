import { FileReadV, FileWriteV } from '../../backend/storage/file/fd.ts';
import { Anon_fd_h_241 } from './fd.ts';
import { iovec } from '../system.ts';
import type { File } from './fd.ts';

export function FileRead(file: File, buffer: any, amount: number, offset: number, wait_event_info: number): number {
  const iov = iovec.alloc();
  iov.iov_base = buffer;
  iov.iov_len = amount;
  return FileReadV(file, iov, 1, offset, wait_event_info);
}

export function FileWrite(file: File, buffer: any, amount: number, offset: number, wait_event_info: number): number {
  const iov = iovec.alloc();
  iov.iov_base = buffer;
  iov.iov_len = amount;
  return FileWriteV(file, iov, 1, offset, wait_event_info);
}
