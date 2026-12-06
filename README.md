# BobOS

BobOS is a Linux-based smartwatch OS prototype. The first milestone boots
an ARM64 virtual machine into a standalone clock. It uses Alpine's ARM64
kernel and a custom, statically linked C program as Linux's first userspace
process (PID 1). It runs entirely from RAM.

## Browser emulator

Open [the live emulator](http://localhost:4174). The round watch preview shows
the screens and values sent by the running ARM64 guest. Open **Menu** for the
clock, countdown timer, stopwatch, display settings, and system information.
The timer and stopwatch continue when you leave their screens. The timer has
1-, 5-, and 10-minute presets and shows **Done** when it reaches zero.
Display settings control the guest's clock format and the preview's screen
brightness for the current session. The controls also include **Restart guest**
and **Power on** after shutdown.

### Typography

BobOS uses a yellow-and-cyan palette with Barlow Condensed, Space Grotesk,
and IBM Plex Mono bundled for the preview. Open **Menu → Display** and use
**Typeface** beside the watch to select a bundled family, the browser's
system font, or another Google Fonts family by name. Font preferences are
saved in the browser. Additional Google Fonts require a connection to load.
The bundled font licenses are in `preview/fonts/`.

Use the lower side button, **V**, or **Menu → Faces** to see twelve live
designs in a scrolling gallery. The upper side button opens the launcher.
The retro designs are Pip Terminal, Star Raid, Block Drop, and Jump Bit.
The local preview remembers the chosen face across guest and preview server
restarts.

### Weather

Open **Menu → Weather**. Houston is the initial city. The sidebar lets you
search for another city, change °F/°C, and see the three-day forecast.
**Show on faces** adds current conditions to whichever face you wear. The
setting is saved and starts off. The emulator fetches and caches weather on
the preview host using [Open-Meteo](https://open-meteo.com/).

### Signed updates

Click **Open emulator installer** beside the watch or open **Menu → Updates**.
The **Release tools** beside the watch let you build
and publish the next signed release, start and stop Wi-Fi sharing, copy the
shared address, choose the receiver's channel, and download or provision a
public verification key. The local operator API stays on loopback. Wi-Fi
sharing binds a separate read-only publisher to the selected adapter.

You can also build and publish a release from Ubuntu WSL:

```sh
make
node tools/publish-update.mjs 1
```

In the emulator, open **Menu → Updates → Check for updates** and select
**Install & restart**. The preview downloads the bundle over HTTP, verifies
the Ed25519 signature and SHA-256 digest, and trial-boots the signed ramdisk.
A failed trial boots the previous image. Use **Roll back** to return to the
previous installed image or the workspace build. The release number must
still increase after a rollback. Return to the workspace build to preview
edits made after publishing the installed release.

The signing key is stored in the Linux user's Galaxy OS data directory.
Keep `update-signing.pem` on the publishing machine and provision only
`update-public.pem` as the receiver's trust key. Set
`GALAXY_UPDATE_PUBLIC_KEY` on a receiver to point to a copy of that public key.

To serve the channel over a local network, run
`node tools/serve-updates.mjs LOCAL_IP 4175` on a Linux host with an address
reachable over Wi-Fi. Run the receiving preview with
`GALAXY_UPDATE_URL=http://LOCAL_IP:4175/release/`. Preview defaults to the
loopback release channel. This release target boots QEMU. The physical
Watch7 will need a native network client, a compatible image, and recovery
support before it can install updates.

### BobOS startup

Use **Preview BobOS startup** to see the startup animation without restarting.
The same animation appears as the emulator boots and restarts for updates.
On the Watch7, the BobOS splash can run once our OS starts. The earliest
Samsung splash may be drawn before BobOS runs and depends on the boot chain.

### Display and hardware diagnostics

The guest blanks the display after 15 seconds without interaction. Use
**Raise wrist** in the preview's **Display & motion** controls to send a
simulated accelerometer and gyroscope gesture. The display wakes for a
fresh 15 seconds. **Jostle** sends movement that does not match the raise.
Either watch side button wakes a sleeping display. Change **Wrist wake**
under **Display** if you want button-only wake.
The browser fades the display in and out over 300 ms and respects reduced
motion. Each face shows the guest's simulated battery level and charging
state. Use **Diagnostics → Power & system** to simulate charging.

Open **Menu → Diagnostics** to inspect motion, GNSS, environment, health,
display and input, audio and haptics, radios, and power and system. Expand
an item in the sidebar for readings and each component's function. Source
labels distinguish guest telemetry, the PC browser, simulated samples, and
hardware awaiting the Watch7 port.

### Connectivity

Open **Menu → Connectivity** to find Bluetooth LE, NFC, and Wi-Fi. All start off.

- **Wi-Fi.** Enable the simulated radio to scan, choose one of three demo
  networks, switch networks, or disconnect. The guest keeps its simulated
  connection when you leave the screen. These controls simulate Wi-Fi without
  connecting the PC or QEMU guest to a real network.

- **Bluetooth LE.** Enable Bluetooth and click **Connect PC device** in a
  browser that supports Web Bluetooth, such as Chrome on Windows. Pick a
  device that is advertising BLE and accepts a GATT connection. The browser
  connects via the PC radio and forwards its connection status to the guest.
  This link closes when you leave the Bluetooth screen. **Simulate link**
  exercises the guest state without a physical device.
- **NFC.** Enable NFC and click **Text tag** or **URL tag** to simulate a tap.
  **Import NDEF file** sends a raw record of up to 128 bytes to the guest
  decoder. The decoder supports single short well-known UTF-8 Text records
  and URI records using uncompressed, HTTP(S), telephone, or mail prefixes.
  The watch displays decoded text and URLs. The emulator does not use a PC
  NFC reader. Physical Watch7 radio support is pending.

### Muse

Open **Menu → Muse**. Scroll inside the app grid to reach apps farther down.
The emulator runs the watch menu in the ARM64 guest and
uses the official Linux SDK on the preview host. Hold **Hold to talk** with
the mouse, **Space**, or **Enter**, speak for up to 20 seconds, and release to
send a voice note. Muse returns text to the watch. A local English browser
voice can also read it aloud. Typed messages are available in the sidebar.
A watch build will need its native audio, Bluetooth, and network drivers.

From the Ubuntu WSL project directory, install or repair the SDK CLI with
`sh tools/install-muse-sdk.sh` (requires `uv`). This creates an isolated
environment under `~/.local/share/galaxy-os/muse-sdk`. Then set up a paired,
running Linux gadget service with the
[official Muse Linux pairing guide](https://github.com/facebookincubator/muse-gadget-sdk/blob/main/linux/README.md).
Pairing requires a gadget SDK token, a Linux host with native Bluetooth LE
advertising, and the Muse app on iOS or Android. The preview's Bluetooth client
cannot advertise for that pairing flow.

Run the preview as an account with write access to the service's local Unix
socket. The SDK defaults to `/run/musegadget/musegadget.sock`, or you can set
`MUSEGADGET_SOCKET` when starting the preview. The browser takes messages and
shows replies, and the SDK service owns the pairing credentials. **Check
connection** checks whether the local SDK and service socket are usable.

For voice notes, run the Galaxy OS Muse service on the same Linux host as
the preview. Pair using the same SDK state directory for the pairing step and
the service. The directory defaults to
`${XDG_DATA_HOME:-$HOME/.local/share}/galaxy-os/muse-device` and can be
selected with `MUSEGADGET_STATE_DIR`. Once paired, start the service from
the project directory using the SDK environment:

```sh
"${GALAXY_MUSE_VENV:-${XDG_DATA_HOME:-$HOME/.local/share}/galaxy-os/muse-sdk}/bin/python" tools/run-muse-voice.py
```

The preview checks for this service's local socket before the standard SDK
socket. Use **Check connection** after starting it. The Galaxy OS service
uses the pinned SDK's pairing and conversation transport.

To test the installed CLI with a fixture socket, run
`wsl -d Ubuntu -- node tools/check-muse.mjs`.

If the preview server is stopped, open PowerShell in this directory and run:

```powershell
wsl -d Ubuntu -- node preview/server.mjs
```

Leave that terminal open while using the preview. Saving changes to
`src/init.c`, the Makefile, or the kernel unpacker rebuilds and restarts the
guest. Saving the page's HTML, CSS, or JavaScript reloads the browser.
The preview server is local to this computer and requires Node.js within WSL.

## Run in the terminal

From PowerShell in this directory, run:

```powershell
wsl -d Ubuntu -- make run
```

The watch shell appears in the terminal. The clock uses UTC.

| Key | Action |
| --- | --- |
| M | Open the menu |
| 1–9 / 0 / - | Open an app in the menu |
| V | Open Faces from the clock |
| 1–9 / 0 / - / = | Pick one of the twelve faces in scroll order |
| 1–3 | Choose a timer preset or brightness level on those screens |
| X / R | Start or pause a timer or stopwatch / reset it. X toggles a radio on its screen |
| Y | Toggle the simulated Bluetooth link |
| F | Switch between 12-hour and 24-hour time in Display |
| W | Wake the display |
| ~ / * | Simulate a wrist raise / jostle |
| T | Toggle wrist wake in Display |
| S | Open System directly from the clock |
| B | Go back |
| Q | Shut down the virtual watch |

The build tools are installed in the Ubuntu WSL distribution on this PC.
On a fresh Ubuntu WSL installation, install them with:

```sh
sudo apt-get update
sudo apt-get install --no-install-recommends qemu-system-arm gcc-aarch64-linux-gnu libc6-dev-arm64-cross cpio curl make python3 gzip nodejs
```

The first build downloads the Alpine virtual kernel over HTTPS. Subsequent
launches use the local kernel and ramdisk. Run the automated boot check from
PowerShell with `wsl -d Ubuntu -- make check`.

## Wear OS app

The standalone Wear OS app has a clock, live battery and charging status,
and a scrolling launcher. Tap the dial to open the launcher. Select **Faces**
for native versions of the emulator's twelve faces and the BobOS digital face.
**Weather** uses Open-Meteo with a city picker, a three-day forecast, and
an optional temperature reading on faces. The timer and stopwatch keep their
elapsed time when you change screens.

**Connectivity** opens Wear OS settings for Wi-Fi, Bluetooth, NFC, and
mobile networking, and reads supported NDEF tags when Wear OS exposes NFC
reader mode. **Diagnostics** displays live readings from exposed
motion, light, and pressure sensors, and can request a GPS fix with the
watch owner's permission. **Display** controls BobOS brightness, can load
a digital clock font by Google Fonts family name, and links to the system
display settings. Wear OS handles the screen timeout and wrist
wake. **Updates** shows the installed APK version and links to watch settings.

Build from Linux or Ubuntu WSL using JDK 17, Python 3, Android SDK
Platform 36, and Android SDK Build-Tools 36.0.0:

```sh
ANDROID_HOME=/path/to/android-sdk sh tools/build-wear.sh
```

With the watch paired and connected over ADB, install and launch the app:

```sh
adb install -r build/wear/BobOS.apk
adb shell am start -n io.openos.bobos/.MainActivity
```

The build keeps its development signing key under `build/wear/`.
Keep that key to install later development builds over an earlier copy.

### Muse on the watch

The Muse screen provides an animated character, text messages, and hold
to talk. The development app uses the PC's existing Muse SDK service over
the paired ADB connection. Pair and start the SDK service as described above,
then run this in Ubuntu WSL:

```sh
mkdir -p build/wear
umask 077
export BOBOS_WEAR_MUSE_TOKEN_FILE="$PWD/build/wear/muse-token"
test -s "$BOBOS_WEAR_MUSE_TOKEN_FILE" || openssl rand -hex 32 > "$BOBOS_WEAR_MUSE_TOKEN_FILE"
sh tools/build-wear.sh
node tools/serve-wear-muse.mjs
```

In another terminal with access to the same ADB connection:

```sh
adb install -r build/wear/BobOS.apk
adb reverse tcp:4187 tcp:4187
```

The relay listens on the PC's loopback interface and requires the token
embedded in this development build. Keep that build and token private.
Reapply the reverse tunnel after reconnecting ADB. Voice also requires
the Muse voice service on the PC and microphone permission on the watch.

## Hardware status

`build/Image` and `build/initramfs.cpio.gz` target QEMU's ARM64 `virt`
board. Keep these files in the emulator. The standalone terminal and the
browser preview both communicate with the guest through its virtual serial
port. The browser renders the round face and sends key presses to the guest.

The hardware port targets Samsung's [SM-L315U Galaxy Watch7 LTE, 44 mm (U.S.)](https://www.samsung.com/us/business/watches/galaxy-watch7/buy/galaxy-watch7-44mm-silver-lte-sku-sm-l315uzsaxaa?modelCode=SM-L315UZSAXAA&quantity=1).
It uses an Exynos W1000 and a [480 × 480 AMOLED display](https://images.samsung.com/is/content/samsung/assets/global/ir/docs/2026_3Q_Interim_Report.pdf#page=179).

### Read the watch over Wi-Fi

Install ADB in the environment that runs the preview server. On Ubuntu,
run `sudo apt-get install adb`, or set `BOBOS_ADB` to the absolute path
of an existing executable. Use the same ADB installation for the pairing,
connection, and probe.

1. Put the PC and watch on the same network and open **Wireless debugging**
   in the watch's developer options. Follow [Google's Wear OS Wi-Fi debugging guide](https://developer.android.com/training/wearables/get-started/debugging#connect-over-wi-fi).
2. Run `adb pair WATCH_IP:PAIR_PORT` on the PC and enter the pairing code
   at the terminal prompt. Run `adb connect WATCH_IP:DEBUG_PORT` with the
   address and debugging port on the main Wireless debugging screen.
3. In the preview, open **Install BobOS → Physical watch preflight**
   and choose **Read connected watch**.

The probe queries the model, firmware build, Android device and platform
names, ABI, API level, and bootloader properties. It sends no firmware to
the watch and does not reboot it. The other preflight option accepts the
build number from **Settings → About watch → Software information**.

### Build the native boot probe

From PowerShell in the project directory:

```powershell
wsl -d Ubuntu -- make watch7
wsl -d Ubuntu -- make watch7-check
```

`make watch7` builds `build/watch7/sm-l315u-initramfs.cpio.gz`, a standalone
ARM64 early-userspace archive. Its `/init` runs as PID 1 and reports the
kernel architecture, device tree model, and Linux display, input, and battery
interfaces on the boot console. It leaves storage partitions untouched.
`make watch7-check` boots the archive on QEMU and verifies that it reaches
the probe. The QEMU check uses the Alpine virtual-board kernel.

The archive is a development input for a compatible kernel and device tree.
Samsung's firmware and the verified boot image for this watch are still
needed. A flash also requires a supported install method for the installed
firmware and a tested stock recovery path. Use the read-only Wi-Fi probe
above to capture the firmware build and board details before selecting
hardware inputs. The first hardware milestone after the boot probe is a
visible clock that responds to a watch button.

- [Alpine ARM64 virtual kernel](https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/aarch64/netboot/)
- [QEMU ARM virtual board](https://www.qemu.org/docs/master/system/arm/virt.html)
- [Samsung Open Source Release Center](https://opensource.samsung.com/)

## License

The original BobOS source and documentation use the [MIT License](LICENSE).
Bundled fonts retain their SIL Open Font License 1.1 notices
([Barlow Condensed](preview/fonts/barlowcondensed-OFL.txt),
[Space Grotesk](preview/fonts/spacegrotesk-OFL.txt), and
[IBM Plex Mono](preview/fonts/ibmplexmono-OFL.txt)).

The build downloads the [Alpine Linux kernel](https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/aarch64/netboot/)
separately under [the Linux kernel license](https://www.kernel.org/doc/html/latest/process/license-rules.html).
The optional [Muse Gadget SDK](https://github.com/facebookincubator/muse-gadget-sdk/blob/1ed2f5a2947c51bb40540c769efc6a43d0131081/LICENSE)
is downloaded separately under Apache 2.0.
