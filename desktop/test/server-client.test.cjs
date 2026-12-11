const {test}=require('node:test');const assert=require('node:assert/strict');const {ServerLibrary,SpotifySearch}=require('../server-client.cjs');
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
test('el cliente consume solo API y mantiene la subruta de música sin cargar una web',async()=>{const calls=[];const fetcher=async(url,options)=>{calls.push(url);if(url.endsWith('/api/folders'))return json([{name:'Album & one',count:1}]);if(url.endsWith('/api/desktop/state'))return json({hidden:[],orders:{}});if(url.includes('/tracks'))return json([{name:'Song',filename:'Song.mp3',relPath:'Album & one/Song.mp3',url:'/music/Album%20%26%20one/Song.mp3',duration:12}]);throw Error('Unexpected '+url);};const server=new ServerLibrary('https://example.com/wave/',fetcher);await server.loadFolders();const rows=await server.loadFolder('Album & one');assert.equal(rows.length,1);assert.equal(server.tracks.get(rows[0].id).remoteURL,'https://example.com/wave/music/Album%20%26%20one/Song.mp3');assert.ok(calls.every(url=>url.startsWith('https://example.com/wave/api/')));await assert.rejects(server.loadFolder('../private'));});
test('Spotify obtiene un token temporal en el proceso principal, pagina a 10 resultados y no devuelve el token al renderer',async()=>{let issued=0;let calls=[];const server={request:async()=>{issued++;return{access_token:'temporary-test-token',expires_in:3600};}};const spotify=new SpotifySearch(server,async(url,options)=>{calls.push([url,options]);return json({tracks:{items:[{id:'abc',name:'Song',artists:[{name:'Artist'}],album:{name:'Album',images:[]},duration_ms:123000,external_urls:{spotify:'https://open.spotify.com/track/abc'}}],total:30,next:'next'}});});const first=await spotify.search('Artist',0,'ES');const second=await spotify.search('Artist',10,'ES');assert.equal(issued,1);assert.equal(new URL(calls[1][0]).searchParams.get('offset'),'10');assert.equal(new URL(calls[0][0]).searchParams.get('limit'),'10');assert.equal(first.items[0].duration,123);assert.equal(second.next,true);assert.equal(JSON.stringify(first).includes('temporary-test-token'),false);await assert.rejects(spotify.search('x'));});
test('Spotify presenta un error útil ante 403 y elimina la sesión caducada ante 401',async()=>{const server={request:async()=>({access_token:'temporary',expires_in:3600})};const blocked=new SpotifySearch(server,async()=>new Response('Forbidden',{status:403}));await assert.rejects(blocked.search('Song'),/rechazado/);const expired=new SpotifySearch(server,async()=>new Response(null,{status:401}));await assert.rejects(expired.search('Song'),/caducado/);assert.equal(expired.token,null);});
test('playlists ligadas: solo las que tienen fuente, ruta codificada y «ya está en marcha» no es un error',async()=>{
  const calls=[];const server=new ServerLibrary('https://example.com/wave/',async(url,options)=>{calls.push([url,options]);if(url.endsWith('/api/sources'))return json([{folder:'A & B',url:'https://soundcloud.com/a/sets/b'},{folder:'Suelta',url:null}]);if(url.endsWith('/api/playlist/sync'))return json({error:'already_syncing'},409);return json({});});
  assert.deepEqual((await server.sources()).map(s=>s.folder),['A & B']);
  await server.configureSource('A & B',{paused:true,url:'x'});assert.equal(calls[1][0],'https://example.com/wave/api/sources/A%20%26%20B');assert.equal(calls[1][1].method,'PATCH');assert.equal(calls[1][1].body,'{"paused":true}');
  assert.deepEqual(await server.refreshSource('A & B'),{already:true});
  assert.throws(()=>server.configureSource('../x',{paused:true}));
});
test('SoundCloud: el audio pasa por el servidor con token y rango, y solo admite ids numéricos',async()=>{
  const calls=[];const server=new ServerLibrary('https://example.com/wave/',async(url,options)=>{calls.push([url,options]);if(url.endsWith('/api/playlist/download'))return json({error:'already_syncing'},409);if(url.includes('/set/'))return json({error:'not_available'},404);return json({results:[]});},()=>'device-token');
  await server.soundcloudSearch(' hard techno & co ');assert.equal(calls[0][0],'https://example.com/wave/api/soundcloud/search?q=hard%20techno%20%26%20co');
  await server.soundcloudStream('123',{headers:{Range:'bytes=0-'}});assert.equal(calls[1][0],'https://example.com/wave/api/soundcloud/stream/123');assert.deepEqual(calls[1][1].headers,{Range:'bytes=0-',Authorization:'Bearer device-token'});
  assert.equal((await server.soundcloudStream('../state',{})).status,404);assert.equal(calls.length,2);
  await assert.rejects(server.soundcloudSet(9),/no está disponible/);
  assert.deepEqual(await server.soundcloudFollow('https://soundcloud.com/a/sets/b','B'),{already:true});
  assert.equal(JSON.parse(calls.at(-1)[1].body).follow,true);
});
test('canciones de Spotify: sin conexión en el servidor se pide conectar y los demás errores llegan con su mensaje',async()=>{
  const server=new ServerLibrary('https://example.com/wave/',async url=>{if(url.endsWith('/saved'))return json({error:'not_connected',message:'Conecta tu cuenta de Spotify.'},409);if(url.endsWith('/connect'))return json({url:'https://evil.example/'});return json({error:'rate_limited',message:'Spotify está limitando las peticiones.'},429);});
  assert.deepEqual(await server.spotifyTracks('saved'),{needsConnection:true});
  await assert.rejects(server.spotifyTracks('abc123'),/limitando/);
  await assert.rejects(server.spotifyTracks('../x'),/no válida/);
  await assert.rejects(server.spotifyConnectURL(),/página de Spotify/);
});
