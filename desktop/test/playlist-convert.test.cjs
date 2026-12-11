const test = require('node:test'); const assert = require('node:assert/strict');
const {parseSource, splitTitle, soundcloudTrack, score} = require('../playlist-convert.cjs');
const bp = (artists, title, mix, remixers = []) => ({artists, title, mix, remixers});

test('reconoce enlaces de Spotify y SoundCloud', () => {
  assert.deepEqual(parseSource('https://open.spotify.com/intl-es/playlist/37i9dQZF1DWXCzcvFxzeno?si=x'), {service: 'spotify', type: 'playlist', id: '37i9dQZF1DWXCzcvFxzeno'});
  assert.deepEqual(parseSource('spotify:album:abc123'), {service: 'spotify', type: 'album', id: 'abc123'});
  assert.equal(parseSource('https://soundcloud.com/user-501474333/sets/acidrebels').service, 'soundcloud');
  assert.equal(parseSource('https://www.beatport.com/track/x/1'), null);
});
test('limpia títulos de SoundCloud y Spotify (casos reales)', () => {
  assert.deepEqual(splitTitle('Bounce Back - Sped Up'), {title: 'Bounce Back', mix: 'Sped Up'});
  const t = soundcloudTrack({title: 'Premiere: BYØRN - Ragnarok [EXH008]', uploader: 'Techno Germany'}, 1);
  assert.deepEqual([t.artists, t.title], [['BYØRN'], 'Ragnarok']);
  const q = soundcloudTrack({title: 'Activator "Like A Slut" (Jason Cluff Remix)(Preview)(Out Now)', uploader: 'Autektone Records'}, 2);
  assert.deepEqual([q.artists, q.title, q.mix], [['Activator'], 'Like A Slut', 'Jason Cluff Remix']);
  assert.equal(soundcloudTrack({title: 'Adagio For Strings-(AID INDUSTRIAL EDIT) FREE DOWNLOAD', uploader: 'aid_techno'}, 3).title, 'Adagio For Strings');
});
test('puntuación: mismo tema alta, otro artista u otro remix no', () => {
  const src = {artists: ['ASYS'], title: 'Verknipt Nochmal', mix: ''};
  assert.ok(score(src, bp(['A*S*Y*S'], 'Verknipt Nochmal', 'Original Mix')) >= 0.82);
  assert.ok(score(src, bp(['Blindada'], 'Verknipt Nochmal', 'Original Mix')) <= 0.5);
  const remix = {artists: ['TIËSTO'], title: 'LETHAL INDUSTRY', mix: 'HOEHENANGST HT REMIX'};
  assert.ok(score(remix, bp(['Tiesto'], 'Lethal Industry', 'Maddix Extended Remix', ['Maddix'])) < 0.62);
  assert.ok(score({artists: ['Luciid'], title: 'Paro Hour', mix: 'Luciid VIP'}, bp(['Luciid'], 'Paro Hour (Luciid VIP)', 'Original Mix')) >= 0.82);
  assert.ok(score({artists: ['Sara Landry'], title: 'Feel 4 U', mix: ''}, bp(['Sara Landry', 'Alt8'], 'Feel 4 U (feat. Saint Monet)', 'Original Mix')) >= 0.82);
});
