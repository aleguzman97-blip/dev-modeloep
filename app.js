import {createClient} from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm';
import {SUPABASE_URL,SUPABASE_KEY} from './config.js';
const $=id=>document.getElementById(id);
const status=t=>{$('status').textContent=t};
const valid=SUPABASE_KEY.startsWith('sb_publishable_')&&!SUPABASE_URL.includes('TU_PROJECT_REF');
if(!valid){status('Completa config.js antes de iniciar sesión.');$('submit').disabled=true;}else{
const client=createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
$('form').addEventListener('submit',async e=>{e.preventDefault();$('submit').disabled=true;status('Verificando acceso…');try{
const {data,error}=await client.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});$('password').value='';if(error||!data.session)throw new Error('No se pudo iniciar sesión. Verifica tus credenciales.');
const {data:allowed,error:roleError}=await client.rpc('has_active_role',{p_roles:['admin_dienn']});if(roleError||allowed!==true)throw new Error('No se pudo verificar el permiso administrativo.');
$('role').textContent='Rol confirmado: administradora DIENN';$('login').hidden=true;$('workspace').hidden=false;status('');
}catch(e){await client.auth.signOut({scope:'local'});status(e.message||'Error de conexión.');}finally{$('submit').disabled=false;}});
$('logout').addEventListener('click',async()=>{try{await client.auth.signOut({scope:'local'});}finally{$('workspace').hidden=true;$('login').hidden=false;$('password').value='';status('Sesión cerrada.');}});
}
