import { decode } from './assets.js';

// One mixer per run. Pending decodes cannot start a voice after a stop or rerun.
export function createMixer(audio, assets, status) {
  const files = new Map(assets.map(({ name, data }) => [name, data]));
  const buffers = new Map();
  const voices = new Set();
  let music;

  function level(voice, volume, fade) {
    voice.volume = volume;
    voice.fade = fade;
    if (!voice.gain) return;
    const param = voice.gain.gain;
    const now = audio.currentTime;
    const from = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(fade ? from : volume, now);
    if (fade) param.linearRampToValueAtTime(volume, now + fade / 1000);
  }

  function stop(voice, fade = 0) {
    if (voice === music) music = null;
    if (!voice.source) {
      voices.delete(voice);
      return;
    }
    if (fade) level(voice, 0, fade);
    voice.source.stop(audio.currentTime + fade / 1000);
    if (!fade) voices.delete(voice);
  }

  async function play(voice, name, loop) {
    try {
      if (!buffers.has(name)) {
        const bytes = decode(files.get(name));
        buffers.set(name, audio.decodeAudioData(bytes.buffer));
      }
      const buffer = await buffers.get(name);
      if (!voices.has(voice)) return;
      const source = voice.source = audio.createBufferSource();
      source.buffer = buffer;
      source.loop = loop;
      voice.gain = audio.createGain();
      source.connect(voice.gain).connect(audio.destination);
      voice.gain.gain.value = 0;
      level(voice, voice.volume, voice.fade);
      source.onended = () => {
        if (music === voice) music = null;
        voices.delete(voice);
        source.disconnect();
        voice.gain.disconnect();
      };
      source.start();
    } catch {
      if (voices.delete(voice)) status.textContent = name + ' を再生できません。';
      if (music === voice) music = null;
    }
  }

  function command({ command, name, volume, loop, fade }) {
    if (command === 2) {
      if (music) level(music, volume, fade);
    } else if (command === 3) {
      if (music) stop(music, fade);
    } else {
      if (command === 1 && music) stop(music);
      if (voices.size >= 16) stop([...voices].find(v => v !== music));
      const voice = { volume, fade };
      voices.add(voice);
      if (command === 1) music = voice;
      play(voice, name, loop);
    }
  }
  return { command, close() { for (const voice of voices) stop(voice); } };
}
