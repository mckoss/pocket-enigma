/*
  sound.ts - Sound effects (key down, key up, rotor click).

  Decoded once into Web Audio buffers so they can be retriggered with no
  latency. Browsers only allow audio after a user gesture, so the context is
  created (or resumed) by unlock(), which the app calls on the first input.
*/

import keyDownUrl from '../../res/raw/key_down.mp3';
import keyUpUrl from '../../res/raw/key_up.mp3';
import rotorUrl from '../../res/raw/rotor.mp3';

export type SoundEffect = 'keyDown' | 'keyUp' | 'rotor';

const urls: Record<SoundEffect, string> = {
  keyDown: keyDownUrl,
  keyUp: keyUpUrl,
  rotor: rotorUrl,
};

let context: AudioContext | undefined;
const buffers = new Map<SoundEffect, AudioBuffer>();
const playing = new Map<SoundEffect, AudioBufferSourceNode>();

async function load(ctx: AudioContext, effect: SoundEffect): Promise<void> {
  try {
    const response = await fetch(urls[effect]);
    buffers.set(effect, await ctx.decodeAudioData(await response.arrayBuffer()));
  } catch (error) {
    console.warn('Sound not loaded:', effect, error);
  }
}

/** Call from a user gesture (pointerdown / keydown) to enable audio. */
export function unlock(): void {
  if (!context) {
    if (typeof AudioContext === 'undefined') return;
    context = new AudioContext();
    for (const effect of Object.keys(urls) as SoundEffect[]) void load(context, effect);
  }
  if (context.state === 'suspended') void context.resume();
}

/** Play an effect from the start, cutting off a previous play of the same one. */
export function play(effect: SoundEffect): void {
  const buffer = buffers.get(effect);
  if (!context || !buffer || context.state !== 'running') return;

  playing.get(effect)?.stop();

  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.onended = () => {
    if (playing.get(effect) === source) playing.delete(effect);
  };
  playing.set(effect, source);
  source.start();
}
