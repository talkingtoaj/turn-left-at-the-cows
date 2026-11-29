"""Turn raw downloads into game-ready mono mp3s in public/sounds/.
Usage: process.py RAW_FS_DIR RAW_EL_DIR RAW_EL2_DIR [name ...]   (names limit which files are rebuilt)
One-shots: trim, short fades, peak-normalise to -1 dBFS.
Loops: trim, crossfade the tail into the head so the loop is seamless, RMS-normalise, limit peaks."""
import array
import math
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'sounds')
SR = 44100

FS, EL, EL2 = sys.argv[1], sys.argv[2], sys.argv[3]
EL3 = os.path.join(os.path.dirname(EL2), 'raw_el3')
ONLY = set(sys.argv[4:])

# Engine edge removal: lowpass plus a gentle high shelf cut.
SOFT = 'lowpass=f=2500,highshelf=f=1500:g=-6'
# Loops are RMS-normalised after filtering, so these shift the balance
# between bands rather than just the level.
LESS_BASS = ('highpass=f=85,highpass=f=85,equalizer=f=130:t=q:w=0.8:g=-4,'
             'equalizer=f=280:t=q:w=1:g=6,equalizer=f=600:t=q:w=1:g=6')
# Growl: drive into a soft clipper for harmonics, then lift the low mids.
GROWL = ('volume=14,asoftclip=type=tanh,volume=0.08,'
         'equalizer=f=550:t=q:w=1:g=7,equalizer=f=1000:t=q:w=1:g=4,'
         'lowpass=f=3000,highshelf=f=1800:g=-5')
# Bake a fixed pitch shift into a 44.1 kHz source (also shortens it).
shift = lambda k: f'asetrate={round(44100 * k)},aresample=44100'

