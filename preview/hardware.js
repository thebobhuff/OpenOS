import { watch7 } from './watch7.mjs';

const groups = [
  ['Motion', '⌁'], ['Location', '◎'], ['Environment', '☼'], ['Health sensors', '♡'],
  ['Display & input', '▣'], ['Audio & haptics', '◖'], ['Radios', '◉'], ['Power & system', '◫'],
];

const tests = {
  1: (data) => data.gps ? 'Clear location fix' : 'Simulate GPS fix',
  2: (data) => data.lux > 100 ? 'Simulate dim light' : 'Simulate bright light',
  3: () => 'Change heart sample',
  4: (data) => data.panel ? 'End display test' : 'Test display colors',
  7: (data) => data.charging ? 'Disconnect charger' : 'Simulate charging',
};

function reports(data, display, brightness, browser) {
  return [
    [
      ['Accelerometer', `${data.acceleration.join(' / ')} mg`, 'Simulated', 'Measures linear acceleration and the direction of gravity. Values are X / Y / Z.'],
      ['Gyroscope', `${data.rotation.join(' / ')} °/s`, 'Simulated', 'Measures rotation rate. Values are X / Y / Z.'],
      ['Wrist detector', `${data.raises} raises`, 'Guest calculation', 'Combines rotation and final orientation to detect a raise.'],
      ['Motion sample', { still: 'Resting', jostle: 'Jostle', raise: 'Wrist raise' }[data.movement], 'Simulated', 'Use the wrist controls to send a motion sample.'],
      ['Geomagnetic sensor', '076° E', 'Simulated', 'Provides magnetic heading for the compass.'],
    ],
    [
      ['GNSS fix', data.gps ? '3D fix' : 'No fix', 'Simulated', 'Uses satellites for position and time.'],
      ['Coordinates', data.gps ? '29.7604° N, 95.3698° W' : '—', 'Simulated', 'Demo position in Houston, TX.'],
      ['Satellites', data.gps ? '8 used' : '0 used', 'Simulated', 'Satellites used to calculate the fix.'],
      ['Altitude', data.gps ? '13 m' : '—', 'Simulated', 'Position height from the location fix.'],
      ['Constellations', 'GPS (L1/L5), GLONASS, BeiDou, Galileo', watch7.model, 'Satellite systems listed for the physical watch.'],
    ],
    [
      ['Light sensor', `${data.lux} lx`, 'Simulated', 'Measures ambient light for display adjustment.'],
      ['Barometer', `${data.pressure} hPa`, 'Simulated', 'Measures air pressure for altitude and trends.'],
      ['Temperature sensor', 'No sensor feed', 'Hardware pending', 'The emulator has no readings from the physical watch.'],
    ],
    [
      ['Optical heart sensor', `${data.heart} bpm`, 'Demo signal', 'An optical sensor measures pulse via reflected light.'],
      ['Electrical heart sensor', 'Hardware pending', watch7.model, 'Electrodes capture the signal used for ECG.'],
      ['Impedance sensor', 'Hardware pending', watch7.model, 'The BIA electrodes measure electrical impedance.'],
    ],
    [
      ['Display state', display?.remaining === 0 ? 'Asleep' : 'On', 'Guest', 'Turns off after 15 seconds without input.'],
      ['Wrist wake', display?.wrist ? 'Enabled' : 'Disabled', 'Guest', 'Wakes the display when a wrist raise is detected.'],
      ['OLED color test', data.panel ? 'Color bars active' : 'Ready', 'Emulated display', 'Shows primary and secondary color bands on the round panel.'],
      ['Touch and buttons', `${data.inputs} interactions`, 'Guest', 'Counts navigation and input events received by the guest.'],
      ['Brightness', ['Low', 'Medium', 'High'][brightness] || '—', 'Preview', 'Reports the brightness setting applied to the watch display.'],
      ['Physical panel', watch7.display, watch7.model, 'Native display resolution of the target watch.'],
    ],
    [
      ['Speaker', browser.speaker, 'PC browser', 'Play a test tone through the computer audio output.'],
      ['Microphone', browser.microphone, 'PC browser', 'Measure peak input level after the browser grants microphone access.'],
      ['Haptics', browser.haptics, 'Preview', 'Runs a visible pulse and asks the browser to vibrate if supported.'],
    ],
    [
      ['Wi-Fi', data.wifi ? 'On' : 'Off', 'Simulated', 'Scan for or join a demo network in Connectivity.'],
      ['Bluetooth LE', data.bluetooth ? 'On' : 'Off', 'Guest setting', 'The preview can connect through the PC Bluetooth adapter.'],
      ['NFC', data.nfc ? 'On' : 'Off', 'Guest decoder', 'Reads text and URL records from simulated NDEF taps.'],
      ['LTE modem', 'Hardware pending', watch7.model, 'Provides the physical watch’s mobile network connection.'],
    ],
    [
      ['Battery', `${data.battery}%`, 'Simulated', 'Reports estimated battery charge.'],
      ['Charging', data.charging ? 'Charging' : 'Disconnected', 'Simulated', 'Shows the charging state.'],
      ['Memory', `${data.ram} MiB`, 'Guest', 'Memory available to the running ARM64 Linux kernel.'],
      ['Uptime', `${data.uptime} s`, 'Guest', 'Time since the emulator guest booted.'],
      ['Processor', 'ARM64 guest', 'Guest', `The physical watch uses ${watch7.processor}.`],
      ['Storage', 'RAM-based', 'Guest', 'The preview uses a RAM disk. Physical storage will need a board driver and partition layout.'],
    ],
  ];
}

