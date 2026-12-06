const faces = [
  {
    id: 'meridian',
    name: 'Meridian',
    markup: `<span class="dial-scale" aria-hidden="true"></span>
      <span class="meridian-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="meridian-time"><span data-text="time"></span><small data-text="seconds"></small></span>
        <span class="dial-date" data-text="date"></span>
      </span>`,
  },
  {
    id: 'observatory',
    name: 'Observatory',
    markup: `<span class="dial-scale" aria-hidden="true"></span>
      <span class="dial-number north">12</span><span class="dial-number east">3</span>
      <span class="dial-number south">6</span><span class="dial-number west">9</span>
      <span class="observatory-date" data-text="shortDate"></span>
      <i class="hand hour-hand"></i><i class="hand minute-hand"></i><i class="hand second-hand"></i><i class="pinion"></i>`,
  },
  {
    id: 'relay',
    name: 'Relay',
    markup: `<span class="relay-track" aria-hidden="true"></span>
      <span class="relay-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="relay-time" data-text="time"></span>
        <span class="relay-meta"><strong data-text="seconds"></strong><span data-text="shortDate"></span></span>
      </span>`,
  },
  {
    id: 'paper',
    name: 'Paper',
    markup: `<span class="paper-rule" aria-hidden="true"></span>
      <span class="paper-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="paper-time">
          <span data-text="hours"></span><span class="paper-colon">:</span><span data-text="minutes"></span>
        </span>
        <span class="dial-date" data-text="date"></span>
      </span>`,
  },
  {
    id: 'caliber',
    name: 'Caliber',
    markup: `<span class="caliber-rim" aria-hidden="true"></span>
      <span class="dial-scale" aria-hidden="true"></span>
      <span class="caliber-window" aria-hidden="true">
        <i class="caliber-gear gear-large"></i><i class="caliber-gear gear-small"></i>
        <i class="caliber-bridge"></i>
      </span>
      <span class="caliber-marker north">12</span><span class="caliber-marker south">6</span>
      <span class="caliber-date" data-text="shortDate"></span>
      <i class="hand hour-hand"></i><i class="hand minute-hand"></i><i class="hand second-hand"></i><i class="pinion"></i>`,
  },
  {
    id: 'regulator',
    name: 'Regulator',
    markup: `<span class="regulator-track" aria-hidden="true"></span>
      <span class="dial-number north">XII</span><span class="dial-number east">III</span>
      <span class="dial-number west">IX</span>
      <span class="regulator-date" data-text="shortDate"></span>
      <span class="regulator-subdial" aria-hidden="true"><span>60</span><i class="sub-seconds"></i></span>
      <i class="hand hour-hand"></i><i class="hand minute-hand"></i><i class="pinion"></i>`,
  },
  {
    id: 'pace',
    name: 'Pace',
    markup: `<span class="relay-track" aria-hidden="true"></span>
      <span class="pace-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="pace-time" data-text="time"></span>
        <span class="pace-seconds"><span data-text="seconds"></span><small>SEC</small></span>
      </span>`,
  },
  {
    id: 'altitude',
    name: 'Altitude',
    markup: `<span class="dial-scale" aria-hidden="true"></span>
      <span class="altitude-type">
        <span class="altitude-date" data-text="shortDate"></span>
        <span class="altitude-time"><span data-text="hours"></span><span data-text="minutes"></span></span>
        <span class="altitude-seconds" aria-hidden="true"></span>
        <span class="dial-zone" data-text="zone"></span>
      </span>`,
  },
  {
    id: 'pipboy',
    name: 'Pip Terminal',
    markup: `<span class="pip-frame" aria-hidden="true"></span>
      <span class="pip-markers" aria-hidden="true"></span>
      <span class="retro-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="retro-time" data-text="time"></span>
        <span class="pip-line"><span data-text="shortDate"></span><span data-text="seconds"></span></span>
      </span>
      <span class="retro-progress pip-progress" aria-hidden="true"></span>`,
  },
  {
    id: 'starraid',
    name: 'Star Raid',
    markup: `<span class="star-field" aria-hidden="true"></span>
      <span class="star-formation" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="retro-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="retro-time" data-text="time"></span>
        <span class="dial-date" data-text="shortDate"></span>
      </span>
      <span class="star-player" aria-hidden="true"></span>`,
  },
  {
    id: 'blockdrop',
    name: 'Block Drop',
    markup: `<span class="block-grid" aria-hidden="true"><i></i><i></i><i></i></span>
      <span class="retro-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="retro-time" data-text="time"></span>
        <span class="dial-date" data-text="shortDate"></span>
      </span>`,
  },
  {
    id: 'jumpbit',
    name: 'Jump Bit',
    markup: `<span class="jump-moon" aria-hidden="true"></span>
      <span class="jump-landscape" aria-hidden="true"></span><i class="jump-hero" aria-hidden="true"></i>
      <span class="retro-type">
        <span class="dial-zone" data-text="zone"></span>
        <span class="retro-time" data-text="time"></span>
        <span class="dial-date" data-text="shortDate"></span>
      </span>`,
  },
];

