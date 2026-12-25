# «Mix de mal genio»: las 17 canciones no encontradas

Revisión del 21-12-2026, solo lectura. Playlist de Spotify `4cvBJsThmxTrMxZevULb49` (50 canciones).

## Actualización: las 7 que quedan tras la resincronización

El trabajo `59d8d830` terminó (50/50) con 7 sin encontrar, las mismas que se habían previsto abajo. Para cada una se buscó en Beatport con variantes de título, mezcla y artista: por ejemplo «Polska Jumpstyle VIP Mix», «Jumpstyle VIP», «Loic-D», «Loïc D», «P(ush) Tempo», «GET THE F*CK OUT», «GTFO», «Sleep Walking», «Airbender VIP» y «Last Airbender SLVL». También se recorrió el catálogo de cada artista con búsquedas «<artista>», «<artista> remix» y «<artista> hard techno», quedándose con los resultados donde el artista o remixer es exactamente ese. En SoundCloud se miraron además las cuentas de los artistas (`users/<id>/tracks`).

| Canción | ¿Está en Beatport con otro nombre? | SoundCloud | Conclusión |
|---|---|---|---|
| Mr. Polska… – POLSKA JUMPSTYLE VIP (155) | **No.** Beatport tiene *POLSKA JUMPSTYLE* Original Mix (140 s) y Dead X Remix (165 s), pero ninguna VIP. En el catálogo de Mr. Polska (unas 40 pistas) no hay otra cosa parecida | DRM (cuenta `mrpolska`) | No se puede bajar. El Original Mix es otra versión y no hay que aceptarlo |
| Loic D – Sound Of Destruction (214,5) | **No.** El catálogo de Loic D en Beatport es de 2010–2012 (*Greed of Sound*, *D-Struction* de 399 s, *Melody of World*…). La pista es de 2023 según SoundCloud. Las *Sound of Destruction* de Beatport son de The Cult y de Hardstyle Criminals | DRM (`loicd-sc`) | No se puede bajar. *D-Struction* es otra canción |
| Toxic Machinery, TITI – Push Tempo (193,5) | **No.** Ninguna búsqueda devuelve pistas de Toxic Machinery ni de TITI: esos artistas no están en Beatport. Solo aparece *Push The Tempo* de Sub Focus, de Volac y de otros | **Ni en SoundCloud.** No está en la búsqueda ni en las cuentas `toxicmachinery`, `toxicmachinery-music` y `titi_techno`. Solo hay edits de terceros (Judgez, Inferlin, Føran) | La búsqueda no falló por el título ni por el artista: la canción no está publicada en ninguno de los dos sitios. Correcto |
| Shogun – CAN YOU FEEL MY HEART (246) | **No.** Shogun no tiene ninguna pista en Beatport. Las *Can You Feel My Heart* que hay son de otros artistas (Unsystematic808 de 250 s, Lana Forrer/Vesanic «HARD TECHNO» de 247 s…) y no deben aceptarse | **Sí, sin DRM**: cuenta `shogunsworld`, «CAN YOU FEEL MY HEART (SHOGUN REMIX) [FREE DL]», **246,0 s** | **Fallo del emparejado por la palabra de versión.** La búsqueda la encuentra, pero `score` = 0 porque «remix» aparece en SoundCloud y no en Spotify. Arreglo: P4 |
| Vieze Asbak – GET THE FUCK OUT (170) | **No.** En el catálogo de Vieze Asbak (unas 40 pistas) no aparece. Hay *Get The Fuck Out* y *GTFO* de otros artistas con duraciones de 162 a 176 s, que no deben aceptarse | DRM (`vieze_asbak`) | No se puede bajar |
| Luciid, Lorenzo Raganzini – Sleepwalking (223,6) | **No.** No aparece en el catálogo de Luciid (unas 54 pistas) ni en el de Raganzini (unas 30). Hay *Sleepwalking* de PKNeer (225 s), de Alibi Music y de otros, que no deben aceptarse | **Ni en SoundCloud con esa duración**: solo `HEX Techno movement` (sello), «Lorenzo Raganzini, Luciid - Sleepwalking [HEX Recordings]», de 331 s. No está en las cuentas de los artistas | La búsqueda sí la encuentra. Se rechaza por la duración (331 frente a 224) y porque el usuario es el sello, aunque los artistas aparezcan en el título («Artista - Título»). Es una versión larga, no la de Spotify. Correcto |
| SLVL – The Last Airbender (VIP) (150,5) | **No.** No aparece en el catálogo de SLVL (unas 50 pistas, entre ellas *Excuse Me*, *SCREECHCORE* y *Check This Out*). Las *The Last Airbender* de Beatport son de GameChops | La de `slvl-music` tiene DRM. **La de `slvlmusic`, «SLVL - Last Airbender (VIP)», dura 150,5 s y no tiene DRM**, pero puntúa 0 | **Fallo del emparejado por el título** (falta «The»). Arreglo: P2. Con P3, la versión con DRM dejaría de ganar |