export function setupHardware(elements) {
  const launcher = elements['hardware-groups'];
  groups.forEach(([name, icon], index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.watchAction = `choice-${index + 1}`;
    if (index === 0) button.dataset.initialFocus = '';
    const mark = document.createElement('i');
    mark.textContent = icon;
    mark.setAttribute('aria-hidden', 'true');
    button.append(mark, document.createTextNode(name));
    launcher.append(button);
  });

  const inventory = elements['hardware-inventory'];
  const panels = groups.map(([name]) => {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const list = document.createElement('dl');
    summary.textContent = name;
    details.append(summary, list);
    inventory.append(details);
    return { details, list, rows: [] };
  });
  const browser = { speaker: 'Ready', microphone: 'Ready to test', haptics: 'Ready' };
  let last;
  let lastPage;

  function set(node, value) {
    if (node.textContent !== value) node.textContent = value;
  }

  function render(state) {
    last = state;
    const data = state.hardware;
    const detail = state.screen === 'hardware-detail';
    const enabled = Boolean(data && state.phase === 'running' && (detail || state.screen === 'hardware'));
    elements['hardware-tools'].hidden = !enabled;
    elements['hardware-panel-test'].hidden = !(enabled && detail && data.page === 4 && data.panel);
    if (!enabled) {
      lastPage = undefined;
      return;
    }
    const report = reports(data, state.display, state.brightness, browser);
    for (const [group, rows] of report.entries()) {
      const panel = panels[group];
      for (const [index, [label, value, source, purpose]] of rows.entries()) {
        if (!panel.rows[index]) {
          const key = document.createElement('dt');
          const reading = document.createElement('dd');
          const result = document.createElement('strong');
          const origin = document.createElement('small');
          const description = document.createElement('span');
          key.textContent = label;
          origin.textContent = source;
          description.textContent = purpose;
          reading.append(result, origin, description);
          panel.list.append(key, reading);
          panel.rows[index] = result;
        }
        set(panel.rows[index], value);
      }
    }
    if (detail && data.page !== lastPage) panels[data.page].details.open = true;
    const rows = data.page === 0 ? report[0].slice(0, 2) : report[data.page].slice(0, 3);
    const signature = JSON.stringify(rows.map(([key, value]) => [key, value]));
    const sample = elements['hardware-sample'];
    if (sample.dataset.signature !== signature) {
      sample.dataset.signature = signature;
      sample.replaceChildren();
      for (const [key, value] of rows) {
        const name = document.createElement('dt');
        const line = document.createElement('dd');
        name.textContent = key;
        line.textContent = value;
        sample.append(name, line);
      }
    }
    set(elements['hardware-title'], groups[data.page][0]);
    const action = elements['hardware-test'];
    action.hidden = !tests[data.page];
    if (tests[data.page]) set(action, tests[data.page](data));
    elements['hardware-audio-tests'].hidden = !detail || data.page !== 5;
    lastPage = detail ? data.page : undefined;
  }

  function audioResult(key, text) {
    browser[key] = text;
    set(elements['hardware-audio-result'], text);
    if (last) render(last);
  }

  elements['hardware-sound'].onclick = async () => {
    let audio;
    try {
      audio = new AudioContext();
      await audio.resume();
      const tone = audio.createOscillator();
      const gain = audio.createGain();
      gain.gain.value = .1;
      tone.frequency.value = 660;
      tone.connect(gain).connect(audio.destination);
      tone.onended = () => { void audio.close(); };
      tone.start();
      tone.stop(audio.currentTime + .35);
      audioResult('speaker', 'Tone played through PC');
    } catch {
      if (audio && audio.state !== 'closed') void audio.close();
      audioResult('speaker', 'Audio output unavailable');
    }
  };

  elements['hardware-mic'].onclick = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    let stream;
    let audio;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audio = new AudioContext();
      await audio.resume();
      const analyser = audio.createAnalyser();
      audio.createMediaStreamSource(stream).connect(analyser);
      const values = new Float32Array(analyser.fftSize);
      let peak = 0;
      for (let frame = 0; frame < 20; frame++) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        analyser.getFloatTimeDomainData(values);
        for (const value of values) peak = Math.max(peak, Math.abs(value));
      }
      audioResult('microphone', `Peak PC input ${Math.round(peak * 100)}%`);
    } catch {
      audioResult('microphone', 'Microphone unavailable or permission denied');
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      if (audio && audio.state !== 'closed') void audio.close();
      button.disabled = false;
    }
  };

  elements['hardware-haptic'].onclick = () => {
    elements['watch-screen'].animate([{ opacity: 1 }, { opacity: .45 }, { opacity: 1 }], { duration: 320 });
    audioResult('haptics', navigator.vibrate?.(110) ? 'Browser vibration requested' : 'Visual pulse shown');
  };
  return render;
}