function tick(dial, reading) {
  for (const item of dial.querySelectorAll('[data-text]')) {
    const value = reading[item.dataset.text];
    if (item.textContent !== value) item.textContent = value;
  }
  if (dial.querySelector('.hand')) {
    const { hours, minutes, seconds } = reading;
    dial.style.setProperty('--hour-angle', `${(Number(hours) % 12 || 0) * 30 + (Number(minutes) || 0) / 2}deg`);
    dial.style.setProperty('--minute-angle', `${(Number(minutes) || 0) * 6 + (Number(seconds) || 0) / 10}deg`);
    dial.style.setProperty('--second-angle', `${(Number(seconds) || 0) * 6}deg`);
  }
  const second = Number(reading.seconds) || 0;
  if (dial.querySelector('.relay-track')) {
    dial.style.setProperty('--progress', `${second * 6}deg`);
  }
  if (dial.querySelector('.altitude-seconds, .retro-progress')) {
    dial.style.setProperty('--seconds-fill', `${second * 100 / 60}%`);
  }
}

export function createFaceDisplay(current, gallery) {
  const samples = faces.map((face, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.watchAction = `choice-${index + 1}`;
    button.setAttribute('aria-pressed', 'false');
    const sample = document.createElement('span');
    sample.className = 'face-sample';
    sample.setAttribute('aria-hidden', 'true');
    const dial = document.createElement('span');
    dial.className = 'face-dial';
    dial.dataset.face = face.id;
    dial.innerHTML = face.markup;
    const label = document.createElement('span');
    label.textContent = face.name;
    sample.append(dial);
    button.append(sample, label);
    gallery.append(button);
    return { face, dial, button };
  });

  return (state) => {
    const [hours = '--', minutes = '--', seconds = '--'] = (state.time || '').split(':');
    const date = state.date || '';
    const zone = state.meridiem ? `${state.meridiem} · UTC` : 'UTC';
    const reading = {
      hours, minutes, seconds, date, zone, time: `${hours || '--'}:${minutes}`,
      shortDate: date.split(' ').slice(1, 3).join(' ').toUpperCase(),
    };
    const selected = faces.find((face) => face.id === state.face) || faces[0];
    if (state.screen === 'clock') {
      if (current.dataset.face !== selected.id) {
        current.dataset.face = selected.id;
        current.parentElement.dataset.face = selected.id;
        current.innerHTML = selected.markup;
      }
      tick(current, reading);
      current.setAttribute('aria-label',
        `${selected.name} watch face. ${state.time ? `${state.time} ${zone}, ${date}` : 'Time unavailable'}.`);
    } else {
      for (const { face, dial, button } of samples) {
        const active = face.id === selected.id;
        const pressed = String(active);
        if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
        button.toggleAttribute('data-initial-focus', active);
        tick(dial, reading);
      }
    }
  };
}