**En resumen:** ninguna de las 7 está en Beatport con otro título, artista o mezcla. Toxic Machinery, TITI y Shogun no tienen nada en Beatport. Las otras cuatro son de artistas que sí están, pero esas pistas no. Cuatro tienen DRM en SoundCloud y no se pueden bajar: Polska VIP, Sound Of Destruction, Get The Fuck Out y la versión de `slvl-music` de Last Airbender. Push Tempo y Sleepwalking no tienen una versión exacta en ningún sitio. **Solo se pueden recuperar dos, desde SoundCloud y sin DRM:** Last Airbender con P2 (y P3) y Can You Feel My Heart con P4.

## De qué lista se parte

- La lista de 17 sale de `sources.json` → `"Mix de mal genio"` → `unmatched` y del trabajo `f45e1f15` (terminó a las 11:32 UTC).
- **Ese trabajo corrió con el código anterior.** `beatport_match.py` y `spotify_beatport.py` se desplegaron a las 11:33, `soundcloud_match.py` a las 11:34, y el servicio se reinició a las 11:34. Con aquel código, la versión de Beatport con otra duración no se aceptaba.
- A las 11:39 empezó otra sincronización (`59d8d830`). Al revisarla iba por la canción 8 de 50 y ya había bajado de Beatport, en FLAC, *Hard Is Our Way Of Life* y *Tunnel Vision (PSP & PYREZ Remix)*, dos de las 17. Polska Jumpstyle VIP, Sound Of Destruction y Push Tempo seguían sin encontrarse, como se preveía abajo.
- Las búsquedas se hicieron con el código desplegado: `find_on_beatport`, `score`, `exact`, `downloadable`, `soundcloud_match.score` y `find`. No se descargó nada.

## Tabla

Duraciones en segundos. «Exacta» quiere decir dentro de ±5 s de Spotify.

