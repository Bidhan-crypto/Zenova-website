const {MongoClient}=require('mongodb');
const uri='mongodb+srv://zenovaofficial01_db_user:suchaita@zenova-cluster.r7ujgob.mongodb.net/test';
const c=new MongoClient(uri);
let out='';
const log=(s)=>{out+=s+'\n';process.stdout.write(s+'\n');};
c.connect({serverSelectionTimeoutMS:20000}).then(async x=>{
  const adb=x.db('test');
  // 1) Rent-a-Girlfriend full document (episodes + approval)
  const rg=await adb.collection('animes').findOne({animeId:'rent-a-girlfriend-8d8a11'});
  log('=== RENT-A-GIRLFRIEND DOC ===');
  if(!rg){log('NOT FOUND');x.close();return;}
  log(JSON.stringify(rg,null,1).substring(0,2500));
  // 2) Reproduce getApprovedEpisodeFilter logic manually
  const channelIds=await adb.collection('authorizedchannels').distinct('channelId',{active:true,rightsVerificationStatus:'verified'});
  const now=new Date();
  const authorizedSet=new Set(channelIds.filter(id=>true));
  function pubEp(ep){
    const base=ep.approved===true&&ep.approvalStatus==='approved'&&ep.verificationStatus==='verified'&&ep.publicationStatus==='published';
    if(!base)return false;
    if(!ep.youtubeVideoId)return false;
    return authorizedSet.has(ep.channelId)||(ep.authorizationConfirmed===true&&Boolean(ep.importedBy));
  }
  let pubCount=0;
  (rg.seasons||[]).forEach(s=>{(s.episodes||[]).forEach(e=>{if(pubEp(e))pubCount++;});});
  log('=== PUBLIC EPISODE COUNT (per getApprovedEpisodeFilter): '+pubCount);
  log('authorized channelIds: '+JSON.stringify(channelIds));
  x.close();
  require('fs').writeFileSync('C:/Users/Bidha/AppData/Local/Temp/opencode/diag_out.txt',out);
}).catch(e=>{out+='ERR:'+e.message;require('fs').writeFileSync('C:/Users/Bidha/AppData/Local/Temp/opencode/diag_out.txt',out);});
