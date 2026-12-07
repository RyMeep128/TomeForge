import { chromium } from 'playwright';

export const MAX_COVER_BYTES = 12 * 1024 * 1024;
export function coverImageInfo(bytes: Buffer): { extension: 'png'|'jpg'|'webp'; width:number; height:number } {
  if (!bytes.length || bytes.length > MAX_COVER_BYTES) throw new Error('Choose a PNG, JPEG, or WebP image smaller than 12 MB.');
  let extension:'png'|'jpg'|'webp',width=0,height=0;
  if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR'){
    extension='png';width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);
  }else if(bytes.length>4&&bytes[0]===255&&bytes[1]===216){
    extension='jpg';let offset=2;
    while(offset+4<=bytes.length){
      if(bytes[offset]!==255)break;
      while(bytes[offset]===255)offset++;
      const marker=bytes[offset++]!;
      if(marker===217||marker===218)break;
      if(marker===1||marker>=208&&marker<=215)continue;
      if(offset+2>bytes.length)break;
      const length=bytes.readUInt16BE(offset);if(length<2||offset+length>bytes.length)break;
      if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)&&length>=7){height=bytes.readUInt16BE(offset+3);width=bytes.readUInt16BE(offset+5);break;}
      offset+=length;
    }
  }else if(bytes.length>=30&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
    extension='webp';const chunk=bytes.toString('ascii',12,16);
    if(chunk==='VP8X'){if(bytes[20]!&2)throw new Error('Choose a still cover image rather than an animated WebP.');width=bytes.readUIntLE(24,3)+1;height=bytes.readUIntLE(27,3)+1;}
    else if(chunk==='VP8L'&&bytes[20]===47){const bits=bytes.readUInt32LE(21);width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;}
    else if(chunk==='VP8 '&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42){width=bytes.readUInt16LE(26)&0x3fff;height=bytes.readUInt16LE(28)&0x3fff;}
  }else throw new Error('Choose a PNG, JPEG, or WebP image. PDF and SVG files are not cover images.');
  if(!width||!height||width>10000||height>10000||width*height>25_000_000)throw new Error('Choose an image up to 10,000 pixels per side and 25 megapixels.');
  return {extension,width,height};
}
export async function validateCoverImage(bytes: Buffer) {
  const info=coverImageInfo(bytes),browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage();
    const uri=`data:image/${info.extension==='jpg'?'jpeg':info.extension};base64,${bytes.toString('base64')}`;
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const decoded=await Promise.race([
        page.evaluate(async src=>{const image=new Image();image.src=src;await image.decode();return {width:image.naturalWidth,height:image.naturalHeight};},uri),
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('Image decoding timed out')),10000);}),
      ]);
      if(!(decoded.width===info.width&&decoded.height===info.height)&&!(decoded.width===info.height&&decoded.height===info.width))throw new Error('Image dimensions do not match its header');
      info.width=decoded.width;info.height=decoded.height;
    }finally{if(timer)clearTimeout(timer);}
    return info;
  }catch{throw new Error('This image could not be read. Try exporting it again as PNG or JPEG.');}
  finally{await browser.close();}
}