| # | Canción (Spotify, duración) | Beatport | SoundCloud | Motivo del rechazo | ¿Correcto o fallo? | Arreglo propuesto |
|---|---|---|---|---|---|---|
| 1 | Mr. Polska, Natte Visstick, Vieze Asbak – POLSKA JUMPSTYLE VIP (155) | No hay VIP. Solo *POLSKA JUMPSTYLE* Original Mix (140) y Dead X Remix (165) | La exacta está en la cuenta del artista `mrpolska` (155), puntuación 0,98, **con DRM** | Beatport: falta la palabra «vip» y la versión no cuadra, puntuación 0. SoundCloud: la encuentra, pero scdl falla con «This video is DRM protected» | Correcto. No hay una copia sin DRM | Ninguno (sí el aviso de DRM, ver P3) |
| 2 | Fantasm, Chaos Project – Hard Is Our Way Of Life (206,5) | Sí, Original Mix (241,5), 0,98 | Exacta en `kenzo-meservey` (Fantasm), 0,98, **con DRM** | Código viejo: duración distinta → «No está en Beatport». SoundCloud: DRM | Era un fallo, **ya arreglado**: la sincronización de las 11:39 la bajó de Beatport en FLAC | — |
| 3 | Loic D – Sound Of Destruction (214,5) | No. Hay *Sound of Destruction* de The Cult y de Hardstyle Criminals (otros artistas) y *Greed of Sound* de Ronald-V y Loic D (0,80, no exacta) | Exacta en `loicd-sc`, 0,98, **con DRM**. Resubida de `Mr-Killer`, «Sound Of Destruction (Loic - D 2023)», 214,6 s y sin DRM: puntuación 0,43 | Beatport: otros artistas (tope 0,5). *Greed of Sound* no llega a 0,82. SoundCloud: DRM | Correcto. La resubida de un tercero probablemente sea el mismo audio, pero aceptarla abriría la puerta a resubidas equivocadas | Ninguno. Si se quiere, que se elija a mano |
| 4 | Toxic Machinery, TITI – Push Tempo (193,5) | No. Solo *Push The Tempo* de Sub Focus, Volac y otros (0,49) | No está el original. Solo edits de terceros (Judgez, Inferlin, Føran Remix) | Otro artista y otro título | Correcto | — |
| 5 | Restricted, PSP, PYREZ, Nik Sitz – Tunnel Vision (PSP & PYREZ Remix) (187,5) | Sí (288, versión larga), 1,0 | Solo la de REVIVE RECORDS (288). No hay exacta | Código viejo: duración distinta | Era un fallo, **ya arreglado**: bajada de Beatport a las 11:39 | — |
| 6 | SLVL – Excuse Me (191) | Sí, Extended Mix (240), 1,0 | Exacta en `Gearbox Digital` (el sello), **con DRM**. Puntúa 0 porque ni el título ni el usuario nombran a SLVL | Código viejo: duración distinta | Era un fallo, **ya arreglado** con el código nuevo (Beatport más una exacta de SoundCloud si la hubiera; aquí no) | — |
| 7 | DJSM, Samuel Moriero – EMERGENCY (217) | Sí, Extended Mix (266), 1,0 | Solo versiones de 266 y 246. No hay exacta | Código viejo: duración distinta | Era un fallo, **ya arreglado** | — |
| 8 | POLTERGST – Without Me (Nobody) (200) | Sí, *Without Me (Nobody)* (258), 0,98 | Exacta en `poltergst`, 0,98, **con DRM** | Código viejo: duración. SoundCloud: DRM | Era un fallo, **ya arreglado** | — |
| 9 | Shogun – CAN YOU FEEL MY HEART (246) | No, ni buscando por el artista. Las que hay son de otros (Unsystematic808, crypvolk…) | Sí: `SHOGUN`, «CAN YOU FEEL MY HEART (SHOGUN REMIX) [FREE DL]», **246,0 s, sin DRM** | SoundCloud trae la palabra «remix» y Spotify no; `score` devuelve 0 | **Fallo del emparejado**: es la misma pista, del mismo artista y con la misma duración. En Spotify sale sin «(Shogun Remix)» | P4 |
| 10 | KISTENBRÜGGER, Kaai – Touch Me (169,5) | Sí, Extended Mix (216), 1,0 | Exacta en `kistenbruegger`, 0,98, **con DRM** | Código viejo: duración. SoundCloud: DRM | Era un fallo, **ya arreglado** | — |
| 11 | Fantasm, WINSON – SCANDAL ANTHEM (244,5) | Sí, Original Mix (304,5), 0,98 | Exacta en `kenzo-meservey`, 0,98, **con DRM** | Código viejo: duración. SoundCloud: DRM | Era un fallo, **ya arreglado** | — |
| 12 | Vieze Asbak – GET THE FUCK OUT (170) | No. Solo *Get the Fuck Out* de otros artistas | Exacta en `vieze_asbak`, 0,98, **con DRM**. El resto son edits | Beatport: otros artistas. SoundCloud: DRM | Correcto | — |
| 13 | Restricted, Anderex – Kick Drum Talk (227) | Sí, Extended Mix (276), 1,0 | `itsrestricted` (276, sin DRM) y `Garnett37` (240). No hay exacta | Código viejo: duración | Era un fallo, **ya arreglado**. Ojo: aquí aparece el falso positivo de P1 | P1 |
| 14 | Luciid, Lorenzo Raganzini – Sleepwalking (223,6) | No sale ni con «Luciid…», ni con «Lorenzo Raganzini…», ni con «Raganzini Sleepwalking» | Solo `HEX Techno movement` (331, versión larga). No hay exacta | No se encuentra en Beatport. En SoundCloud la duración no coincide | Correcto, salvo que Beatport la tenga con otro nombre (no se ha encontrado) | — |
| 15 | CARV, Intrude – Make My Heart Stop (201) | Sí, Extended Mix (258), 1,0 | `Filth on Acid` (258, Extended). No hay exacta | Código viejo: duración | Era un fallo, **ya arreglado** | — |
| 16 | Marie Vaunt, Yoshiko – That Acid (Yoshiko Remix) (171,4) | Sí, Yoshiko Extended Remix (198), 1,0 | Exacta en `marievaunt`, 1,0, **con DRM** | Código viejo: duración. SoundCloud: DRM | Era un fallo, **ya arreglado** | — |
| 17 | SLVL – The Last Airbender (VIP) (150,5) | No. Solo *The Last Airbender* de GameChops (otro artista) | Exacta en `slvl-music`, 1,0, **con DRM**. Además `slvlmusic`, «SLVL - Last Airbender (VIP)», **150,5 s y sin DRM**: puntuación 0 | SoundCloud: la buena tiene DRM. La copia sin DRM se descarta porque al título le falta «The» | **Fallo del emparejado** | P2 + P3 |

## Recuento

- **10 de 17** (2, 5, 6, 7, 8, 10, 11, 13, 15, 16) **están en Beatport** con la misma canción en otra edición (Extended u Original Mix). El código viejo las rechazaba por la duración. El código desplegado a las 11:33 las acepta, porque puntúan ≥ 0,82, y la sincronización en marcha ya ha bajado dos. **Deberían quedarse en 7 sin encontrar.**
- **5 de 17** (1, 3, 4, 12, 14) no tienen una versión exacta descargable en ninguna parte. El rechazo es correcto.
- **2 de 17** (9, 17) son fallos del emparejado de SoundCloud y se pueden recuperar con P2, P3 y P4.

