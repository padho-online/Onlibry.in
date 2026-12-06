export function instagramSlide(value,cloud){
  try{
    const url=new URL(value);
    const [empty,account,type,action,version,folder,file,...extra]=url.pathname.split('/');
    if(url.origin!=='https://res.cloudinary.com'||url.username||url.password||url.search||url.hash||
       empty||extra.length||account!==cloud||type!=='image'||action!=='upload'||
       !/^v\d+$/.test(version)||folder!=='onlibry-instagram')return null;
    const match=/^([\w-]+)\.(?:jpe?g|png|webp)$/i.exec(file||'');
    return match?{publicId:folder+'/'+match[1],version:version.slice(1)}:null;
  }catch{return null;}
}
