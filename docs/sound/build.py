"""Builds public/sounds.mp3, every sound effect in the game in one small file.

    python docs/sound/build.py <folder for the samples>

Needs numpy, soundfile and imageio-ffmpeg. The first run downloads the samples, which
are recordings of real instruments, all CC0. Also updates the table of places in public/sound.js and listen.html.
"""
import os, re, subprocess, sys, urllib.parse, urllib.request, json
from concurrent.futures import ThreadPoolExecutor
import numpy as np, soundfile as sf, imageio_ffmpeg

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'sounds.mp3')
BAND = os.path.abspath(sys.argv[1])
rng = np.random.default_rng(7)

# ---- Samples. {instrument: [repository, pattern]}
GIT = 'https://raw.githubusercontent.com/sgossner/'
PICK = {
    'trumpet': ['VSCO-2-CE', r'Trumpet/stac/.*v3_rr1'],
    'trombone': ['VSCO-2-CE', r'Tenor Trombone/stac/.*v4_rr1'],
    'fall': ['VSCO-2-CE', r'OldTrombone/Fall/.*_1\.wav'],
    'tuba': ['VSCO-2-CE', r'Tuba/stac/.*v2_rr1'],
    'bass': ['VSCO-2-CE', r'Solo Contrabass/Pizz/.*v1_rr1'],
    'bassoon': ['VSCO-2-CE', r'Bassoon/stac/.*v2_rr1'],
    'sax': ['VCSL', r'Tenor Saxophone/Staccato/.*vl2'],
    'marimba': ['VCSL', r'Marimba_hit.*_med'],
    'xylo': ['VCSL', r'Xylo_Medium.*ff'],
    'glock': ['VCSL', r'Glockenspiel/glock_medium'],
    'claps': ['VCSL', r'Claps/Clap_rr'],
    'clap': ['VCSL', r'Claps/SoloClap_vl[234]'],
    'whistle': ['VCSL', r'BallWhistle_Short'],
    'slap': ['VCSL', r'Slapstick/slapstick_rr'],
    'vibraslap': ['VCSL', r'vibraslap_rr1'],
    'cowbell': ['VCSL', r'Cowbell1_Hit_v3'],
    'wood': ['VCSL', r'wood_click_(mp|f_rr1)'],
    'claves': ['VCSL', r'Claves1_Hit_v2_rr1'],
    'log': ['VCSL', r'LogDrumHi_MedM_v[12]'],
    'kick': ['VCSL', r'BDrumNew_hit_v5_rr1'],
    'snare': ['VCSL', r'Snare2_HitSN_v[79]_rr1'],
    'roll': ['VCSL', r'Snare2_rollSN_v4_rr1'],
    'timpani': ['VCSL', r'Timpani1_Roll_v5'],
    'bongo': ['VCSL', r'BongoL_Hit1_v3_rr1'],
    'crash': ['VCSL', r'cymbal_crash1_(ff2|short1)'],
    'swell': ['VCSL', r'susCymb1_cresc_1\.5s'],
    'brake': ['VCSL', r'BrakeDrum1_Hammer_v3'],
}
CAMERA = 'https://opengameart.org/sites/default/files/camera_0.ogg'


def fetch(url, path):
    if not os.path.exists(path):
        ask = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        open(path, 'wb').write(urllib.request.urlopen(ask, timeout=60).read())


def resample(x, r):
    if r > 1:
        X = np.fft.rfft(x)
        X[int(len(X) / r):] = 0
        x = np.fft.irfft(X, len(x))
    p = np.arange(int(len(x) / r)) * r
    i = p.astype(int)
    f = p - i
    a, b, c, d = (x[np.clip(i + k, 0, len(x) - 1)] for k in (-1, 0, 1, 2))
    return b + .5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))


