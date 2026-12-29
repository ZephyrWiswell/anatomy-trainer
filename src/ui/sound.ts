const SOUND_KEY = 'anatomy-trainer.sound';

/** Whether typing and right answers make a sound on this device. */
export function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean): void {
  localStorage.setItem(SOUND_KEY, on ? '1' : '0');
}

let shared: AudioContext | null = null;

/** Plays a sound if they're on. Made on the first key press, since browsers block audio before one. */
function play(sound: (audio: BaseAudioContext, at: number) => void): void {
  if (!soundOn()) return;
  try {
    shared ??= new AudioContext();
    if (shared.state !== 'running') void shared.resume().catch(() => {});
    sound(shared, shared.currentTime);
  } catch {
    // no audio here: typing works without it
  }
}

/** A gain that jumps to `level` and fades away over `seconds`. */
function fade(audio: BaseAudioContext, at: number, level: number, seconds: number): GainNode {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  gain.connect(audio.destination);
  return gain;
}

function tone(audio: BaseAudioContext, at: number, hz: number, level: number, seconds: number): OscillatorNode {
  const osc = audio.createOscillator();
  osc.frequency.setValueAtTime(hz, at);
  osc.connect(fade(audio, at, level, seconds));
  osc.start(at);
  osc.stop(at + seconds);
  return osc;
}

/** A soft key press: a tiny click over a low thump, a little different each time so it doesn't drone. */
export function keySound(audio: BaseAudioContext, at: number): void {
  const vary = 0.9 + Math.random() * 0.2;
  const length = Math.ceil(audio.sampleRate * 0.03);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
  const click = audio.createBufferSource();
  click.buffer = buffer;
  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1900 * vary;
  click.connect(filter).connect(fade(audio, at, 0.22, 0.03));
  click.start(at);
  tone(audio, at, 190 * vary, 0.16, 0.07).frequency.exponentialRampToValueAtTime(95 * vary, at + 0.06);
}

/** A soft metallic ding: a struck bar's overtones, which aren't whole multiples; the higher ones fade first. */
export function dingSound(audio: BaseAudioContext, at: number): void {
  tone(audio, at, 1175, 0.11, 1.3);
  tone(audio, at, 1175 * 2.76, 0.035, 0.6);
  tone(audio, at, 1175 * 5.4, 0.012, 0.25);
}

export const playKey = (): void => play(keySound);
export const playDing = (): void => play(dingSound);
