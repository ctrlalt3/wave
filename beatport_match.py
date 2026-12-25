"""Finds a song on Beatport. Python port of the matching in desktop/playlist-convert.cjs
and of the session handling in desktop/beatport-client.cjs; keep thresholds and cases in step.

Uses the session beatportdl stores. Tokens are never logged or sent anywhere but api.beatport.com.
"""
import json
import math
import os
import re
import subprocess
import time
import unicodedata

import requests

from link_downloads import LinkError, SetupError, beatport_lock

API = "https://api.beatport.com/v4/"
CLIENT_ID = "0GIvkCltVIuPkkwSJHp6NDb3s0potTjLBQr388Dd"  # public id from the API documentation
DOWNLOAD_SCORE = 0.62  # what the Mac calls «alta» or «media»
SURE_SCORE = 0.82  # needed when the length differs: «Greed of Sound» is not «Sound Of Destruction»
DELAYS = (0.5, 1.5)
EXPIRED = "La sesión de Beatport del servidor ha caducado. Inicia sesión otra vez con beatportdl."
_login_failed_at = 0.0  # after a failed login, wait: a whole playlist must not start hundreds of them


def _request(method, url, **kwargs):
    """requests with retries on network errors, 429 and 5xx."""
    for attempt in range(len(DELAYS) + 1):
        last = attempt == len(DELAYS)
        try:
            response = requests.request(method, url, timeout=12, **kwargs)
        except requests.RequestException:
            if last:
                raise LinkError("No se puede conectar con Beatport.") from None
            time.sleep(DELAYS[attempt])
            continue
        if response.status_code != 429 and response.status_code < 500:
            return response
        if last:
            raise LinkError(f"Beatport no responde (error {response.status_code}).")
        retry = response.headers.get("retry-after", "")
        time.sleep(min(int(retry), 5) if retry.isdigit() else DELAYS[attempt])


