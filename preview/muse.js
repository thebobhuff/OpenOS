import { setupVoiceNote } from './voice-note.js';

const statusLabels = {
  checking: 'Checking SDK…',
  ready: 'Ready to send',
  'sdk-missing': 'SDK setup required',
  'service-offline': 'Pairing or service required',
  sending: 'Waiting for Muse…',
  reply: 'Muse replied',
  'no-text': 'Muse returned no text',
  timeout: 'Reply timed out',
  busy: 'Muse is already answering',
  invalid: 'Enter up to 280 characters',
  closed: 'Open the Muse app to send',
  unavailable: 'Muse is unavailable',
  'voice-offline': 'Voice setup required',
  'mic-request': 'Opening microphone…',
  'mic-denied': 'Microphone permission needed',
  'mic-unavailable': 'Microphone unavailable',
  'too-short': 'Hold while speaking',
  recording: 'Listening… release to send',
  encoding: 'Preparing voice note…',
  speaking: 'Muse is speaking',
};

const details = {
  'sdk-missing': 'Install the Linux SDK on the preview host using the project README.',
  'service-offline': 'The Linux SDK is installed. Pair a Linux gadget in the Muse app and start its service.',
  timeout: 'The message may have been delivered. Check the Muse conversation before sending it again.',
  unavailable: 'Check the paired Linux Muse service and try again.',
  'voice-offline': 'Start the Galaxy OS Muse voice service using the project README.',
};

export function setupMuse(elements, headers) {
  const form = elements['muse-form'];
  const input = elements['muse-message'];
  const send = elements['muse-send'];
  const refresh = elements['muse-refresh'];
  const status = elements['muse-status'];
  const detail = elements['muse-detail'];
  const reply = elements['muse-reply'];
  const talk = elements['muse-talk'];
  let open = false;
  let pending = false;
  let checking = false;
  let connection = 'checking';
  let voice = false;
  let phase = 'checking';
  let utterance;

  function render(state) {
    phase = state;
    elements.muse.dataset.state = state;
    status.textContent = statusLabels[state] || statusLabels.unavailable;
    detail.textContent = details[state] || details[connection] ||
      'Messages go to a separate Galaxy OS conversation through the Linux SDK.';
    send.disabled = connection !== 'ready' || pending;
    const capturing = ['mic-request', 'recording', 'encoding', 'sending'].includes(state);
    send.disabled ||= capturing;
    refresh.disabled = pending || checking || capturing;
    talk.disabled = state === 'encoding' || state === 'sending';
    talk.setAttribute('aria-pressed', String(state === 'recording'));
    talk.textContent = state === 'recording' ? 'Release to send' : 'Hold to talk';
  }

  async function check() {
    if (pending || checking) return;
    checking = true;
    connection = 'checking';
    render('checking');
    try {
      const response = await fetch('/muse/status');
      if (!response.ok) throw new Error();
      const result = await response.json();
      connection = result.status;
      voice = result.voice;
    } catch {
      connection = 'unavailable';
    } finally {
      checking = false;
      render(connection);
    }
  }

  function speak(text) {
    if (phase !== 'reply') return;
    const speech = window.speechSynthesis;
    const voice = speech?.getVoices().find((item) => item.localService && /^en\b/i.test(item.lang));
    if (!open || !voice || !text) return;
    utterance = new SpeechSynthesisUtterance(text.slice(0, 1200));
    utterance.voice = voice;
    utterance.onstart = () => { if (open && phase === 'reply') render('speaking'); };
    const finish = () => { if (phase === 'speaking') render('reply'); };
    utterance.onend = finish;
    utterance.onerror = finish;
    speech.speak(utterance);
  }

  async function sendMessage(body, spoken) {
    if (pending || !open) return;
    pending = true;
    input.readOnly = true;
    reply.hidden = true;
    render('sending');
    let result;
    try {
      const response = await fetch(spoken ? '/muse/voice' : '/muse/message', {
        method: 'POST', headers, body,
      });
      result = await response.json();
    } catch {
      result = { status: 'unavailable' };
    } finally {
      pending = false;
      input.readOnly = false;
    }
    if (result.status === 'sdk-missing' || result.status === 'service-offline') connection = result.status;
    if (result.status === 'voice-offline') voice = false;
    if (!spoken && ['reply', 'timeout', 'no-text'].includes(result.status)) input.value = '';
    reply.textContent = result.reply || '';
    reply.hidden = !result.reply;
    if (result.reply) reply.scrollTop = 0;
    render(result.status);
    if (spoken && result.status === 'reply') speak(result.reply);
  }

  refresh.addEventListener('click', check);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (send.disabled) return;
    const message = input.value.trim();
    if (message) void sendMessage(message, false);
    else render('invalid');
  });

  const cancel = setupVoiceNote(talk, {
    active: () => open && voice,
    start: () => {
      if (!open || pending || checking || phase === 'encoding') return false;
      if (connection !== 'ready' || !voice) {
        render(connection === 'ready' ? 'voice-offline' : connection);
        return false;
      }
      if (utterance) window.speechSynthesis.cancel();
      reply.hidden = true;
      return true;
    },
    state: (state) => render(state === 'idle' ? connection : state),
    send: (wav) => sendMessage(wav, true),
  });

  return (visible) => {
    if (visible === open) return;
    open = visible;
    elements['muse-details'].hidden = !visible;
    if (visible) void check();
    else {
      cancel();
      if (utterance) {
        window.speechSynthesis.cancel();
        utterance = undefined;
      }
    }
  };
}