# name, source, start, duration (None = to end), kind, extra ffmpeg filter, target (dBFS: RMS for loops, peak for one-shots)
RECIPES = [
    # Round 2 engine set: one matched gentle sedan. Mid and high get a baked
    # pitch shift so all three sit on one pitch curve (see ENGINE_LAYERS).
    # Round 3: idle gets less bass; high gets a little growl (low-mid lift,
    # light saturation, a slightly more open top).
    ('engine/idle', f'{EL2}/engine_idle.mp3', 0, None, 'loop', SOFT + ',' + LESS_BASS, -18),
    ('engine/mid', f'{EL2}/engine_mid.mp3', 0, None, 'loop', shift(1.23) + ',' + SOFT, -18),
    ('engine/high', f'{EL2}/engine_high.mp3', 0, None, 'loop', shift(1.48) + ',' + GROWL, -18),
    ('engine/reverse', f'{FS}/369055.ogg', 4, 6, 'loop', 'highpass=f=40', -18),
    ('tyres/gravel', f'{FS}/251661.ogg', 1, 10, 'loop', 'highpass=f=60', -20),
    ('tyres/paved', f'{EL}/tyre_paved.mp3', 0, None, 'loop', '', -20),
    # Round 3: the user picked this softer field loop over the first one.
    ('tyres/grass', f'{EL3}/tyre_grass.mp3', 0, None, 'loop', 'highpass=f=40,lowpass=f=6000', -20),
    # Shrub swish (one-shot): the first full swish of the FIRST grass loop
    # (raw_el/tyre_grass.mp3, rejected as a loop because the swish repeats like
    # something stuck to the tyre). Just that one swish, 0.52 to 1.14 s, before
    # the next one starts; slow fade in and a long fade out.
    ('tyres/shrub', f'{EL}/tyre_grass.mp3', 0.52, 0.62, 'oneshot', 'highpass=f=90,lowpass=f=9000', -1),
    ('nature/creek', f'{FS}/231536.ogg', 2, 12, 'loop', '', -20),
    ('nature/river', f'{FS}/420557.ogg', 5, 12, 'loop', '', -20),
    ('nature/birdsong', f'{FS}/490845.ogg', 2, 15, 'loop', 'highpass=f=300', -22),
    ('nature/bird1', f'{FS}/517736.ogg', 0.8, 1.9, 'oneshot', 'highpass=f=400', -1),
    ('nature/bird2', f'{FS}/507255.ogg', 0.1, 2.7, 'oneshot', 'highpass=f=400', -1),
    ('nature/bird3', f'{FS}/695297.ogg', 0, None, 'oneshot', 'highpass=f=400', -1),
    ('nature/bird4', f'{FS}/851731.ogg', 0, 3.6, 'oneshot', 'highpass=f=400', -1),
    ('town/murmur', f'{EL2}/town.mp3', 0, None, 'loop', 'highpass=f=80', -22),
    ('animals/cow1', f'{FS}/700378.ogg', 0, None, 'oneshot', '', -1),
    ('animals/cow2', f'{FS}/700379.ogg', 0, None, 'oneshot', '', -1),
    ('animals/cow3', f'{FS}/700380.ogg', 0, None, 'oneshot', '', -1),
    ('animals/dog1', f'{FS}/277058.ogg', 0, None, 'oneshot', '', -1),
    ('animals/dog2', f'{FS}/625497.ogg', 0, None, 'oneshot', '', -1),
    ('animals/dog3', f'{FS}/625496.ogg', 0, None, 'oneshot', '', -1),
    ('animals/horse1', f'{FS}/347036.ogg', 0.2, 7.3, 'oneshot', '', -1),
    ('animals/horse2', f'{FS}/269571.ogg', 0, None, 'oneshot', '', -1),
    ('bell/bell', f'{FS}/633208.ogg', 0, None, 'oneshot', '', -1),
    ('voices/m1', f'{EL}/voice_m1.mp3', 0, None, 'loop', 'highpass=f=70', -20),
    ('voices/m2', f'{EL}/voice_m2.mp3', 0, None, 'loop', 'highpass=f=70', -20),
    ('voices/m3', f'{EL}/voice_m3.mp3', 0, None, 'loop', 'highpass=f=70', -20),
    ('voices/f1', f'{EL}/voice_f1.mp3', 0, None, 'loop', 'highpass=f=90', -20),
    ('voices/f2', f'{EL2}/voice_f2.mp3', 0, None, 'loop', 'highpass=f=90', -20),
    ('voices/f3', f'{EL}/voice_f3.mp3', 0, None, 'loop', 'highpass=f=90', -20),
    ('damage/flat_tyre', f'{EL}/flat_tyre.mp3', 0, None, 'loop', '', -18),
    ('damage/crash', f'{EL}/crash_thud.mp3', 0, None, 'oneshot', '', -1),
    # Rough ground: stone chips on the body and heavier underbody thumps.
    ('damage/chip1', f'{FS}/868788.ogg', 0, 0.34, 'oneshot', 'highpass=f=300', -1),
    ('damage/chip2', f'{FS}/140714.ogg', 0, None, 'oneshot', 'highpass=f=300', -1),
    ('damage/chip3', f'{FS}/140718.ogg', 0, None, 'oneshot', 'highpass=f=300', -1),
    ('damage/thump1', f'{FS}/385938.ogg', 0.1, 0.6, 'oneshot', 'lowpass=f=5000', -1),
    ('damage/thump2', f'{FS}/164220.ogg', 0.15, 0.6, 'oneshot', 'lowpass=f=4000', -1),
    # Horn: one honk of a Mercury Marquis (the first of its honks).
    ('car/horn', f'{FS}/558842.ogg', 0.36, 0.72, 'oneshot', 'highpass=f=150', -3),
    # Round 8, rain: rain on the car roof (inside the car) and the wider rain
    # outside, a puddle splash two ways, and the hiss of tyres on a wet road
    # (the closest part of a wet-road pass-by, high-passed so the engine goes).
    ('weather/rain_roof', f'{FS}/535869.ogg', 2, 12, 'loop', 'highpass=f=120', -22),
    ('weather/rain', f'{FS}/595717.ogg', 0, 22, 'loop', 'highpass=f=80', -22),
    ('weather/splash1', f'{FS}/563021.ogg', 0.3, 1.9, 'oneshot', 'highpass=f=120', -1),
    ('weather/splash2', f'{FS}/207139.ogg', 3.6, 0.85, 'oneshot', 'highpass=f=150', -1),
    ('tyres/wet', f'{FS}/846301.ogg', 4.5, 4.0, 'loop', 'highpass=f=500,lowpass=f=9000', -22),
    # Round 10: the light plane's propeller drone (a seamless field loop). The
    # game pitches it with throttle and Doppler and filters it with distance.
    ('aircraft/prop', f'{FS}/789390.ogg', 0, None, 'loop', 'highpass=f=50', -18),
    # Round 11: the tow truck (src3/tow3d.js).
    ('tow/engine', f'{FS}/453415.ogg', 4, 8, 'loop', 'highpass=f=40,lowpass=f=5000', -18),
    ('tow/chain', f'{FS}/387240.ogg', 1.3, 1.8, 'oneshot', 'highpass=f=150', -3),
    ('tow/winch', f'{FS}/454148.ogg', 0, None, 'oneshot', 'highpass=f=100', -3),
    # Round 12: footsteps on foot (one step each; the game picks one per
    # step by the ground under you and varies pitch and level a little).
    ('steps/grass1', f'{FS}/384869.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/grass2', f'{FS}/384864.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/grass3', f'{FS}/421129.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/gravel1', f'{FS}/384880.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/gravel2', f'{FS}/384871.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/gravel3', f'{FS}/384875.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/road1', f'{FS}/166509.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/road2', f'{FS}/166507.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    ('steps/road3', f'{FS}/166506.ogg', 0, None, 'oneshot', 'highpass=f=80', -1),
    # Round 12: thunder after lightning in heavy rain. Close cracks and far
    # rolling rumbles; the game lowpasses and delays them by distance.
    ('thunder/close1', f'{FS}/840628.ogg', 0.35, 9.5, 'oneshot', 'highpass=f=30', -1),
    ('thunder/close2', f'{FS}/534023.ogg', 0.4, 7.5, 'oneshot', 'highpass=f=30', -1),
    ('thunder/far1', f'{FS}/581123.ogg', 2.6, 14, 'oneshot', 'highpass=f=30', -1),
    ('thunder/far2', f'{FS}/581124.ogg', 0.4, 7.2, 'oneshot', 'highpass=f=30', -1),
    # Round 13: small sound layers (ticket 26). Insects and wind in grass are
    # ambient beds; the screen door, chimes and creaks are one-shots; the
    # tractor is a distant loop; window wind rises with speed in the game.
    ('ambient/insects', f'{FS}/515055.ogg', 3, 10, 'loop', 'highpass=f=1500', -26),
    ('ambient/grass_wind', f'{FS}/593817.ogg', 2, 12, 'loop', 'highpass=f=250,lowpass=f=6000', -24),
    ('ambient/tractor', f'{FS}/164444.ogg', 6, 12, 'loop', 'highpass=f=60,lowpass=f=1400', -24),
    ('ambient/screen_door', f'{FS}/322191.ogg', 0, None, 'oneshot', 'highpass=f=150', -3),
    ('ambient/chimes', f'{FS}/398495.ogg', 8, 6, 'oneshot', 'highpass=f=300', -3),
    ('car/creak1', f'{FS}/508278.ogg', 0, 1.4, 'oneshot', 'highpass=f=120', -3),
    ('car/creak2', f'{FS}/508278.ogg', 3.5, 1.5, 'oneshot', 'highpass=f=120', -3),
    ('car/creak3', f'{FS}/508278.ogg', 8, 1.5, 'oneshot', 'highpass=f=120', -3),
    # The owner picked this start (28 Nov 2026): crank, catch, a short idle fading out.
    ('car/ignition', f'{FS}/479351.ogg', 0.585, 2.865, 'oneshot', 'highpass=f=60,lowpass=f=3500,afade=t=out:st=2.25:d=0.6', -5),
    # The key's detent clicks on the start screen (#98): two real clicks from one key turn.
    ('car/key_click1', f'{FS}/818298.ogg', 0.395, 0.185, 'oneshot', 'highpass=f=150', -12),
    ('car/key_click2', f'{FS}/818298.ogg', 1.545, 0.10, 'oneshot', 'highpass=f=150', -12),
    ('car/window_wind', f'{FS}/506910.ogg', 2, 14, 'loop', 'highpass=f=120,lowpass=f=4500', -22),
    # The road crew's excavator (#95): a real backhoe digging, its steady diesel
    # looped, and three of its bucket hits.
    ('crew/engine', f'{FS}/160679.ogg', 3.8, 4.4, 'loop', 'highpass=f=40,lowpass=f=4000', -18),
    ('crew/clank1', f'{FS}/160679.ogg', 16.77, 0.45, 'oneshot', 'highpass=f=120', -3),
    ('crew/clank2', f'{FS}/160679.ogg', 18.05, 0.45, 'oneshot', 'highpass=f=120', -3),
    ('crew/clank3', f'{FS}/160679.ogg', 18.67, 0.45, 'oneshot', 'highpass=f=120', -3),
    # The car radio: static between stations, and the crackle a lightning strike
    # puts on it. Both from a real AM radio being tuned.
    ('radiofx/static', f'{FS}/552160.ogg', 12.0, 4.0, 'loop', 'highpass=f=200,lowpass=f=5000', -12),
    ('radiofx/crackle', f'{FS}/552160.ogg', 1.5, 10.0, 'oneshot', 'highpass=f=250', -1),
    # SPEC 9q (#39): traffic engines, heard from outside. A dually diesel idle
    # for trucks and pickups, a small petrol idle for the cars; the game
    # pitches both up with speed and adds the pass-by pitch drop.
    ('traffic/diesel', f'{FS}/565597.ogg', 3, 10, 'loop', 'highpass=f=35,lowpass=f=4000', -18),
    ('traffic/petrol', f'{FS}/522225.ogg', 4, 10, 'loop', 'highpass=f=60,lowpass=f=3500,' + SOFT, -20),
    # #48: air-brake hiss near a parked semi. The release burst only; the
    # engine idle under its tail is cut by the highpass and the fade.
    ('traffic/airbrake', f'{FS}/504865.ogg', 0, 2.2, 'oneshot', 'highpass=f=350,afade=t=out:st=0.9:d=1.3', -3),
]


def decode(src, start, dur, extra):
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(start)]
    if dur:
        cmd += ['-t', str(dur)]
    cmd += ['-i', src, '-ac', '1', '-ar', str(SR)]
    if extra:
        cmd += ['-af', extra]
    cmd += ['-f', 'f32le', '-']
    return list(array.array('f', subprocess.run(cmd, capture_output=True, check=True).stdout))