## Patrones que se repiten

1. **Spotify tiene la edición corta y Beatport la larga** (10 canciones). Spotify publica el radio edit, de 170 a 220 s, y Beatport el Extended u Original Mix, de 240 a 300 s. El código nuevo lo resuelve.
2. **DRM en SoundCloud** (9 canciones). La subida del propio artista o del sello tiene `policy=MONETIZE`, `monetization_model=AD_SUPPORTED` y solo transcodificaciones `cbc-encrypted-hls` o `ctr-encrypted-hls`. El emparejado la elige bien, pero scdl no puede bajarla, y el motivo («La descarga de SoundCloud falló») no lo explica. Ninguna de esas 9 tiene una copia sin DRM aceptable, salvo la 17.
3. **YouTube devuelve 403** en todas las búsquedas (bloqueo por IP). No influye en el emparejado.
4. **Riesgo de falso positivo en el código nuevo.** Al aceptar duraciones distintas con 0,82, se cuelan títulos parciales y artistas a medias (ver P1).

## Arreglos propuestos (no aplicados)

**P1. `beatport_match.downloadable()`: más exigencia cuando la duración no cuadra (importante).**
Se ha comprobado en el servidor: si Beatport no tuviera *Kick Drum Talk*, `find_on_beatport` devolvería **«Drum Talk (Restricted Access UK Mix)» de MODAH, con 0,94 y `downloadable=True`**, que es otra canción. Hay dos reglas que se suman:
- en `_title_similarity`, el atajo de 0,92 «el título de Beatport entero dentro del original» («Drum Talk» ⊂ «Kick Drum Talk»);
- en `_artist_similarity`, el artista de Spotify «Restricted» coincide palabra a palabra con el remixer «Restricted Access UK». En SoundCloud ya se dice: «medio nombre es otro artista».

En el caso 2 pasa algo parecido: «Way Of Life» de *Guava Project* saca 0,79 gracias a «Project», a 0,03 del umbral.
Propuesta: cuando `exact` sea falso, no bastará la puntuación total. Habrá que exigir además el título igual (`_compact` idéntico, similitud 1) y un artista principal idéntico (`_compact(nombre) in joined`, no por palabras sueltas). Para eso `find_on_beatport` tiene que guardar en el resultado la similitud de título y de artista, y `downloadable` tiene que comprobarlas. Las 10 recuperadas cumplen esa condición (título idéntico y artista idéntico).

**P2. `soundcloud_match.score()`: no exigir artículos en la comprobación del título entero.**
La regla `set(_words(song["title"])) <= set(_words(title))` descarta «Last Airbender» frente a «The Last Airbender». Se propone quitar «the», «a» y «an» de los dos lados antes de comparar (`_GENERIC` ya incluye «the» para Beatport). Con ese cambio, `slvlmusic` puntuaría unos 0,96: título 0,92, artista 1 y versión VIP igual.

**P3. `soundcloud_match.find()`: saltarse las pistas con DRM y decirlo.**
Se aceptaría solo un resultado con al menos una transcodificación que no empiece por `cbc-` ni `ctr-` (`media.transcodings[].format.protocol`). Así gana la siguiente copia aceptada sin DRM (caso 17 con P2). Si la única exacta tiene DRM, el motivo sería «En SoundCloud solo está protegida (DRM)» en lugar de «La descarga de SoundCloud falló», y se evita lanzar scdl para nada. No se propone saltarse el DRM.

**P4. `soundcloud_match.score()`: un «(Artista Remix)» del propio artista (opcional, riesgo bajo).**
Si el título de SoundCloud lleva «(X Remix|Edit|VIP|Bootleg)», X es uno de los artistas de Spotify, el nombre de Spotify no tiene palabra de versión y la duración cuadra con ±2 s (más estricto que ±5), se quitaría ese paréntesis antes de comparar versiones y de llamar a `beatport_match.score`. Recupera el caso 9. El riesgo es que un artista suba su propio remix con la misma duración que el original, algo muy improbable con ±2 s.

## Otras observaciones

- La sincronización de las 11:39 vuelve a bajar de Beatport, en FLAC, canciones que `done` ya tenía en `.m4a` (KLOFAMA, Holy Priest, Bring Me GTA). Si no se ha hecho a propósito, en la carpeta quedarán duplicados.
- Caso 3: la resubida de `Mr-Killer` (214,6 s, sin DRM) es la única copia que se podría bajar de *Sound Of Destruction*. Con las reglas actuales lo correcto es rechazarla. Se podría elegir a mano.
