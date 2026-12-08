// Uncompressed ZIP: photos are already JPEG compressed. UTF-8 filenames, no paths from user input.
import {crc32} from "node:zlib";
export function photoZip(files:{name:string;bytes:Uint8Array}[]){
 const chunks:Buffer[]=[],directory:Buffer[]=[];let offset=0;
 for(const file of files){
  if(!/^[a-zA-Z0-9._-]+$/.test(file.name))throw new Error("Invalid ZIP entry");
  const name=Buffer.from(file.name),crc=crc32(file.bytes),header=Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt32LE(crc,14);header.writeUInt32LE(file.bytes.length,18);header.writeUInt32LE(file.bytes.length,22);header.writeUInt16LE(name.length,26);
  chunks.push(header,name,Buffer.from(file.bytes));
  const record=Buffer.alloc(46);record.writeUInt32LE(0x02014b50,0);record.writeUInt16LE(20,4);record.writeUInt16LE(20,6);record.writeUInt32LE(crc,16);record.writeUInt32LE(file.bytes.length,20);record.writeUInt32LE(file.bytes.length,24);record.writeUInt16LE(name.length,28);record.writeUInt32LE(offset,42);directory.push(record,name);offset+=30+name.length+file.bytes.length;
 }
 const index=Buffer.concat(directory),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...chunks,index,end]);
}