def rms(a):
    return math.sqrt(sum(x * x for x in a) / max(1, len(a)))


def make_loop(a, fade_s=0.35):
    f = min(int(SR * fade_s), len(a) // 4)
    body = a[:len(a) - f]
    tail = a[len(a) - f:]
    for i in range(f):
        # Equal-power crossfade: the tail fades out over the head fading in.
        t = (i + 0.5) / f
        body[i] = body[i] * math.sin(t * math.pi / 2) + tail[i] * math.cos(t * math.pi / 2)
    return body


def trim_silence(a, thr=0.003):
    s = 0
    while s < len(a) and abs(a[s]) < thr:
        s += 1
    e = len(a)
    while e > s and abs(a[e - 1]) < thr:
        e -= 1
    return a[max(0, s - int(SR * 0.005)):min(len(a), e + int(SR * 0.02))]


def fades(a, fin=0.005, fout=0.08):
    n_in = int(SR * fin)
    n_out = min(int(SR * fout), len(a) // 3)
    for i in range(n_in):
        a[i] *= i / n_in
    for i in range(n_out):
        a[len(a) - 1 - i] *= i / n_out
    return a


def soft_limit(a, ceiling):
    # tanh knee above 70% of the ceiling keeps loud peaks from clipping.
    k = 0.7 * ceiling
    out = []
    for x in a:
        ax = abs(x)
        if ax > k:
            ax = k + (ceiling - k) * math.tanh((ax - k) / (ceiling - k))
            x = ax if x > 0 else -ax
        out.append(x)
    return out


def main():
    for name, src, start, dur, kind, extra, target in RECIPES:
        if ONLY and name not in ONLY:
            continue
        a = decode(src, start, dur, extra)
        if kind == 'loop':
            a = make_loop(a)
            g = 10 ** (target / 20) / (rms(a) or 1)
            a = soft_limit([x * g for x in a], 10 ** (-1 / 20))
        else:
            if name == 'tyres/shrub':
                a = fades(a, fin=0.03, fout=0.22)  # noisy floor: no silence to trim
            else:
                fout = 0.4 if name == 'bell/bell' else 0.5 if name == 'weather/splash1' else 1.6 if name.startswith('thunder/') else 0.06
                a = fades(trim_silence(a), fout=fout)
            g = 10 ** (target / 20) / (max(abs(x) for x in a) or 1)
            a = [x * g for x in a]
        dst = os.path.join(OUT, name + '.mp3')
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        pcm = array.array('f', a).tobytes()
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
                        '-c:a', 'libmp3lame', '-b:a', '64k', dst], input=pcm, check=True)
        print(f'{name:20} {kind:8} {len(a) / SR:5.2f}s {os.path.getsize(dst) // 1024:4d} KB')


main()
