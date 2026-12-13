import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{session} from '../worker/google.mjs';
const origin='https://cubing.kiranjoshi.dev';
const secret='test-client-secret', env={GOOGLE_CLIENT_SECRET:secret,APP_ORIGINS:origin,CUBING_SESSION_KEY:'a'.repeat(64)};
const input={sub:'123',proof:'1'.repeat(64)};
const scope='https://www.googleapis.com/auth/drive.appdata';
function call(body,cookie='',headers={},host=origin){
  return new Request(host+'/api/google',{
    method:'POST',headers:{'Content-Type':'application/json',Origin:host,
      'X-Requested-With':'XmlHttpRequest',Cookie:cookie,...headers},
    body:JSON.stringify(body)
  });
}
const exchange={...input,op:'exchange',code:'test-code'};
const renew={...input,op:'renew'};
const verify={...input,op:'verify'};
function google(requests,custom={},sub='123'){
  return async (url,init)=>{
    assert.equal(init.redirect,'manual','Workers must accept the request and never follow redirects');
    if(url.endsWith('userinfo')) {
      assert.equal(init.headers.Authorization,'Bearer short');
      return Response.json({sub,email:'user@example.test',email_verified:true});
    }
    assert.equal(url,'https://oauth2.googleapis.com/token');
    const params=Object.fromEntries(init.body);
    assert.equal(params.client_secret,secret);
    requests.push(params);
    return Response.json({access_token:'short',refresh_token:'long-private',scope,expires_in:3600,...custom});
  };
}
test('Worker exchanges and renews with a sealed, browser-bound cookie, clearing it on logout',async()=>{
  const calls=[],send=google(calls);
  const first=await session(call(exchange),env,send);
  assert.equal(first.status,200);
  assert.equal(calls[0].grant_type,'authorization_code');
  assert.equal(calls[0].redirect_uri,origin);
  assert.equal(first.headers.get('cache-control'),'private, no-store');
  const cookie=first.headers.get('set-cookie');
  assert.match(cookie,/^__Host-cubing-drive=.*; Path=\/; HttpOnly; Secure; SameSite=Strict;/);
  assert.doesNotMatch(cookie,/long-private|test-client-secret/);
  assert.deepEqual(await first.json(),{sub:'123',email:'user@example.test',access:'short',expires:3600});
  const verified=await session(call(verify,cookie),env,send);
  assert.deepEqual(await verified.json(),{verified:true});
  assert.equal(verified.headers.get('set-cookie'),null);
  assert.equal(calls.length,1);
  const renewed=await session(call(renew,cookie),env,google(calls,{refresh_token:undefined}));
  assert.equal(renewed.status,200);
  assert.equal(calls[1].grant_type,'refresh_token');
  assert.equal(calls[1].refresh_token,'long-private');
  assert.equal((await renewed.json()).access,'short');
  const logout=await session(call({op:'logout'},cookie),env,send);
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal(calls.length,2);
});
test('Worker blocks cross-origin requests, mismatched identities, damaged cookies and missing scopes',async()=>{
  const calls=[],send=google(calls);
  const {headers}=await session(call(exchange),env,send);
  const cookie=headers.get('set-cookie');
  for(const req of [call(renew,cookie,{Origin:'https://unrelated.example'}),
    call(renew,cookie,{'X-Requested-With':''}),call(renew,cookie,{},'https://unrelated.example')]) {
    assert.equal((await session(req,env,send)).status,403);
  }
  for(const req of [call(verify),call({...verify,proof:'2'.repeat(64)},cookie),
    call(renew),call(renew,cookie.replace('drive=','drive=X')),
    call({...renew,proof:'2'.repeat(64)},cookie),call({...renew,sub:'234'},cookie)]) {
    assert.equal((await session(req,env,send)).status,401);
  }
  assert.equal(calls.length,1);
  assert.equal((await session(call(exchange),env,google(calls,{scope:'openid'}))).status,403);
  assert.equal((await session(call(exchange),env,google(calls,{},'456'))).status,409);
  const failed=await session(call(renew,cookie),env,async()=>Response.json({error:'invalid_grant'},{status:400}));
  assert.equal(failed.status,401);
  assert.equal(failed.headers.get('set-cookie'),null);
  const missing=await session(call(exchange,cookie),env,google(calls,{refresh_token:undefined}));
  assert.equal(missing.status,422);
  assert.equal(missing.headers.get('set-cookie'),null);
  assert.deepEqual(await missing.json(),{error:'temporaryGrant'});
});
test('renewal can omit unchanged scope, but initial or explicitly reduced grants require Drive',async()=>{
  const calls=[],send=google(calls,{scope:undefined});
  assert.equal((await session(call(exchange),env,send)).status,403);
  const login=await session(call(exchange),env,google(calls));
  const cookie=login.headers.get('set-cookie');
  assert.equal((await session(call(renew,cookie),env,google(calls,{scope:'openid'}))).status,403);
  assert.equal((await session(call(renew,cookie),env,google(calls,{scope:undefined,refresh_token:undefined}))).status,200);
});
test('Worker refuses redirects during token exchange and account verification',async()=>{
  for(const redirectAt of [1,2]){
    let count=0;
    const send=async (url,init)=>{
      if(++count===redirectAt) return Response.redirect('https://example.org/',307);
      return google([])(url,init);
    };
    const response=await session(call(exchange),env,send);
    assert.equal(count,redirectAt);
    assert.equal(response.status,502);
    assert.equal(response.headers.get('set-cookie'),null);
    assert.deepEqual(await response.json(),{});
  }
});
test('Worker reports Google configuration failures without exposing upstream details',async()=>{
  for(const error of ['invalid_client','unauthorized_client','redirect_uri_mismatch']) {
    const response=await session(call(exchange),env,async()=>Response.json(
      {error,error_description:'private upstream detail'},{status:400}));
    assert.equal(response.status,502);
    assert.deepEqual(await response.json(),{error:'configuration'});
  }
});
test('Worker readiness check exposes only availability, and the static app works without secrets',async()=>{
  const status=call({op:'status'});
  assert.equal((await (await worker.fetch(status.clone(),{APP_ORIGINS:origin})).json()).ready,false);
  assert.equal((await (await worker.fetch(status,env)).json()).ready,true);
  assert.equal((await session(call(exchange),{APP_ORIGINS:origin})).status,503);
  const homepage=await worker.fetch(new Request(origin),{ASSETS:{fetch:()=>new Response('cubing.')}});
  assert.equal(await homepage.text(),'cubing.');
});

