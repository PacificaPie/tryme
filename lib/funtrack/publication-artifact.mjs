import { HTML_MAX_BYTES, COVER_MAX_BYTES } from './limits.mjs';
import {fail,eventId,htmlSource,coverType} from './rules.mjs';

// Both initial publication and version updates use exactly the same validation.
// Legacy files are bounded in memory; validated multipart artifacts are referenced without copying.
export async function publicationArtifact(form,source,ownerId,getBuildArtifact,getUploadArtifact){
  let gameBytes=null,coverBytes=null,coverMime=null,provenanceJSON=null;
  let uploaded=null;
  const rawUploadId=form.get('uploadId'),uploadId=typeof rawUploadId==='string'&&rawUploadId?eventId(rawUploadId):null;
  if(rawUploadId&&typeof rawUploadId!=='string')fail(422,'INVALID_UPLOAD_ID','上传记录无效');
  const rawBuildId=form.get('buildId'),buildId=typeof rawBuildId==='string'&&rawBuildId?eventId(rawBuildId):null;
  if(rawBuildId&&typeof rawBuildId!=='string')fail(422,'INVALID_BUILD_ID','构建任务标识无效');
  if(buildId&&source!=='html')fail(422,'INVALID_BUILD_SOURCE','构建产物须发布为站内作品');
  if(uploadId&&(source!=='html'||buildId||form.has('file')))fail(422,'AMBIGUOUS_UPLOAD_SOURCE','请选择一种文件来源');
  if(source==='html'){
    if(uploadId){
      if(!getUploadArtifact)fail(503,'LARGE_UPLOAD_DISABLED','分片上传尚未开放');
      uploaded=await getUploadArtifact(uploadId,ownerId);
    }else if(buildId){
      if(form.has('file'))fail(422,'AMBIGUOUS_BUILD_SOURCE','构建产物和本地文件不能同时发布');
      const artifact=await getBuildArtifact(buildId,ownerId);gameBytes=artifact.bytes;provenanceJSON=JSON.stringify(artifact.provenance);
      if(artifact.uploadId){const {bytes,provenance,...stored}=artifact;uploaded=stored;}
    }else{
      const file=form.get('file');if(!file||typeof file==='string')fail(422,'FILE_REQUIRED','请选择 HTML 文件');
      if(file.size>HTML_MAX_BYTES)fail(413,'HTML_TOO_LARGE','HTML 文件必须在 16 MiB 以内');
      gameBytes=new Uint8Array(await file.arrayBuffer());htmlSource(gameBytes,file.type,file.name);
    }
  }
  const cover=form.get('cover');
  if(cover&&typeof cover!=='string'&&cover.size){
    if(cover.size>COVER_MAX_BYTES)fail(413,'COVER_TOO_LARGE','封面须在 4 MiB 以内');
    coverBytes=new Uint8Array(await cover.arrayBuffer());coverMime=coverType(coverBytes,cover.type);
  }
  if(typeof cover==='string'&&cover)fail(422,'INVALID_COVER','封面须为图片文件');
  return {gameBytes,coverBytes,coverMime,provenanceJSON,buildId,...uploaded};
}
