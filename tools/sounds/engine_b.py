# Engine set "b" from Freesound 479351 (Grasopt, CC0): the steady idle after the catch.
import array, math, subprocess, sys
SR = 44100
SRC = sys.argv[1]; OUT = sys.argv[2]
SOFT = 'lowpass=f=2500,highshelf=f=1500:g=-6'
START, PERIOD, N = 1.40, 0.032, 19          # 19 pulses of ~32 ms = 0.608 s
DUR = PERIOD * N
def decode(extra):
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(START), '-t', str(DUR + 0.12), '-i', SRC, '-ac', '1', '-ar', str(SR), '-af', extra, '-f', 'f32le', '-']
    return list(array.array('f', subprocess.run(cmd, capture_output=True, check=True).stdout))
def rms(a): return math.sqrt(sum(x * x for x in a) / len(a))
def loop(a, body_n, fade_n):
    # flatten the slow decay (about 2.3 dB over the window), then crossfade the overhang into the head
    a = [x * 10 ** (2.3 * i / len(a) / 20) for i, x in enumerate(a)]
    body, tail = a[:body_n], a[body_n:body_n + fade_n]
    for i in range(len(tail)):
        t = (i + 0.5) / len(tail)
        body[i] = body[i] * math.sin(t * math.pi / 2) + tail[i] * math.cos(t * math.pi / 2)
    return body
for name, k in [('b_idle', 1.0), ('b_mid', 1.49), ('b_high', 2.0)]:
    a = decode(f'asetrate={round(SR * k)},aresample={SR},highpass=f=60,{SOFT}')
    body_n = round(DUR / k * SR); fade_n = round(0.06 / k * SR)
    a = loop(a, body_n, fade_n)
    g = 10 ** (-18 / 20) / rms(a)
    a = [max(-0.89, min(0.89, x * g)) for x in a]
    dst = f'{OUT}/{name}.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '64k', dst], input=array.array('f', a).tobytes(), check=True)
    print(name, round(len(a) / SR, 3), 's')
