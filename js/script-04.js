
(function(){
const HOLD_MS=900;let holdTimer=null,holding=false;
const hint=()=>document.getElementById('androidLongBackHint'),prompt=()=>document.getElementById('appExitPrompt');
function showHint(on){const e=hint();if(e)e.style.display=on?'block':'none';}
function nativeExit(){
try{if(window.Android&&typeof window.Android.closeApp==='function'){window.Android.closeApp();return true;}}catch(e){}
try{if(window.AndroidInterface&&typeof window.AndroidInterface.closeApp==='function'){window.AndroidInterface.closeApp();return true;}}catch(e){}
try{if(window.App&&typeof window.App.exitApp==='function'){window.App.exitApp();return true;}}catch(e){}
try{if(window.Capacitor&&window.Capacitor.Plugins&&window.Capacitor.Plugins.App&&typeof window.Capacitor.Plugins.App.exitApp==='function'){window.Capacitor.Plugins.App.exitApp();return true;}}catch(e){}
try{if(window.webkit&&window.webkit.messageHandlers&&window.webkit.messageHandlers.closeApp){window.webkit.messageHandlers.closeApp.postMessage('close');return true;}}catch(e){}
return false;}
function closePrompt(){const e=prompt();if(e)e.style.display='none';document.body.style.overflow='';}
function requestExitPrompt(){const e=prompt();if(!e)return;e.style.display='flex';document.body.style.overflow='hidden';setTimeout(()=>document.getElementById('appExitCancelBtn')?.focus(),0);}
function confirmExit(){closePrompt();if(nativeExit())return;try{window.close();}catch(e){}}
document.getElementById('appExitCancelBtn')?.addEventListener('click',closePrompt);
document.getElementById('appExitConfirmBtn')?.addEventListener('click',confirmExit);
prompt()?.addEventListener('click',e=>{if(e.target===prompt())closePrompt();});
window.requestAppExitPrompt=requestExitPrompt;window.confirmAppExit=confirmExit;window.handleAndroidBackPress=requestExitPrompt;window.handleAndroidBackGesture=requestExitPrompt;
window.addEventListener('androidBackPress',requestExitPrompt);window.addEventListener('androidBackGesture',requestExitPrompt);window.addEventListener('androidLongBack',requestExitPrompt);
document.addEventListener('touchstart',function(e){const t=e.touches&&e.touches[0];if(!t)return;if(t.clientX<28){holding=true;showHint(true);holdTimer=setTimeout(()=>{if(holding){holding=false;showHint(false);requestExitPrompt();}},HOLD_MS);}},{passive:true});
document.addEventListener('touchend',function(){holding=false;showHint(false);if(holdTimer){clearTimeout(holdTimer);holdTimer=null;}},{passive:true});
document.addEventListener('touchcancel',function(){holding=false;showHint(false);if(holdTimer){clearTimeout(holdTimer);holdTimer=null;}},{passive:true});
window.addEventListener('beforeunload',function(){if(holdTimer)clearTimeout(holdTimer);});window.forceCloseApp=confirmExit;
})();


        // --- Google Drive JSON backup (backup-only; no record-level synchronization) ---
        // OAuth access tokens are held in memory only and are never written to localStorage.
        // APP OWNER SETUP (one time): place the Google OAuth Web Client ID here.
        // This is a public OAuth client ID, NOT a client secret. Teachers never enter it.
        // Authorized JavaScript origin for the hosted app (Google Cloud Console must match exactly).
        const DRIVE_ALLOWED_WEB_ORIGIN = 'https://cirej1124.github.io';
        const DRIVE_OAUTH_CLIENT_ID = '871227734635-jcbf8qcqvq2i84pbsqsq3uhp06uvifqi.apps.googleusercontent.com';
        const DRIVE_ANDROID_OAUTH_CLIENT_ID = '871227734635-47dpiup2iho5n55ougp88pva42gck10m.apps.googleusercontent.com';
        const DRIVE_DESKTOP_OAUTH_CLIENT_ID = '871227734635-p9v23kbn39m4qogigv5kb23df63vq1g3.apps.googleusercontent.com';
        // Android and Windows native client IDs are reserved for their platform-native OAuth bridges; never send a client secret from this HTML.
        const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
        const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
        const DRIVE_SCOPE = 'openid email https://www.googleapis.com/auth/drive.file';
        const DRIVE_AUTO_INTERVAL_MS = 15 * 60 * 1000;
        let driveTokenClient = null;
        let driveAccessToken = null;
        let driveTokenExpiresAt = 0;
        let driveUserEmail = '';
        let driveBackupFolderId = '';
        let driveAuthPromise = null;
        let driveAutoBackupBusy = false;

        function driveStatus(message, isError=false) {
            const el=document.getElementById('driveConnectionStatus');
            if(el){el.textContent=message;el.className='text-[11px] '+(isError?'text-rose-700':'text-slate-600');}
        }
        function driveLoadSettings(){
            try{
                const enabled=localStorage.getItem('estudata_drive_auto_backup')!=='0';
                const check=document.getElementById('driveAutoBackupEnabled'); if(check) check.checked=enabled;
                if(!DRIVE_OAUTH_CLIENT_ID || DRIVE_OAUTH_CLIENT_ID.includes('PASTE_YOUR_'))
                    driveStatus('Google Drive setup is awaiting the app owner’s one-time OAuth configuration. Local saving remains active.');
            }catch(e){}
        }
        function driveSetAutoBackup(enabled){
            try{localStorage.setItem('estudata_drive_auto_backup',enabled?'1':'0');}catch(e){}
            if(enabled){
                if(driveAccessToken && driveTokenExpiresAt>Date.now()) driveScheduleAutoBackup(true);
                else driveStatus('Automatic backup is enabled, but connect Google Drive to begin.');
            }else driveStatus(driveAccessToken?'Google Drive connected. Automatic backup is off.':'Automatic Google Drive backup is off.');
        }
        function driveEnsureGIS(){
            return new Promise((resolve,reject)=>{
                if(window.google?.accounts?.oauth2){resolve();return;}
                let script=document.querySelector('script[data-estudata-gis]');
                if(!script){script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.defer=true;script.dataset.estudataGis='1';document.head.appendChild(script);}
                const started=Date.now();
                const poll=()=>{if(window.google?.accounts?.oauth2)resolve();else if(Date.now()-started>15000)reject(new Error('Google sign-in library did not load. Check your internet connection and try again.'));else setTimeout(poll,250);};
                poll();
            });
        }
        async function driveConnect(){
            if(location.protocol==='file:'){
                alert('Google Drive sign-in cannot run from a file:// copy. Open E-Studata from its HTTPS website or an app build with a supported Google sign-in integration. Local saving and JSON backup still work.');
                return;
            }
            // Catch origin_mismatch early and show the exact origin that must be authorized.
            // This check cannot change Google Cloud settings; the app owner must authorize
            // DRIVE_ALLOWED_WEB_ORIGIN on the matching OAuth Web Client in Google Cloud Console.
            if(location.origin !== DRIVE_ALLOWED_WEB_ORIGIN){
                const msg='Google Drive sign-in is blocked because this E-Studata page is running from an unregistered web origin.\n\nActual origin: '+location.origin+'\nRequired authorized JavaScript origin: '+DRIVE_ALLOWED_WEB_ORIGIN+'\n\nIn Google Cloud Console, open the OAuth Web Client used by E-Studata and add the required origin under Authorized JavaScript origins. Do not include a trailing slash. Then reload E-Studata.';
                driveStatus('Google OAuth origin mismatch. Actual origin: '+location.origin,true);
                alert(msg);
                return;
            }
            const clientId=String(DRIVE_OAUTH_CLIENT_ID||'').trim();
            if(!clientId || clientId.includes('PASTE_YOUR_')){
                driveStatus('Google Drive is not configured yet. The app owner must add the OAuth Web Client ID once.',true);
                alert('Google Drive is not configured yet. The app owner must complete the one-time Google OAuth setup.');
                return;
            }
            if(!clientId.endsWith('.apps.googleusercontent.com')){
                driveStatus('The app owner’s Google OAuth Client ID is invalid.',true);
                alert('The Google OAuth Client ID configured in this app is invalid.');
                return;
            }
            try{
                await driveEnsureGIS();
                driveTokenClient=window.google.accounts.oauth2.initTokenClient({
                    client_id:clientId, scope:DRIVE_SCOPE, include_granted_scopes:true,
                    callback:(response)=>{
                        if(response.error){driveStatus('Google authorization failed: '+response.error,true);return;}
                        driveAccessToken=response.access_token;
                        driveTokenExpiresAt=Date.now()+(Number(response.expires_in||3600)*1000);
                        driveFinishConnection().catch(e=>driveStatus('Connected, but account setup failed: '+e.message,true));
                    },
                    error_callback:(error)=>driveStatus('Google sign-in was interrupted: '+(error?.type||'unknown error'),true)
                });
                driveTokenClient.requestAccessToken({prompt:'select_account'});
                driveStatus('Choose your Google account and approve Drive backup access…');
            }catch(e){driveStatus(e.message,true);alert(e.message);}
        }
        async function driveFinishConnection(){
            const r=await fetch('https://www.googleapis.com/oauth2/v3/userinfo',{headers:{Authorization:'Bearer '+driveAccessToken}});
            if(!r.ok) throw new Error('Could not read the signed-in Google account.');
            const user=await r.json(); driveUserEmail=user.email||'';
            if(!driveUserEmail) throw new Error('Google did not return an email address for this account.');
            driveBackupFolderId=await driveGetOrCreateFolder('E-Studata Backups');
            driveStatus('Connected as '+driveUserEmail+'. Personal Google Drive backup is ready.');
            const btn=document.getElementById('driveConnectBtn');if(btn)btn.innerHTML='<i class="fa-solid fa-circle-check mr-1"></i> Connected';
            showToast('Google Drive connected: '+driveUserEmail);
            if(document.getElementById('driveAutoBackupEnabled')?.checked) driveScheduleAutoBackup(true);
        }
        async function driveApi(path,options={}){
            if(!driveAccessToken || driveTokenExpiresAt<Date.now()+30000) throw new Error('Google Drive access has expired. Reconnect Google Drive to continue.');
            const response=await fetch(DRIVE_API_BASE+path,{...options,headers:{Authorization:'Bearer '+driveAccessToken,...(options.headers||{})}});
            if(!response.ok){let detail='';try{detail=(await response.json()).error?.message||'';}catch(e){}throw new Error(detail||('Google Drive request failed ('+response.status+').'));}
            if(response.status===204)return null;
            return response.json();
        }
        async function driveGetOrCreateFolder(name,parentId='root'){
            const q=encodeURIComponent("name='"+name.replace(/'/g,"\\'")+"' and mimeType='application/vnd.google-apps.folder' and trashed=false and '"+parentId+"' in parents");
            const found=await driveApi('/files?q='+q+'&pageSize=100&fields=files(id,name)');
            if(found.files?.length) return found.files[0].id;
            const created=await driveApi('/files',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,mimeType:'application/vnd.google-apps.folder',parents:[parentId]})});
            if(!created.id)throw new Error('Google Drive did not return a backup folder ID.');
            return created.id;
        }
        function driveTeacherFolderName(){
            const profile=appData?.teacherProfile||appData?.settings?.teacherProfile||{};
            const raw=profile.email||profile.emailAddress||driveUserEmail||'Teacher';
            return 'Teacher-'+String(raw).toLowerCase().replace(/[^a-z0-9@._-]+/g,'-').slice(0,100);
        }
        async function driveGetTeacherFolder(){
            if(!driveBackupFolderId) driveBackupFolderId=await driveGetOrCreateFolder('E-Studata Backups');
            return driveGetOrCreateFolder(driveTeacherFolderName(),driveBackupFolderId);
        }
        async function driveUploadJson(kind='manual'){
            const saved=await saveToStorage();
            if(!saved)throw new Error('Local save could not be verified. Google Drive upload was cancelled.');
            const folderId=await driveGetTeacherFolder();
            const payload=JSON.stringify(appData,null,2);
            const stamp=new Date().toISOString().replace(/[:.]/g,'-');
            const prefix=kind==='automatic'?'E-Studata-Auto-Backup-':'E-Studata-Manual-Backup-';
            const filename=prefix+stamp+'.json';
            const metadata={name:filename,mimeType:'application/json',parents:[folderId],description:'E-Studata '+kind+' JSON backup; teacher account '+driveUserEmail};
            const contentBlob=new Blob([payload],{type:'application/json;charset=UTF-8'});
            // Use a resumable session so large gradebooks containing ADM photos/MOVs
            // are not limited to Drive's small-file multipart upload path.
            const startResponse=await fetch(DRIVE_UPLOAD_BASE+'/files?uploadType=resumable&fields=id,name,size,createdTime',{method:'POST',headers:{Authorization:'Bearer '+driveAccessToken,'Content-Type':'application/json; charset=UTF-8','X-Upload-Content-Type':'application/json','X-Upload-Content-Length':String(contentBlob.size)},body:JSON.stringify(metadata)});
            if(!startResponse.ok){let detail='';try{detail=(await startResponse.json()).error?.message||'';}catch(e){}throw new Error(detail||('Could not start Google Drive upload ('+startResponse.status+').'));}
            const uploadUrl=startResponse.headers.get('Location');
            if(!uploadUrl)throw new Error('Google Drive did not return a resumable upload URL.');
            const response=await fetch(uploadUrl,{method:'PUT',headers:{Authorization:'Bearer '+driveAccessToken,'Content-Type':'application/json'},body:contentBlob});
            if(!response.ok){let detail='';try{detail=(await response.json()).error?.message||'';}catch(e){}throw new Error(detail||('Google Drive upload failed ('+response.status+').'));}
            const uploaded=await response.json();
            if(!uploaded.id)throw new Error('Google Drive did not confirm the uploaded file.');
            // Verify the actual uploaded bytes before reporting success or rotating old automatic files.
            const verify=await fetch(DRIVE_API_BASE+'/files/'+encodeURIComponent(uploaded.id)+'?alt=media',{headers:{Authorization:'Bearer '+driveAccessToken}});
            if(!verify.ok)throw new Error('Upload completed, but verification download failed. Existing backups were left untouched.');
            const verifiedText=await verify.text();
            if(verifiedText!==payload)throw new Error('Uploaded backup did not match the local JSON. Existing backups were left untouched.');
            if(kind==='automatic') await driveRotateAutomaticBackups(folderId,uploaded.id);
            try{localStorage.setItem('estudata_drive_last_backup_at',String(Date.now()));}catch(e){}
            return uploaded;
        }
        async function driveRotateAutomaticBackups(folderId,newId){
            const q=encodeURIComponent("'"+folderId+"' in parents and trashed=false and name contains 'E-Studata-Auto-Backup-'");
            const result=await driveApi('/files?q='+q+'&pageSize=100&orderBy=createdTime desc&fields=files(id,name,createdTime)');
            const files=result.files||[];
            const keep=files.filter(f=>f.id===newId || f.name?.startsWith('E-Studata-Auto-Backup-')).slice(0,7);
            const keepIds=new Set(keep.map(f=>f.id));
            for(const f of files){if(!keepIds.has(f.id) && f.name?.startsWith('E-Studata-Auto-Backup-')){try{await driveApi('/files/'+encodeURIComponent(f.id),{method:'DELETE'});}catch(e){console.warn('Old automatic backup could not be rotated:',e);}}}
        }
        async function driveBackupNow(kind='manual'){
            try{
                if(!driveAccessToken || driveTokenExpiresAt<Date.now()+30000){alert('Connect Google Drive first.');return;}
                driveAutoBackupBusy=true;
                driveStatus('Uploading and verifying your JSON backup…');
                const file=await driveUploadJson(kind);
                driveStatus('Backup verified in Google Drive: '+file.name);
                showToast('Google Drive backup uploaded and verified.');
                await driveListBackups(false);
            }catch(e){driveStatus(e.message,true);alert('Google Drive backup failed: '+e.message);}
            finally{driveAutoBackupBusy=false;}
        }
        function driveScheduleAutoBackup(force=false){
            if(!document.getElementById('driveAutoBackupEnabled')?.checked || !driveAccessToken || driveAutoBackupBusy)return;
            let last=0;try{last=Number(localStorage.getItem('estudata_drive_last_backup_at')||0);}catch(e){}
            if(!force && Date.now()-last<DRIVE_AUTO_INTERVAL_MS)return;
            driveAutoBackupBusy=true;
            setTimeout(async()=>{
                try{
                    if(!navigator.onLine) return;
                    if(!driveAccessToken || driveTokenExpiresAt<Date.now()+30000){driveStatus('Automatic backup is paused. Reconnect Google Drive when ready.');return;}
                    driveStatus('Automatic Google Drive backup is uploading…');
                    const file=await driveUploadJson('automatic');
                    driveStatus('Automatic backup verified: '+file.name);
                }catch(e){driveStatus('Automatic backup paused: '+e.message,true);}
                finally{driveAutoBackupBusy=false;}
            },force?500:2500);
        }
        async function driveListBackups(showMessage=true){
            try{
                if(!driveAccessToken || driveTokenExpiresAt<Date.now()+30000)throw new Error('Connect Google Drive first.');
                const folderId=await driveGetTeacherFolder();
                const q=encodeURIComponent("'"+folderId+"' in parents and trashed=false and mimeType!='application/vnd.google-apps.folder'");
                const result=await driveApi('/files?q='+q+'&pageSize=100&orderBy=createdTime desc&fields=files(id,name,size,createdTime,mimeType)');
                const box=document.getElementById('driveBackupList');if(!box)return;
                box.classList.remove('hidden');
                const files=(result.files||[]).filter(f=>f.name?.endsWith('.json'));
                if(!files.length){box.innerHTML='<p class="text-xs text-slate-500">No E-Studata backups were found in this Google account yet.</p>';return;}
                box.innerHTML='<p class="text-xs font-bold text-slate-800">Available backups — '+driveUserEmail+'</p>'+files.map(f=>{
                    const date=f.createdTime?new Date(f.createdTime).toLocaleString(): 'Date unavailable';
                    const size=f.size?Math.max(1,Math.round(Number(f.size)/1024))+' KB':'Size unavailable';
                    return `<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-slate-100 py-2"><div class="min-w-0"><p class="text-xs font-semibold text-slate-800 break-all">${driveEscapeHtml(f.name)}</p><p class="text-[10px] text-slate-500">${driveEscapeHtml(date)} · ${driveEscapeHtml(size)}</p></div><button onclick="driveRestoreBackup('${String(f.id).replace(/[^a-zA-Z0-9_-]/g,'')}')" class="shrink-0 px-3 py-2 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 text-xs font-bold">Restore to This Device</button></div>`;
                }).join('');
                if(showMessage)driveStatus(files.length+' backup file(s) found in Google Drive. Choose one to restore manually.');
            }catch(e){driveStatus(e.message,true);if(showMessage)alert(e.message);}
        }
        function driveEscapeHtml(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
        async function driveRestoreBackup(fileId){
            if(!fileId || !confirmDangerousDelete('Restore this Google Drive backup to this device? Your current local records will first be saved as a pre-restore recovery snapshot.'))return;
            try{
                if(!driveAccessToken || driveTokenExpiresAt<Date.now()+30000)throw new Error('Reconnect Google Drive before restoring.');
                driveStatus('Downloading selected backup…');
                const response=await fetch(DRIVE_API_BASE+'/files/'+encodeURIComponent(fileId)+'?alt=media',{headers:{Authorization:'Bearer '+driveAccessToken}});
                if(!response.ok)throw new Error('Could not download the selected backup ('+response.status+').');
                const parsed=JSON.parse(await response.text());
                if(!parsed || !Array.isArray(parsed.classes))throw new Error('The selected file is not a valid E-Studata JSON backup.');
                const currentPayload=JSON.stringify(appData);
                if(!currentPayload || currentPayload.length<10)throw new Error('Current local data could not be verified; restore was cancelled.');
                await saveLocalSnapshot(currentPayload,'pre-restore');
                appData=parsed;normalizeAppData();appData._savedAt=Date.now();
                const saved=await saveToStorage();
                if(!saved)throw new Error('Restored data could not be confirmed in local storage. The pre-restore snapshot was retained.');
                renderClassSelect();updateHeaderUI();renderActiveTab();
                driveStatus('Selected backup restored to this device.');
                showToast('Google Drive backup restored successfully.');
                closeModal('cloudSyncModal');
            }catch(e){driveStatus(e.message,true);alert('Restore failed: '+e.message);}
        }
        document.addEventListener('DOMContentLoaded',driveLoadSettings);
        window.addEventListener('online',()=>{if(document.getElementById('driveAutoBackupEnabled')?.checked)driveScheduleAutoBackup(true);});