def pitch(x):
    """The note a sample really is. Names in the libraries disagree about octaves."""
    s = x[1764:1764 + 8192]
    n = len(s)
    if n < 3000:
        return 0
    s = s - s.mean()
    auto = lambda v: np.fft.irfft(abs(np.fft.rfft(v, 32768)) ** 2)[:n // 2]
    ac = auto(s * np.hanning(n)) / auto(np.hanning(n))
    a, b = SR // 2400, min(SR // 35, n // 2 - 2)
    seg = ac[a:b]
    top = [i for i in range(1, len(seg) - 1) if seg[i] >= seg[i - 1] and seg[i] > seg[i + 1] and seg[i] > .93 * seg.max()]
    if not top:
        return 0
    i = top[0] + a
    y = ac[i - 1:i + 2]
    return 69 + 12 * np.log2(SR / (i + .5 * (y[0] - y[2]) / (y[0] - 2 * y[1] + y[2])) / 440)


def load(path):
    x, sr = sf.read(path, always_2d=True)
    x = x.mean(1)
    if sr != SR:
        x = resample(x, sr / SR)
    a = np.abs(x)
    # Brass speaks slowly. Starting where it is already loud keeps a hit a hit.
    x = x[max(0, int(np.argmax(a > a.max() * .12)) - 90):]
    x = x / np.abs(x).max()
    x[:60] *= np.linspace(0, 1, 60)
    return x


def gather():
    trees, jobs, band = {}, [], {}
    for name, (repo, want) in PICK.items():
        if repo not in trees:
            listing = os.path.join(BAND, repo + '.json')
            fetch(f'https://api.github.com/repos/sgossner/{repo}/git/trees/HEAD?recursive=1', listing)
            trees[repo] = [t['path'] for t in json.load(open(listing, encoding='utf8'))['tree']]
        found = sorted(p for p in trees[repo] if p.endswith('.wav') and re.search(want, p))
        assert found, name
        band[name] = [os.path.join(BAND, name + '__' + p.split('/')[-1]) for p in found]
        jobs += [(GIT + repo + '/master/' + urllib.parse.quote(p), to) for p, to in zip(found, band[name])]
    band['camera'] = [os.path.join(BAND, 'camera.ogg')]
    jobs.append((CAMERA, band['camera'][0]))
    with ThreadPoolExecutor(16) as pool:
        list(pool.map(lambda j: fetch(*j), jobs))
    loaded = {k: [load(p) for p in v] for k, v in band.items()}
    return {k: [(pitch(x), x) for x in v] for k, v in loaded.items()}


os.makedirs(BAND, exist_ok=True)
band = gather()

# ---- Playing
NAMES = {n: i for i, n in enumerate('C C# D D# E F F# G G# A A# B'.split())}
midi = lambda n: NAMES[n[:-1]] + 12 * (int(n[-1]) + 1)


class Cue:
    def __init__(self, length):
        self.dry = np.zeros(int(length * SR))
        self.wet = np.zeros_like(self.dry)

    def put(self, t, x, gain, room=.2):
        i = int(t * SR)
        x = x[:len(self.dry) - i] * gain
        self.dry[i:i + len(x)] += x
        self.wet[i:i + len(x)] += x * room

    def hit(self, t, name, gain=1, take=0, rate=1, dur=None, room=.2, flip=False):
        x = band[name][take % len(band[name])][1]
        self.put(t, shape(resample(x, rate) if rate != 1 else x, dur, flip), gain, room)

    def note(self, t, name, n, gain=1, dur=None, room=.2):
        m = midi(n)
        p, x = min((s for s in band[name] if s[0]), key=lambda s: abs(s[0] - m))
        self.put(t, shape(resample(x, 2 ** ((m - p) / 12)), dur), gain, room)

    def noise(self, t, dur, lo, hi, gain):
        """A whoosh: air that opens up as it comes at you."""
        n = int(dur * SR)
        x = rng.standard_normal(n)
        out, hop, size = np.zeros(n + 1024), 256, 1024
        win = np.hanning(size)
        f = np.fft.rfftfreq(size, 1 / SR)
        for i in range(0, n - size, hop):
            c = lo * (hi / lo) ** (i / n)
            out[i:i + size] += np.fft.irfft(np.fft.rfft(x[i:i + size] * win) * np.exp(-(np.log2((f + 1) / c) / .7) ** 2)) * win
        out = out[:n] * (np.linspace(0, 1, n) ** 2) * np.minimum(1, np.linspace(12, 0, n))
        self.put(t, out / np.abs(out).max(), gain, .3)

    def done(self, level, cut=75, drive=2.1):
        # One small room for everybody, so the players sound like one band.
        n = int(.45 * SR)
        ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * 13)
        ir = np.convolve(ir, np.ones(5) / 5, 'same')
        ir[:int(.008 * SR)] = 0
        ir /= np.sqrt((ir ** 2).sum())
        size = 2 ** int(np.ceil(np.log2(len(self.dry) + n)))
        x = self.dry + .8 * np.fft.irfft(np.fft.rfft(self.wet, size) * np.fft.rfft(ir, size), size)[:len(self.dry)]
        # Phones can't play the bottom, and it would only eat the loudness.
        X = np.fft.rfft(x, size)
        f = np.fft.rfftfreq(size, 1 / SR)
        x = np.fft.irfft(X * (f / cut) ** 4 / (1 + (f / cut) ** 4), size)[:len(x)]
        x /= np.abs(x).max()
        # Overdrive adds the overtones that let a small speaker say a low note.
        x = np.tanh(drive * x)
        k = int(.05 * SR)
        loud = np.sqrt(np.convolve(x ** 2, np.ones(k) / k, 'same').max())
        x *= min(level / loud, .92 / np.abs(x).max())
        quiet = np.abs(x) > .004
        x = x[:len(x) - np.argmax(quiet[::-1])]
        tail = min(int(.06 * SR), len(x) // 3)
        x[-tail:] *= np.linspace(1, 0, tail)
        return x


def shape(x, dur, flip=False):
    x = x.copy()
    if dur:
        x = x[:int(dur * SR)]
        k = min(len(x) // 2, int(.05 * SR))
        x[-k:] *= np.linspace(1, 0, k) ** 2
    return x[::-1] if flip else x


# The chord everything lands on is E7#9, the funk chord. The music is in E too.
def stab(c, t, gain=1, dur=.34, high=('G#4', 'D5', 'G5'), low=('E3', 'B3'), root='E2'):
    for i, n in enumerate(high):
        c.note(t + .004 * i, 'trumpet', n, .5 * gain, dur)
    for n in low:
        c.note(t, 'trombone', n, .55 * gain, dur)
    c.note(t, 'sax', high[0], .35 * gain, dur)
    if root:
        c.note(t, 'tuba', root, .6 * gain, dur)
        c.note(t, 'bass', root, .5 * gain, dur + .1)


def line(c, t, n, gain=1, dur=.16):
    """The horns in unison."""
    c.note(t, 'trumpet', n, .7 * gain, dur)
    c.note(t, 'sax', n[:-1] + str(int(n[-1]) - 1), .5 * gain, dur)
    c.note(t, 'trombone', n[:-1] + str(int(n[-1]) - 1), .45 * gain, dur)


def drop(c, t, gain=1, crash=0, tail=1.2):
    """Kick, snare and cymbal together."""
    c.hit(t, 'kick', .9 * gain, dur=.3)
    c.hit(t, 'snare', .5 * gain, 1, dur=.25)
    c.hit(t, 'crash', .5 * gain, crash, dur=tail)


cues = {}


def cue(name, length, level, **mix):
    def add(fn):
        c = Cue(length)
        fn(c)
        cues[name] = c.done(level, **mix)
    return add


# A knuckle on wood, a little different every time.
for i, rate in enumerate((1, 1.12, .92)):
    @cue(f'tap{i}', .2, .1, cut=260)
    def _(c):
        c.hit(0, 'log', .8, i % 2, 2.6 * rate, .09, .05)
        c.hit(0, 'wood', .5, 1, .7 * rate, .06, .05)

# Everyone who joins lands one step higher, so a filling room climbs.
for i, (a, b) in enumerate((('B3', 'E4'), ('D4', 'G4'), ('E4', 'A4'), ('G4', 'B4'), ('A4', 'D5'), ('B4', 'E5'))):
    @cue(f'join{i}', .7, .2)
    def _(c):
        c.hit(0, 'clap', .35, i, dur=.1)
        c.note(0, 'marimba', a, .6, .12)
        c.note(.085, 'marimba', b, 1, .5)
        c.note(.085, 'xylo', b, .35, .3)
        c.note(.085, 'bass', b[:-1] + '2', .5, .25)
        c.hit(.085, 'bongo', .5, dur=.15)


@cue('start', 1.5, .3)
def _(c):
    for i, n in enumerate(('B4', 'D5')):
        line(c, i * .11, n, .8, .1)
        c.hit(i * .11, 'snare', .35 + .1 * i, 0, dur=.1)
    stab(c, .22, 1, .3)
    drop(c, .22, 1, 1, .9)
    stab(c, .5, .8, .16)
    c.hit(.5, 'claps', .6, 1)
    c.hit(.5, 'kick', .6, dur=.2)


@cue('tick', .2, .11)
def _(c): c.hit(0, 'wood', 1, 1, 1, .1, .12)


@cue('tock', .2, .11)
def _(c): c.hit(0, 'wood', 1, 1, .79, .1, .12)


# The last three seconds: the same clock, now with a heartbeat.
@cue('last', .45, .2, cut=130)
def _(c):
    c.hit(0, 'wood', .9, 1, 1, .12)
    c.hit(0, 'claves', .5, dur=.12)
    c.hit(0, 'cowbell', .8, dur=.16)
    c.hit(0, 'kick', .5, dur=.2)
    c.note(0, 'bass', 'E3', .6, .25)


@cue('hurry', 1.2, .25, cut=130)
def _(c):
    for t, n, g, d in ((0, 'E', .8, .12), (.15, 'E', .8, .12), (.3, 'F', 1.1, .32)):
        c.note(t, 'tuba', n + '2', g, d)
        c.note(t, 'trombone', n + '3', g, d)
        c.note(t, 'sax', n + '4', .5 * g, d)
        c.note(t, 'bass', n + '2', .8 * g, d + .05)
        c.hit(t, 'cowbell', .6 * g, dur=.2)
    c.hit(.3, 'vibraslap', .5, dur=.7)


@cue('burst', 1.5, .3)
def _(c):
    c.hit(0, 'slap', 1, 0, dur=.3, room=.4)
    c.hit(0, 'kick', 1, dur=.3)
    c.hit(0, 'brake', .4, dur=.5)
    c.hit(.02, 'whistle', .4, dur=.5)
    c.note(.05, 'fall', 'E3', .8)
    c.note(.05, 'fall', 'A#3', .8)
    c.note(.05, 'tuba', 'E2', .7, .3)


@cue('shutter', .6, .2)
def _(c):
    c.hit(0, 'camera', 1, dur=.15, room=.1)


@cue('sent', 1.1, .2)
def _(c):
    c.noise(0, .3, 500, 5000, .5)
    c.hit(.24, 'clap', .5, 1, dur=.1)
    c.note(.24, 'marimba', 'B4', .9, .14)
    c.note(.33, 'marimba', 'E5', 1, .5)
    c.note(.33, 'glock', 'E6', .35, .6)
    c.note(.33, 'bass', 'E3', .5, .25)


# A rubber stamp on a ballot.
@cue('vote', .5, .22, cut=170)
def _(c):
    c.hit(0, 'kick', 1, dur=.16)
    c.hit(0, 'bongo', .8, dur=.15)
    c.hit(0, 'slap', .8, 1, .8, .1)
    c.hit(0, 'clap', .5, 0, .8, .1)
    c.note(.07, 'marimba', 'E4', .8, .3)


@cue('reveal', 1.5, .28)
def _(c):
    for i, n in enumerate(('E4', 'G4', 'A4', 'B4', 'D5', 'E5')):
        c.note(i * .055, 'marimba', n, .5 + .07 * i, .15)
        c.note(i * .055, 'xylo', n, .25 + .04 * i, .1)
    c.noise(0, .34, 400, 4000, .25)
    stab(c, .35, .8, .22, ('F#4', 'B4', 'D5'))
    drop(c, .35, .7, 1, .7)
    c.hit(.62, 'claps', .7, 2)


# Rises for 1.7 seconds, then holds until the photo is there. The next cue cuts it off.
@cue('drums', 3.7, .2, drive=.6)
def _(c):
    n = int(3.7 * SR)
    swell = np.minimum(1, .18 + .82 * (np.arange(n) / SR / 1.65) ** 1.6)
    for name, g in (('roll', .8), ('timpani', .5)):
        x = band[name][0][1]
        body = x[int(.25 * SR):int(min(len(x) / SR - .3, 2.2) * SR)]
        k, t = int(.12 * SR), 0
        long = np.zeros(n + len(body))
        fade = np.ones(len(body))
        fade[:k] = np.sin(np.linspace(0, np.pi / 2, k))
        fade[-k:] = np.cos(np.linspace(0, np.pi / 2, k))
        body = body / np.sqrt((body ** 2).mean()) * .2
        while t < n:
            long[t:t + len(body)] += body * fade
            t += len(body) - k
        c.put(0, long[:n] * swell, g)


@cue('flash', 2, .34)
def _(c):
    drop(c, 0, 1.1, 0, 1.6)
    stab(c, 0, 1, .42)
    c.hit(0, 'slap', .5, 2, dur=.2)


# Four notes up and two big chords.
def fanfare(c, t, step=.12):
    for i, n in enumerate(('B4', 'D5', 'E5')):
        line(c, t + i * step, n, .85, .1)
        c.hit(t + i * step, 'snare', .3 + .08 * i, 0, dur=.1)
    line(c, t + 3.5 * step, 'G5', 1, .15)
    c.hit(t + 3.5 * step, 'claps', .6, 0)
    return t + 5 * step


MAJOR = dict(high=('G#4', 'B4', 'E5'), low=('E3', 'B3'))


@cue('win', 2.3, .32)
def _(c):
    t = fanfare(c, 0)
    stab(c, t, 1, .2, **MAJOR)
    drop(c, t, .8, 1, .5)
    stab(c, t + .24, 1.1, .45, ('B4', 'E5', 'G#5'), ('E3', 'G#3'))
    drop(c, t + .24, 1, 0, 1.3)
    for i, n in enumerate(('E5', 'G#5', 'B5', 'E6')):
        c.note(t + .3 + i * .07, 'glock', n, .3, .7)


# The whole game: the same tune, a climb, and the room clapping.
@cue('champ', 4.3, .33)
def _(c):
    t = fanfare(c, 0)
    for i, (high, low, root) in enumerate(((('E4', 'A4', 'C#5'), ('A3', 'E3'), 'A2'), (('F#4', 'B4', 'D#5'), ('B3', 'F#3'), 'B2'))):
        stab(c, t + i * .3, .9, .22, high, low, root)
        drop(c, t + i * .3, .7, 1, .3)
        c.hit(t + i * .3 + .15, 'claps', .5, i)
    t += .6
    stab(c, t, 1.2, .5, ('B4', 'E5', 'G#5'), ('E3', 'G#3'))
    drop(c, t, 1.1, 0, 1.8)
    for i, n in enumerate(('E5', 'G#5', 'B5', 'E6', 'G#6', 'B6')):
        c.note(t + .1 + i * .07, 'glock', n, .3, .8)
    for at in np.sort(rng.random(75)) * 2.3:
        c.hit(t + .25 + at, 'claps', .3 * (1 - at / 2.5) ** .8, int(rng.integers(6)), rng.uniform(.85, 1.2))


# Two neighbours that won't settle.
@cue('tie', 1.7, .27)
def _(c):
    for i, t in enumerate((0, .16, .32, .48)):
        c.note(t, 'marimba', ('A#4', 'B4')[i % 2], .8, .15)
        c.note(t, 'bass', ('A#2', 'B2')[i % 2], .7, .14)
        c.hit(t, 'bongo', .5, dur=.12)
    c.hit(.66, 'vibraslap', .7, dur=.9)
    c.hit(.66, 'kick', .9, dur=.3)
    for n in ('E3', 'A#3'):
        c.note(.66, 'trombone', n, .7, .3)
    c.note(.66, 'tuba', 'E2', .8, .35)


@cue('error', .7, .2)
def _(c):
    for t, n, d in ((0, 'G', .11), (.14, 'D#', .26)):
        c.note(t, 'bassoon', n + '3', .8, d)
        c.note(t, 'tuba', n + '2', .8, d)
        c.hit(t, 'bongo', .3, rate=.8, dur=.1)


# ---- One file. Browsers disagree about the silence an MP3 starts with, so a click marks
# zero, and the game measures from it.
mark = np.zeros(int(.1 * SR))
mark[:88] = .9 * np.sin(np.arange(88) / SR * 2 * np.pi * 2000)
parts, at, table = [np.zeros(int(.1 * SR)), mark], .1, {}
for name, x in cues.items():
    table[name] = [round(at, 3), round(len(x) / SR, 3)]
    pad = np.zeros(int(.08 * SR) + 1)
    parts += [x, pad]
    at += (len(x) + len(pad)) / SR
whole = np.concatenate(parts)
ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
subprocess.run([ffmpeg, '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-map_metadata', '-1',
                '-c:a', 'libmp3lame', '-b:a', '64k', OUT], input=whole.astype('<f4').tobytes(), check=True)


def rewrite(path, before, after, text):
    page = open(path, encoding='utf8', newline='').read()
    nl = '\r\n' if '\r\n' in page else '\n'
    i = page.index(before) + len(before)
    page = page[:i] + nl + text.replace('\n', nl) + nl + page[page.index(after, i):]
    open(path, 'w', encoding='utf8', newline='').write(page)


rows = '\n'.join(f"  {k}: [{a}, {d}]," for k, (a, d) in table.items())
rewrite(os.path.join(HERE, '..', '..', 'public', 'sound.js'), 'const places = {', '}', rows)
rewrite(os.path.join(HERE, 'listen.html'), 'const places = {', '}', rows)
print(f'{len(whole) / SR:.1f} s, {os.path.getsize(OUT) / 1000:.0f} KB', file=sys.stderr)
if len(sys.argv) > 2:  # a folder for listening to each cue alone
    os.makedirs(sys.argv[2], exist_ok=True)
    for name, x in cues.items():
        sf.write(os.path.join(sys.argv[2], name + '.wav'), x, SR)
