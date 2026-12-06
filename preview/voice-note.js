const rate = 24000;
const limit = 20;

export function encodeWav(samples) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const wav = new DataView(bytes);
  const chars = (offset, text) => [...text].forEach((char, index) => wav.setUint8(offset + index, char.charCodeAt(0)));
  chars(0, 'RIFF');
  wav.setUint32(4, bytes.byteLength - 8, true);
  chars(8, 'WAVEfmt ');
  wav.setUint32(16, 16, true);
  wav.setUint16(20, 1, true);
  wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true);
  wav.setUint32(28, rate * 2, true);
  wav.setUint16(32, 2, true);
  wav.setUint16(34, 16, true);
  chars(36, 'data');
  wav.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    const value = Math.max(-1, Math.min(1, sample));
    wav.setInt16(44 + index * 2, value * (value < 0 ? 32768 : 32767), true);
  });
  return bytes;
}

export function setupVoiceNote(button, { start, state, send, active }) {
  let heldBy;
  let capture;
  let attempt = 0;

  function stop(stream) {
    for (const track of stream.getTracks()) track.stop();
  }

  async function makeWav(recorded) {
    const decoder = new AudioContext();
    try {
      const decoded = await decoder.decodeAudioData(await recorded.arrayBuffer());
      const frames = Math.min(Math.floor(decoded.duration * rate), rate * limit);
      if (frames < rate / 6) return;
      const mixer = new OfflineAudioContext(1, frames, rate);
      const source = mixer.createBufferSource();
      source.buffer = decoded;
      source.connect(mixer.destination);
      source.start();
      return encodeWav((await mixer.startRendering()).getChannelData(0));
    } finally {
      await decoder.close();
    }
  }

  async function press(source) {
    if (heldBy || capture || !start()) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') {
      state('mic-unavailable');
      return;
    }
    heldBy = source;
    const current = ++attempt;
    let stream;
    state('mic-request');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      if (!heldBy || current !== attempt || !active()) {
        stop(stream);
        return;
      }
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => { release(undefined, true); state('mic-unavailable'); };
      const maximum = setTimeout(() => release(source), limit * 1000);
      const recording = { recorder, stream, maximum, canceled: false };
      recorder.onstop = async () => {
        stop(stream);
        if (recording.canceled || recording.releasedAt !== attempt || !active()) return;
        try {
          const wav = await makeWav(new Blob(chunks, { type: recorder.mimeType }));
          if (recording.releasedAt === attempt && active()) {
            if (wav) await send(wav);
            else state('too-short');
          }
        } catch {
          if (recording.releasedAt === attempt && active()) state('mic-unavailable');
        }
      };
      recorder.start();
      capture = recording;
      state('recording');
    } catch (error) {
      if (stream) stop(stream);
      if (current === attempt) {
        heldBy = undefined;
        state(error.name === 'NotAllowedError' ? 'mic-denied' : 'mic-unavailable');
      }
    }
  }

  function release(source, canceled = false) {
    if (!heldBy || (source && heldBy !== source)) return;
    heldBy = undefined;
    attempt++;
    const recording = capture;
    capture = undefined;
    if (recording) {
      recording.canceled = canceled;
      recording.releasedAt = attempt;
      clearTimeout(recording.maximum);
      if (recording.recorder.state !== 'inactive') recording.recorder.stop();
      stop(recording.stream);
      if (!canceled) {
        state('encoding');
        return;
      }
    }
    state(canceled ? 'idle' : 'too-short');
  }

  button.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    button.focus();
    button.setPointerCapture(event.pointerId);
    void press('pointer');
  });
  button.addEventListener('pointerup', () => release('pointer'));
  button.addEventListener('pointercancel', () => release('pointer', true));
  button.addEventListener('lostpointercapture', () => release('pointer', true));
  button.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) void press('keyboard');
  });
  button.addEventListener('keyup', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    release('keyboard');
  });
  button.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    if (heldBy === 'assistive') release('assistive');
    else void press('assistive');
  });
  window.addEventListener('blur', () => release(undefined, true));
  return () => {
    if (heldBy) release(undefined, true);
    else attempt++;
  };
}
