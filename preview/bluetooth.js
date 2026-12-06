export function setupBluetooth(button, status, notifyGuest) {
  const radio = navigator.bluetooth;
  let supported = false;
  let active = false;
  let busy = false;
  let device;
  let generation = 0;
  let message = '';

  function update() {
    button.disabled = !active || !supported || busy;
    button.textContent = device?.gatt.connected ? 'Disconnect PC device' : 'Connect PC device';
    status.textContent = message || (supported
      ? 'Choose a nearby BLE device. The link closes when you leave Bluetooth.'
      : 'This browser has no usable BLE adapter. Try the preview in Chrome or use a simulated link.');
  }

  async function disconnect() {
    const previous = device;
    device = undefined;
    if (!previous) return;
    previous.gatt.disconnect();
    await notifyGuest('ble-lost');
  }

  button.addEventListener('click', async () => {
    if (!active || busy || !supported) return;
    busy = true;
    const attempt = generation;
    message = '';
    if (device?.gatt.connected) {
      await disconnect();
      busy = false;
      update();
      return;
    }
    try {
      message = 'Choose a device in the browser picker.';
      update();
      const chosen = await radio.requestDevice({ acceptAllDevices: true });
      if (attempt !== generation) return;
      if (!chosen.gatt) throw new Error('The chosen device does not expose BLE GATT.');
      message = 'Connecting…';
      update();
      await chosen.gatt.connect();
      if (attempt !== generation) {
        chosen.gatt.disconnect();
        return;
      }
      device = chosen;
      device.addEventListener('gattserverdisconnected', () => {
        if (device !== chosen) return;
        device = undefined;
        message = 'PC device disconnected.';
        void notifyGuest('ble-lost');
        update();
      }, { once: true });
      if (!await notifyGuest('ble-linked')) await disconnect();
      message = device === chosen ? `Connected to ${chosen.name || 'BLE device'} through this PC.` : '';
    } catch (error) {
      if (attempt === generation) {
        message = error.name === 'NotFoundError' ? 'No device selected.' :
          (error.message || 'Could not connect to the device.');
      }
    } finally {
      busy = false;
      update();
    }
  });

  if (radio) {
    radio.getAvailability().then((available) => {
      supported = available;
      update();
    }).catch(update);
    radio.addEventListener('availabilitychanged', (event) => {
      supported = event.value;
      update();
    });
  }
  update();

  window.addEventListener('pagehide', () => { void disconnect(); });
  return (enabled) => {
    if (active === enabled) return;
    active = enabled;
    if (!enabled) {
      generation++;
      message = '';
      void disconnect();
    }
    update();
  };
}