test("first sign-in verifies Google identity and isolates origins and key changes", async () => {
  const calls = [];
  const send = google(calls);
  const result = await session(call({...exchange, sub: undefined}), env, send);
  const cookie = result.headers.get("set-cookie");
  assert.equal(result.status, 200);
  assert.equal((await result.json()).sub, "123");
  const prod = "https://www.cubing.cc";
  assert.equal((await session(call(renew, cookie, {}, prod), {...env, APP_ORIGINS:prod}, send)).status, 401);
  assert.equal((await session(call(renew, cookie), {...env, CUBING_SESSION_KEY:"b".repeat(64)}, send)).status, 401);
  assert.equal((await session(call(renew, cookie), {...env, CUBING_GOOGLE_CLIENT_ID:"other"}, send)).status, 401);
  assert.equal(calls.length, 1);
  assert.equal((await session(call(renew, cookie), env, google([], {}, "234"))).status, 409);
});

test("session endpoints do not trust unrelated request origins or weak configuration", async () => {
  const status = {op:"status"};
  const weak = {...env, CUBING_SESSION_KEY:"x".repeat(64)};
  assert.equal((await (await session(call(status), weak)).json()).ready,false);
  assert.equal((await session(call(status,"",{},"https://untrusted.workers.dev"),env)).status,403);
  assert.equal((await session(call(status,"",{"Content-Type":"text/plain"}),env)).status,403);
  assert.equal((await session(call({...exchange,proof:null}),env)).status,400);
  assert.equal((await session(call({...renew,sub:undefined}),env)).status,400);
});