class Client:
    def __init__(self, beatportdl_dir, base_dir):
        self.file = beatportdl_dir / "beatportdl-credentials.json"
        self.base = base_dir

    def _read(self):
        try:
            return json.loads(self.file.read_text())
        except (OSError, ValueError):
            raise SetupError("No se puede leer la sesión de Beatport del servidor.") from None

    @staticmethod
    def _fresh(credentials, rejected):
        token = credentials.get("access_token")
        expires = (credentials.get("issued_at") or 0) + (credentials.get("expires_in") or 0)
        return bool(token) and token != rejected and expires - 120 > time.time()

    def token(self, rejected=None):
        """A valid access token. `rejected` is one Beatport has just answered 401 to."""
        credentials = self._read()
        if self._fresh(credentials, rejected):
            return credentials["access_token"]
        with beatport_lock(self.base):
            credentials = self._read()  # beatportdl or another worker may have renewed it
            if self._fresh(credentials, rejected):
                return credentials["access_token"]
            if not credentials.get("refresh_token"):
                return self._relogin(credentials)
            response = _request("POST", API + "auth/o/token/", data={
                "grant_type": "refresh_token", "refresh_token": credentials["refresh_token"],
                "client_id": CLIENT_ID})
            try:
                data = response.json()
            except ValueError:
                data = {}
            if not response.ok or not data.get("access_token"):
                return self._relogin(credentials)
            credentials.update(data, issued_at=int(time.time()))
            temp = self.file.with_name(f"{self.file.name}.wave-{os.getpid()}.tmp")
            with os.fdopen(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as handle:
                json.dump(credentials, handle)
            os.replace(temp, self.file)
            return credentials["access_token"]

    def _relogin(self, old):
        """Beatport refused the refresh: beatportdl logs in again with the account in its own config
        (Wave never reads it). Same as desktop/beatport-client.cjs: any search, then its saved session."""
        global _login_failed_at
        binary = self.file.parent / "beatportdl"
        if time.time() - _login_failed_at < 300 or not os.access(binary, os.X_OK):
            raise SetupError(EXPIRED)
        self.file.write_text(json.dumps({**old, "issued_at": 0}))  # makes beatportdl renew even if it looks valid
        try:
            subprocess.run([str(binary)], cwd=binary.parent, input="wave\n", text=True,
                           capture_output=True, timeout=60)
        except (OSError, subprocess.TimeoutExpired):
            pass
        credentials = self._read()
        if credentials.get("access_token") != old.get("access_token") and self._fresh(credentials, None):
            return credentials["access_token"]
        _login_failed_at = time.time()
        raise SetupError(EXPIRED)

    def search(self, query):
        rejected = None
        for _ in range(2):
            token = self.token(rejected)
            response = _request("GET", API + "catalog/search/",
                                params={"q": query[:200], "type": "tracks", "per_page": 50},
                                headers={"Authorization": "Bearer " + token, "Accept": "application/json"})
            if response.status_code == 401:
                rejected = token
                continue
            if not response.ok:
                raise LinkError(f"Beatport respondió con un error ({response.status_code}).")
            try:
                tracks = response.json()["tracks"]
            except (ValueError, KeyError, TypeError):
                raise LinkError("Beatport ha respondido algo que Wave no entiende.") from None
            return [_candidate(t) for t in tracks if t.get("id")]
        raise SetupError(EXPIRED)


def _candidate(raw):
    return {"id": int(raw["id"]), "slug": raw.get("slug") or "", "title": raw.get("name") or "",
            "mix": raw.get("mix_name") or "", "duration": (raw.get("length_ms") or 0) / 1000,
            "artists": [a.get("name") or "" for a in raw.get("artists") or []],
            "remixers": [a.get("name") or "" for a in raw.get("remixers") or []]}


def track_url(candidate):
    slug = re.sub(r"[^a-z0-9-]", "", candidate["slug"].lower()) or "track"
    return f"https://www.beatport.com/track/{slug}/{int(candidate['id'])}"


# ── Matching ──

_LETTERS = str.maketrans({"ø": "o", "æ": "ae", "œ": "oe", "ß": "ss", "ł": "l", "đ": "d"})
_JUNK = re.compile(r"\b(free\s*(dl|download)|out now|premiere|original mix|remaster(ed)?( \d{4})?|radio edit)\b", re.I)
_REMIX = re.compile(r"\b(remix|rework|edit|dub|bootleg|flip|vip|mashup)\b", re.I)
_GENERIC = re.compile(r"\b(remix|rework|edit|dub|bootleg|flip|vip|mashup|extended|original|club|radio|mix|version|"
                      r"hard|techno|ht|schranz|hardstyle|rave|free|dl|download|the)\b", re.I)
_PARENS = r"\s*[(\[][^)\]]*[)\]]"


# Words that make another recording of the same song: both sides must carry the same ones.
TOLERANCE = 5  # seconds: the same recording lasts the same on every service
_VERSION = re.compile(r"\b(remix|rework|edit|dub|bootleg|flip|vip|mashup|sped[\s_-]*up|slowed|nightcore|live|"
                      r"instrumentals?|karaoke|cover|a[\s_-]*cc?apella|bass[\s_-]*boost(?:ed)?|8d|reverb)\b", re.I)


def versions(text):
    """{"live", "instrumental", "remix"...} in `text`. «Original Mix» and «Radio Edit» are the plain version."""
    text = re.sub(r"\b(radio edit|original mix)\b", " ", text or "", flags=re.I)
    words = {re.sub(r"[\s_-]", "", word.lower()) for word in _VERSION.findall(text)}
    aliases = {"instrumentals": "instrumental", "bassboosted": "bassboost", "acappella": "acapella"}
    return {aliases.get(word, word) for word in words}


def normalize_name(value):
    text = re.sub(r"[̀-ͯ]", "", unicodedata.normalize("NFKD", value or "")).lower().translate(_LETTERS)
    text = re.sub(r"\.(mp3|flac|wav|aiff?|m4a|ogg)$", "", text)
    text = re.sub(r"\b(feat|ft|featuring)\.?\b", " ", text)
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def split_title(raw):
    """«Title - Extended Mix», «Title (X Remix) [Free DL]» -> (base title, version)."""
    title = re.sub(r"[\[(【]\s*(free|out now|premiere|ft\.?|feat\.?)[^\])】]*[\])】]", " ", raw or "", flags=re.I)
    mixes = []

    def take(match):
        mixes.append(match[1])
        return " "

    title = re.sub(r"[(\[]([^)\]]*(mix|remix|edit|rework|dub|version|bootleg|flip|vip)[^)\]]*)[)\]]",
                   take, title, flags=re.I)
    dash = re.search(r" [-–—] ([^-–—]*(mix|remix|edit|rework|dub|version|bootleg|flip|vip|sped up|slowed|"
                     r"remaster(ed)?[^-–—]*))$", title, re.I)
    if dash:
        mixes.append(dash[1])
        title = title[:dash.start()]
    title = re.sub(r"\s+(feat|ft|featuring)\.?\s.+$", "", title, flags=re.I)
    title = _JUNK.sub(" ", re.sub(r"[(\[][^)\]]*[)\]]", " ", title))
    title = re.sub(r"^[\s\"'“”\-–—]+|[\s\"'“”\-–—]+$", "", title)
    mix = _JUNK.sub(" ", " ".join(mixes))
    return " ".join(title.split()), " ".join(mix.split())


def _words(value):
    return [w for w in normalize_name(value).split() if len(w) > 1 or w.isdigit()]


def _compact(value):
    return normalize_name(value).replace(" ", "")


def _overlap(a, b):
    a, b = set(_words(a)), set(_words(b))
    return len(a & b) / max(len(a), len(b)) if a and b else 0


def _title_similarity(source, raw):
    def one(candidate):
        if _compact(source) and _compact(source) == _compact(candidate):
            return 1
        theirs, own = set(_words(candidate)), set(_words(source))
        # The Beatport title entirely inside the original one, which often carries noise.
        return max(_overlap(source, candidate), 0.92 if len(theirs) >= 2 and theirs <= own else 0)

    return max(one(raw), one(re.sub(_PARENS, "", raw)))


def _artist_similarity(names, artists):
    theirs, joined = set(_words(" ".join(artists))), [_compact(a) for a in artists]

    def one(name):
        if _compact(name) in joined:  # «ASYS» = «A*S*Y*S»
            return 1
        own = _words(name)
        return sum(w in theirs for w in own) / len(own) if own else 0

    return max([0, *map(one, names)])


def score(source, candidate):
    """0-1. source: {title, mix, artists}; candidate: {title, mix, artists, remixers}."""
    title_text, mix = candidate["title"], candidate["mix"]
    remixers = candidate.get("remixers") or []
    # Another version word («Live», «Instrumental») is another recording. The length is only a doubt: see exact().
    if versions(source.get("name") or f"{source['title']} {source['mix']}") != versions(f"{title_text} {mix}"):
        return 0
    # Beatport sometimes leaves the version in the title: «Paro Hour (Luciid VIP)» + «Original Mix».
    inside = re.search(r"[(\[]([^)\]]*)[)\]]", title_text)
    if inside and _REMIX.search(inside[1]):
        title_text = re.sub(_PARENS, "", title_text, count=1)
        mix = f"{inside[1]} {mix}"
    title = _title_similarity(source["title"], title_text)
    artist = _artist_similarity(source["artists"], candidate["artists"] + remixers) if source["artists"] else 0.5
    version = 0 if _REMIX.search(mix) else 1 if re.search("extended", mix, re.I) else 0.85
    cap = 1
    if _REMIX.search(source["mix"]):
        # A remix or edit only counts if Beatport's is by the same remixer.
        remixer = _GENERIC.sub(" ", source["mix"]).strip()
        if remixer:
            same = (_overlap(remixer, f"{_GENERIC.sub(' ', mix)} {' '.join(remixers)}") > 0
                    or _artist_similarity([remixer], remixers) > 0.5)
        else:
            same = True
        version = 1 if same and _REMIX.search(mix) else 0
        if not version:
            cap = 0.55
    if not artist:
        cap = min(cap, 0.5)  # same title, other artist
    if title < 0.6:
        cap = min(cap, 0.5)  # same artist, other song
    return math.floor(min(cap, 0.55 * title + 0.33 * artist + 0.12 * version) * 100 + 0.5) / 100


def exact(source, candidate):
    """Same length as the source (±TOLERANCE), or nothing to compare. Services sometimes differ by a few seconds."""
    return not (source.get("duration") and candidate.get("duration")) \
        or abs(source["duration"] - candidate["duration"]) <= TOLERANCE


def same_song(source, candidate):
    """Same title and one same artist, whole names. «Drum Talk» by «Restricted Access UK» is not
    «Kick Drum Talk» by «Restricted»: a different length needs this."""
    title = _compact(re.sub(_PARENS, "", candidate["title"]))
    names = {_compact(a) for a in candidate["artists"] + (candidate.get("remixers") or [])}
    return bool(title) and title == _compact(source["title"]) and any(_compact(a) in names for a in source["artists"])


def downloadable(match):
    """Good enough to download: the usual bar when the length matches; the same song, surely, when it differs."""
    return bool(match) and match["score"] >= DOWNLOAD_SCORE \
        and (match["exact"] or (match["score"] >= SURE_SCORE and match.get("same", False)))


def find_on_beatport(search, source):
    """The best candidate (with its "score") above 0.5, or None. `search(query)` returns candidates."""
    artist = source["artists"][0] if source["artists"] else ""
    queries = dict.fromkeys(" ".join(q.split()) for q in (
        f"{artist} {source['title']} {source['mix']}", f"{artist} {source['title']}", source["title"]))
    best = None
    for query in queries:
        if len(query) < 2:
            continue
        for item in search(query)[:25]:
            found = {**item, "score": score(source, item), "exact": exact(source, item),
                     "same": same_song(source, item)}
            # Downloadable first, then the exact length, then the score.
            key = lambda c: (downloadable(c), c["exact"], c["score"])  # noqa: E731
            if not best or key(found) > key(best):
                best = found
        if best and best["score"] >= SURE_SCORE and best["exact"]:
            break
    return best if best and best["score"] > 0.5 else None
